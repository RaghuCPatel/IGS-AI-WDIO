/**
 * Self-healing for UICommands (decision A13, mobile): when a step's element can't be found, ask the
 * configured healer for a replacement, verify it on the live screen, and then — by mode —
 * - `suggest`: attach the verified proposal to the report and **fail with the original error**;
 * - `heal`: continue with the proposal, flagged `self-healed` (local runs only; CI runs `suggest`).
 * Mode `off` (the default) changes nothing: the page source is not even read. Any healing problem
 * rethrows the original error. Native screens only: a web view's DOM is not what the healer reads.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import {
  effectiveHealingMode,
  getSelfHealingSettings,
  proposeHeal,
  recordHealEvent,
  rememberHeal,
  type HealEvent,
  type HealOutcome,
  type HealPlatform,
  type HealResult,
  type SelfHealingMode,
} from "@igs/mobile-core/healing";
import { log } from "@igs/mobile-core/log";
import { addAttachment, addLabel } from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";

import { collectHealingEvidence } from "./evidence";

/** How long a proposed selector gets to show exactly one displayed element. */
export const HEAL_VERIFY_TIMEOUT_MS = 5000;

/** Allure tag on a test that continued with a healed locator. */
export const SELF_HEALED_TAG = "self-healed";
/** Allure tag on a test that failed with a verified suggestion attached. */
export const HEAL_SUGGESTION_TAG = "self-healing-suggestion";

/** A string literal for a UiSelector / predicate expression. */
const quoted = (value: string): string => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** The WebdriverIO selector a proposal names, on the given platform. */
export function buildHealedSelector(platform: HealPlatform, result: HealResult): string {
  const v = result.value;
  switch (result.strategy) {
    case "accessibilityId":
      return `~${v}`;
    case "resourceId":
      return `android=new UiSelector().resourceId(${quoted(v)})`;
    case "text":
      return platform === "ios"
        ? `-ios predicate string:label == ${quoted(v)}`
        : `android=new UiSelector().text(${quoted(v)})`;
    case "predicate":
      return `-ios predicate string:${v}`;
    case "classChain":
      return `-ios class chain:${v}`;
    case "uiSelector":
      return `android=${v}`;
    case "xpath":
      return v;
  }
}

/**
 * Returns the element a selector names if it matches **exactly one** element and that element is
 * displayed within {@link HEAL_VERIFY_TIMEOUT_MS}; otherwise throws. An ambiguous or invisible
 * proposal is never used.
 */
export async function verifyHealedSelector(
  selector: string,
  timeoutMs: number = HEAL_VERIFY_TIMEOUT_MS,
): Promise<WebdriverIO.Element> {
  // `$$` is typed as a chainable promise whose `length` is a promise; awaited it is a plain array.
  const matches = (await browser.$$(selector)) as unknown as WebdriverIO.Element[];
  if (matches.length !== 1) {
    throw new Error(`${selector}: matches ${matches.length} elements, expected exactly 1`);
  }
  const element = matches[0] as WebdriverIO.Element;
  try {
    await element.waitForDisplayed({ timeout: timeoutMs });
  } catch {
    throw new Error(`${selector}: the one match is not displayed`);
  }
  return element;
}

/**
 * True for the error WebdriverIO raises when a locator finds nothing ("element wasn't found",
 * "no such element"). A found element that can't be used (not interactable, disabled) is not a
 * locator problem, so it is never healed.
 */
export function isMissingElementError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /wasn't found|was not found|no such element|NoSuchElement|could not be located/i.test(
    text,
  );
}

/** True on a native app screen. */
const isNativeContext = (): boolean => Boolean(browser.isMobile && browser.isNativeContext);

/**
 * Called when a step's element is missing. Runs self-healing per the effective mode and returns
 * the element to retry the step with — only in mode `heal`, only when the replacement verified —
 * or null. Never throws: the caller rethrows the original error on null.
 */
export async function healElement(
  failedLocator: string,
  step: string,
): Promise<WebdriverIO.Element | null> {
  const settings = getSelfHealingSettings();
  let mode: SelfHealingMode;
  try {
    mode = effectiveHealingMode(settings);
  } catch (e) {
    log.warn(`Self-healing: ${(e as Error).message} — healing skipped`);
    return null;
  }
  if (mode === "off" || !isNativeContext()) return null;
  try {
    return await attemptHeal(failedLocator, step, mode);
  } catch (e) {
    log.warn(`Self-healing: failed for "${step}" — ${(e as Error).message}`);
    return null;
  }
}

async function attemptHeal(
  failedLocator: string,
  step: string,
  mode: SelfHealingMode,
): Promise<WebdriverIO.Element | null> {
  const settings = getSelfHealingSettings();
  const evidence = await collectHealingEvidence(step, failedLocator);
  let proposal = await proposeHeal(evidence, settings);
  let element: WebdriverIO.Element | null = null;
  let selector = "";
  let verifyError: string | null = null;

  const verify = async (result: HealResult): Promise<void> => {
    selector = buildHealedSelector(evidence.platform, result);
    element = await verifyHealedSelector(selector);
  };
  if (proposal.ok) {
    try {
      await verify(proposal.result);
    } catch (e) {
      verifyError = (e as Error).message;
      if (proposal.source === "cache") {
        // The cached fix no longer matches the screen: ask again rather than trust stale data.
        proposal = await proposeHeal(evidence, settings, { skipCache: true });
        verifyError = null;
        if (proposal.ok) {
          try {
            await verify(proposal.result);
          } catch (e2) {
            verifyError = (e2 as Error).message;
          }
        }
      }
    }
  }

  const backend = settings.backend;
  const event = (outcome: HealOutcome, extra: Partial<HealEvent> = {}): Omit<HealEvent, "ts"> => ({
    mode,
    outcome,
    source: proposal.ok ? proposal.source : null,
    platform: proposal.evidence.platform,
    screen: proposal.evidence.screen,
    failedDescription: proposal.evidence.failedDescription,
    failedLocator: proposal.evidence.failedLocator,
    strategy: proposal.result?.strategy ?? null,
    value: proposal.result?.value ?? null,
    reasoning: proposal.result?.reasoning ?? null,
    backend: backend?.name ?? null,
    model: backend?.model ?? null,
    error: null,
    screenshot: null,
    ...extra,
  });

  if (!proposal.ok || !element) {
    const outcome: HealOutcome = !proposal.ok ? proposal.reason : "unverified";
    const why = !proposal.ok ? proposal.message : (verifyError ?? "not verified");
    recordHealEvent(event(outcome, { error: why }), settings);
    log.warn(`Self-healing: no usable fix for "${step}" (${outcome}: ${why})`);
    await attach(`[self-healing] no fix — ${step}`, `${outcome}: ${why}`);
    return null;
  }

  const found: WebdriverIO.Element = element;
  const { result } = proposal;
  const screenshot = await screenshotElement(found, settings.dir, step);
  rememberHeal(proposal.cacheKey, result, settings);
  const details = [
    `Step: ${step}`,
    `Failed selector: ${proposal.evidence.failedLocator}`,
    `Proposed: ${result.strategy}: ${result.value}`,
    `As a selector: ${selector}`,
    `Reasoning: ${result.reasoning}`,
    `Screen: ${proposal.evidence.platform}, ${proposal.evidence.screen}`,
    `Source: ${proposal.source === "cache" ? "cache (no new AI call)" : `${backend?.name ?? "?"} / ${backend?.model ?? "?"}`}`,
    `Mode: ${mode}`,
    "Fix the page object — a healed or suggested locator is never written back automatically.",
  ].join("\n");

  if (mode === "suggest") {
    recordHealEvent(event("suggested", { screenshot }), settings);
    log.warn(`Self-healing: suggested ${selector} for "${step}" — the step still fails`);
    await attach(`[self-healing] suggestion — ${step}`, details, screenshot);
    label(HEAL_SUGGESTION_TAG);
    return null;
  }

  recordHealEvent(event("healed", { screenshot }), settings);
  log.warn(`Self-healing: HEALED "${step}" with ${selector} — not a clean pass`);
  await attach(`[self-healing] HEALED — ${step}`, details, screenshot);
  label(SELF_HEALED_TAG);
  return found;
}

async function attach(name: string, body: string, screenshot: string | null = null): Promise<void> {
  try {
    await addAttachment(name, body, "text/plain");
    if (screenshot)
      await addAttachment(`${name} (element)`, fs.readFileSync(screenshot), "image/png");
  } catch {
    // reporting never changes the outcome
  }
}

function label(tag: string): void {
  try {
    addLabel("tag", tag);
  } catch {
    // reporting never changes the outcome
  }
}

async function screenshotElement(
  element: WebdriverIO.Element,
  dir: string,
  step: string,
): Promise<string | null> {
  try {
    const folder = path.join(dir, "screenshots");
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(
      folder,
      `${Date.now()}-${step.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60)}.png`,
    );
    await element.saveScreenshot(file);
    return file;
  } catch {
    return null;
  }
}

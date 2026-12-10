/**
 * Screen snapshot for self-healing: the visible elements of the current native screen, ranked by
 * how well they match the failed step. Only structural attributes and short visible text are
 * collected (see `pageSource.ts`). Sanitizing (emails, IDs) happens in
 * `@igs/mobile-core/healing` before anything is sent.
 */
import { log } from "@igs/mobile-core/log";
import type { HealingCandidateElement, HealingEvidence } from "@igs/mobile-core/healing";
import { browser } from "@wdio/globals";

import { getPlatform } from "../platform";
import { parsePageSource, toCandidate } from "./pageSource";

/** Candidates sent to the healer. */
export const MAX_HEAL_CANDIDATES = 50;

/** Lower-case words of at least 3 letters or digits. */
const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];

/** The words that name what the step was after: its description and its selector's text. */
function stepWords(failedDescription: string, failedLocator: string): Set<string> {
  return new Set([...words(failedDescription), ...words(failedLocator)]);
}

/** How many of the step's words a candidate's identifying text contains. */
function score(c: HealingCandidateElement, wanted: Set<string>): number {
  const own = new Set(
    words(
      [c.accessibilityId, c.resourceId?.split("/").pop(), c.text, c.hint, c.type.split(".").pop()]
        .filter(Boolean)
        .join(" "),
    ),
  );
  let hits = 0;
  for (const w of wanted) if (own.has(w)) hits += 2;
  return hits + (c.clickable ? 1 : 0);
}

/** The best {@link MAX_HEAL_CANDIDATES}, best match first; ties keep screen order. */
export function rankCandidates(
  candidates: HealingCandidateElement[],
  failedDescription: string,
  failedLocator: string,
): HealingCandidateElement[] {
  const wanted = stepWords(failedDescription, failedLocator);
  return candidates
    .map((c, i) => ({ c, i, s: score(c, wanted) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, MAX_HEAL_CANDIDATES)
    .map((x) => x.c);
}

/** Where the app is, as far as the driver says: never throws. */
async function describeScreen(
  platform: "android" | "ios",
  navBarTitle: string | undefined,
): Promise<string> {
  const parts: string[] = [];
  try {
    if (platform === "android") {
      const driver = browser as unknown as {
        getCurrentPackage(): Promise<string>;
        getCurrentActivity(): Promise<string>;
      };
      parts.push(`${await driver.getCurrentPackage()}/${await driver.getCurrentActivity()}`);
    } else {
      const info = (await browser.execute("mobile: activeAppInfo")) as { bundleId?: string };
      if (info?.bundleId) parts.push(info.bundleId);
    }
  } catch {
    // the screen name is context for the healer, never required
  }
  if (navBarTitle) parts.push(`(${navBarTitle})`);
  return parts.join(" ") || "unknown screen";
}

/**
 * Reads the current screen into {@link HealingEvidence}. Throws if the page source can't be read;
 * the caller then fails the step with its original error.
 */
export async function collectHealingEvidence(
  failedDescription: string,
  failedLocator: string,
): Promise<HealingEvidence> {
  const platform = getPlatform();
  const nodes = parsePageSource(await browser.getPageSource());
  const candidates = nodes
    .map((n) => toCandidate(n, platform))
    .filter((c): c is HealingCandidateElement => c !== null);
  if (candidates.length === 0) log.warn("Self-healing: the page source has no usable elements");
  const navBar = nodes.find((n) => n.tag === "XCUIElementTypeNavigationBar")?.attrs.name;
  return {
    platform,
    screen: await describeScreen(platform, navBar),
    failedDescription,
    failedLocator,
    candidates: rankCandidates(candidates, failedDescription, failedLocator),
  };
}

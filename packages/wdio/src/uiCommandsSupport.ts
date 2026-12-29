/**
 * UICommands' types and the helpers its commands share (masking, element handling, web-view
 * zoom, alert text, timestamps). Moved out of uiCommands.ts for its size (IGS review AR-165,
 * AR165-029), unchanged; the helpers are internal (not exported by the package), the types are
 * exported through uiCommands.ts as before.
 */
import { log } from "@igs/mobile-core/log";
import { addAttachment, step } from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";
import type { ChainablePromiseElement, MobileScrollIntoViewOptions } from "webdriverio";

import { callerFrames } from "./callerFrames";
import { getElementRecovery, isMissingElementError } from "./elementRecovery";
import { getPlatform } from "./platform";
import { attachBrowserScreenshot } from "./screenshots";

/** An element as page objects hand it over: a `$()` result, awaited or not. */
export type UIElement = ChainablePromiseElement | WebdriverIO.Element;

/** Options for `genericSetValue` and `genericTypeSequentially`. */
export type SetValueOptions = {
  /** Mask the value in the step name and logs (passwords, tokens, PINs). The field still gets the real value. */
  sensitive?: boolean;
};

/** A swipe / scroll direction: the way the finger moves (`"up"` reveals content further down). */
export type SwipeDirection = "up" | "down" | "left" | "right";

/**
 * Options for `genericScrollIntoView` on a native screen (WebdriverIO's mobile `scrollIntoView`).
 * `direction` is the way the content scrolls (`"down"` = towards the end of a list); defaults:
 * down, 10 scrolls, the screen's default scrollable view.
 */
export type MobileScrollOptions = Pick<
  MobileScrollIntoViewOptions,
  "direction" | "maxScrolls" | "scrollableElement" | "percent" | "duration"
>;

/** Options for `genericSwipe`: how far (0–1 of the area), how long, and inside which element. */
export type SwipeOptions = {
  percent?: number;
  duration?: number;
  scrollableElement?: UIElement;
};

/** Which web view `genericSwitchToWebView` picks: exact string or RegExp on its title / URL. */
export type WebViewMatch = {
  title?: string | RegExp;
  url?: string | RegExp;
  /** How long to wait for the web view to be available, in ms (default: the `standard` wait tier, 10 s). */
  timeout?: number;
};

/** Options for `genericWaitForLoaderGone`. */
export type LoaderWaitOptions = {
  /** How long to watch for the loader to show at all, in ms (default 2000). */
  appearTimeout?: number;
};

/** Options for `genericWaitForText`. */
export type WaitForTextOptions = {
  /** Match when the text contains `expected` instead of equalling it (both trimmed). */
  containing?: boolean;
};

/** What a masked value shows as in the report. */
export const MASKED = "******";

/** A step, description or selector that says its value is a secret. */
export const SENSITIVE_NAME =
  /pass(?:word|code|phrase)|secret|token|\botp\b|\bpin\b|api[\s_-]?key/i;

/**
 * Whether the element is a password field: Android `password="true"`, an iOS
 * `XCUIElementTypeSecureTextField`, a web view `type="password"`. Looks for at most 1 s and
 * reads `false` when it can't tell: the name rule and `{ sensitive: true }` still apply.
 */
export async function isPasswordField(el: UIElement): Promise<boolean> {
  try {
    const element = await toElement(el);
    await element.waitForExist({ timeout: 1000 });
    if (isNativeContext()) {
      if (getPlatform() === "ios") {
        return /SecureTextField/.test(String(await element.getAttribute("type")));
      }
      return (await element.getAttribute("password")) === "true";
    }
    return String(await element.getAttribute("type")).toLowerCase() === "password";
  } catch {
    return false;
  }
}

/** The value as the report shows it: masked when asked, when a name says so, or for a password field. */
export async function reportedValue(
  el: UIElement,
  value: string,
  description: string | undefined,
  command: string,
  options: SetValueOptions,
): Promise<string> {
  const secret =
    options.sensitive ||
    SENSITIVE_NAME.test(`${command} ${description ?? ""} ${await describeElement(el)}`) ||
    (await isPasswordField(el));
  return secret ? MASKED : value;
}

/**
 * The element's selector for step names and logs. A `$()` result that is not awaited yet holds it
 * as a promise (WebdriverIO 9), so it is awaited: read synchronously it shows "[object Promise]".
 */
export const describeElement = async (el: UIElement): Promise<string> =>
  String((await el.selector) ?? "element");

/** The element itself: awaits a `$()` result; an awaited element passes through. */
export const toElement = async (el: UIElement): Promise<WebdriverIO.Element> =>
  (await el) as WebdriverIO.Element;

/**
 * Resolve `el` and run `run` on it. If the element can't be found, give the registered element
 * recovery a chance (none by default; `@igs/mobile-healing/wdio` registers self-healing): in mode `heal` a verified replacement is used for this one
 * retry, in `suggest` the proposal is only recorded. Only a "not found" error heals; any other
 * error, and any error of the retry itself, propagates unchanged — and when nothing was healed
 * the original error is the one rethrown.
 */
export async function onElement<T>(
  command: string,
  el: UIElement,
  description: string | undefined,
  run: (element: WebdriverIO.Element) => Promise<T>,
): Promise<T> {
  try {
    return await run(await toElement(el));
  } catch (error) {
    if (!isMissingElementError(error)) throw error;
    const recover = getElementRecovery();
    if (!recover) throw error;
    let healed: WebdriverIO.Element | null = null;
    try {
      healed = await recover(
        await describeElement(el),
        [command, description].filter(Boolean).join(" - "),
      );
    } catch (e) {
      log.warn(`Element recovery failed for "${command}" — ${(e as Error).message}`);
    }
    if (!healed) throw error;
    return run(healed);
  }
}

/** True on a native app screen; false in a web view (or a desktop browser session). */
export const isNativeContext = (): boolean => Boolean(browser.isMobile && browser.isNativeContext);

/**
 * Web view only: set the page zoom to `arguments[0]` and resolve with the previous zoom once the
 * page has repainted (two animation frames). A string, so the package needs no DOM types.
 */
export const ZOOM_SCRIPT =
  "const before = document.body.style.zoom || '1';" +
  "document.body.style.zoom = String(arguments[0]);" +
  "return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(before))));";

/** Web view only: restore the page zoom to `arguments[0]`. */
export const RESTORE_ZOOM_SCRIPT = "document.body.style.zoom = arguments[0];";

/**
 * Run one command inside an Allure step named `<command> - <description> (<target>)`. The element's
 * selector is attached as "Locator" before the action runs, so a failed action still names its
 * element; a value the command read is attached as "Output" (masked when a name says it is a
 * secret). On failure: log, attach "Called from" (the Page Object / Business Function / test lines
 * that called the command) and a failure screenshot, rethrow.
 */
export async function commandStep<T>(
  command: string,
  targetOf: string | Promise<string> | undefined,
  description: string | undefined,
  action: () => Promise<T>,
  {
    input: inputOf,
    output = false,
    locator = true,
  }: { input?: string | Promise<string>; output?: boolean; locator?: boolean } = {},
): Promise<T> {
  // Read first, before any await, while the call chain is intact: an error thrown inside the
  // Allure step loses it. (So the target and input arrive as promises, awaited below.)
  const calledFrom = callerFrames();
  const target = await targetOf;
  const input = await inputOf;
  const name =
    [command, description].filter(Boolean).join(" - ") +
    (target ? ` (${target})` : "") +
    (input !== undefined ? ` | Input: ${input}` : "");
  const secret = SENSITIVE_NAME.test(`${command} ${description ?? ""} ${target ?? ""}`);
  log.debug(name);
  return step(name, async () => {
    if (locator && target) await addAttachment("Locator", target, "text/plain");
    let result: T;
    try {
      result = await action();
    } catch (error) {
      log.error(`${command} failed — ${description ?? target ?? ""}`, { error: String(error) });
      if (calledFrom.length)
        await addAttachment("Called from", calledFrom.join("\n"), "text/plain");
      await attachBrowserScreenshot(command, true);
      throw error;
    }
    if (output) await addAttachment("Output", secret ? MASKED : String(result), "text/plain");
    return result;
  });
}

/** A string literal for an XPath expression, whatever quotes the text contains. */
export function xpathLiteral(text: string): string {
  if (!text.includes('"')) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return `concat(${text
    .split('"')
    .map((part) => `"${part}"`)
    .join(`, '"', `)})`;
}

/**
 * The selector for a dropdown / picker option whose visible text is exactly `text`: a UiSelector
 * on Android, a predicate on iOS, an XPath in a web view.
 */
export function optionSelector(text: string): string {
  if (!isNativeContext()) return `//*[normalize-space(text())=${xpathLiteral(text.trim())}]`;
  const quoted = `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return getPlatform() === "ios"
    ? `-ios predicate string:label == ${quoted}`
    : `android=new UiSelector().text(${quoted})`;
}

/**
 * Whether a checkbox / switch / toggle is on. Android reports it in `checked`; an iOS switch in
 * its `value` ("1" / "0"), other iOS controls and web views in the selected state.
 */
export async function readChecked(el: WebdriverIO.Element): Promise<boolean> {
  if (isNativeContext()) {
    if (getPlatform() === "android") return (await el.getAttribute("checked")) === "true";
    const value = await el.getAttribute("value");
    if (value === "1" || value === "0") return value === "1";
  }
  return el.isSelected();
}

/** Click the control if it isn't in the wanted state, then wait until it is (or throw). */
export async function setChecked(el: WebdriverIO.Element, wanted: boolean): Promise<void> {
  if ((await readChecked(el)) === wanted) return;
  await el.click();
  await browser.waitUntil(async () => (await readChecked(el)) === wanted, {
    timeoutMsg: `${await describeElement(el)} is still ${wanted ? "unchecked" : "checked"} after the click`,
  });
}

/** Message of the timeout `displayedWithin` raises, so it can tell its own timeout from other errors. */
export const NOT_DISPLAYED_IN_TIME = "__igs_not_displayed_within__";

/**
 * Whether the element is displayed within `timeout` ms (`false` on timeout, no throw). Any other
 * error — a lost session, a crashed driver — is rethrown, never read as "not displayed".
 */
export async function displayedWithin(el: UIElement, timeout: number): Promise<boolean> {
  try {
    await (await toElement(el)).waitForDisplayed({ timeout, timeoutMsg: NOT_DISPLAYED_IN_TIME });
    return true;
  } catch (error) {
    if (String(error).includes(NOT_DISPLAYED_IN_TIME)) return false;
    throw error;
  }
}

/** The alert's text once one is open (waits up to `timeout`); throws if none opens. */
export async function waitForAlertText(timeout: number): Promise<string> {
  let text = "";
  await browser.waitUntil(
    async () => {
      try {
        text = await browser.getAlertText();
        return true;
      } catch {
        return false; // no alert open yet
      }
    },
    { timeout, timeoutMsg: `No alert appeared within ${timeout}ms` },
  );
  return text;
}

/** `YYYYMMDD_HHMMSS` in local time. */
export function fileTimestamp(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_` +
    `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  );
}

/**
 * UICommands — the page-object action layer (master prompt §8, rule R7): page objects call
 * `UICommands.generic*()`, never raw `element.click()` / `element.setValue()`. Each command runs
 * inside an Allure step named after its `description` (the only logging a page object does, rule
 * R10), attaches what it read, and on failure attaches a screenshot and rethrows the original
 * WebdriverIO error. Commands never return a manufactured success flag (No False Pass): actions
 * return `void`, reads return what the app showed.
 *
 * Native app screens and web views differ, so a few commands pick their implementation by the
 * session's context: double-tap, select-by-value, checkbox state, the custom-dropdown option
 * selector, and the screenshot zoom. The README lists what each does where.
 *
 * Desktop browser sessions (a web app, no Appium) use the web-view branch of every command, plus
 * the page commands (open URL, read URL / title / attribute, select by visible text, upload a file,
 * switch window or frame, drag and drop, refresh). The device-only commands — hide keyboard, swipe,
 * long press, orientation, background app, web view / native context switches — throw a clear
 * error in a desktop browser instead of an opaque driver error.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { log } from "@igs/mobile-core/log";
import { addAttachment, step } from "@wdio/allure-reporter";
import { $, browser } from "@wdio/globals";
import type { ChainablePromiseElement, MobileScrollIntoViewOptions } from "webdriverio";

import { callerFrames } from "./callerFrames";
import { healElement, isMissingElementError } from "./healing/heal";
import { getPlatform } from "./platform";
import {
  attachBrowserScreenshot,
  ScreenshotManager,
  screenshotsEnabled,
  stampScreenshot,
} from "./screenshots";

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
  /** How long to wait for the web view to be available, in ms (default 10000). */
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
const MASKED = "******";

/** A step, description or selector that says its value is a secret. */
const SENSITIVE_NAME = /pass(?:word|code|phrase)|secret|token|\botp\b|\bpin\b|api[\s_-]?key/i;

/**
 * Whether the element is a password field: Android `password="true"`, an iOS
 * `XCUIElementTypeSecureTextField`, a web view `type="password"`. Looks for at most 1 s and
 * reads `false` when it can't tell: the name rule and `{ sensitive: true }` still apply.
 */
async function isPasswordField(el: UIElement): Promise<boolean> {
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
async function reportedValue(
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
const describeElement = async (el: UIElement): Promise<string> =>
  String((await el.selector) ?? "element");

/** The element itself: awaits a `$()` result; an awaited element passes through. */
const toElement = async (el: UIElement): Promise<WebdriverIO.Element> =>
  (await el) as WebdriverIO.Element;

/**
 * Resolve `el` and run `run` on it. If the element can't be found, give self-healing a chance (a
 * no-op until the repo turns it on): in mode `heal` a verified replacement is used for this one
 * retry, in `suggest` the proposal is only recorded. Only a "not found" error heals; any other
 * error, and any error of the retry itself, propagates unchanged — and when nothing was healed
 * the original error is the one rethrown.
 */
async function onElement<T>(
  command: string,
  el: UIElement,
  description: string | undefined,
  run: (element: WebdriverIO.Element) => Promise<T>,
): Promise<T> {
  try {
    return await run(await toElement(el));
  } catch (error) {
    if (!isMissingElementError(error)) throw error;
    const healed = await healElement(
      await describeElement(el),
      [command, description].filter(Boolean).join(" - "),
    );
    if (!healed) throw error;
    return run(healed);
  }
}

/** True on a native app screen; false in a web view (or a desktop browser session). */
const isNativeContext = (): boolean => Boolean(browser.isMobile && browser.isNativeContext);

/** Throw when the session is a desktop browser: `command` needs a device (Appium). */
function requireDevice(command: string): void {
  if (!browser.isMobile) {
    throw new Error(
      `${command} needs a mobile device session (Appium); this session is a desktop browser`,
    );
  }
}

/** What `genericSwitchToWindow` waits for: a window whose title or URL matches. */
export type WindowMatch = {
  title?: string | RegExp;
  url?: string | RegExp;
  /** How long to wait for the window to open, in ms (default 10000). */
  timeout?: number;
};

/** Whether `value` matches `want` (exact string, or RegExp). */
const matchesText = (value: string, want: string | RegExp): boolean =>
  typeof want === "string" ? value === want : want.test(value);

/**
 * Web view only: set the page zoom to `arguments[0]` and resolve with the previous zoom once the
 * page has repainted (two animation frames). A string, so the package needs no DOM types.
 */
const ZOOM_SCRIPT =
  "const before = document.body.style.zoom || '1';" +
  "document.body.style.zoom = String(arguments[0]);" +
  "return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(before))));";

/** Web view only: restore the page zoom to `arguments[0]`. */
const RESTORE_ZOOM_SCRIPT = "document.body.style.zoom = arguments[0];";

/**
 * Run one command inside an Allure step named `<command> - <description> (<target>)`. The element's
 * selector is attached as "Locator" before the action runs, so a failed action still names its
 * element; a value the command read is attached as "Output" (masked when a name says it is a
 * secret). On failure: log, attach "Called from" (the Page Object / Business Function / test lines
 * that called the command) and a failure screenshot, rethrow.
 */
async function commandStep<T>(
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
function xpathLiteral(text: string): string {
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
function optionSelector(text: string): string {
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
async function readChecked(el: WebdriverIO.Element): Promise<boolean> {
  if (isNativeContext()) {
    if (getPlatform() === "android") return (await el.getAttribute("checked")) === "true";
    const value = await el.getAttribute("value");
    if (value === "1" || value === "0") return value === "1";
  }
  return el.isSelected();
}

/** Click the control if it isn't in the wanted state, then wait until it is (or throw). */
async function setChecked(el: WebdriverIO.Element, wanted: boolean): Promise<void> {
  if ((await readChecked(el)) === wanted) return;
  await el.click();
  await browser.waitUntil(async () => (await readChecked(el)) === wanted, {
    timeoutMsg: `${await describeElement(el)} is still ${wanted ? "unchecked" : "checked"} after the click`,
  });
}

/** Message of the timeout `displayedWithin` raises, so it can tell its own timeout from other errors. */
const NOT_DISPLAYED_IN_TIME = "__igs_not_displayed_within__";

/**
 * Whether the element is displayed within `timeout` ms (`false` on timeout, no throw). Any other
 * error — a lost session, a crashed driver — is rethrown, never read as "not displayed".
 */
async function displayedWithin(el: UIElement, timeout: number): Promise<boolean> {
  try {
    await (await toElement(el)).waitForDisplayed({ timeout, timeoutMsg: NOT_DISPLAYED_IN_TIME });
    return true;
  } catch (error) {
    if (String(error).includes(NOT_DISPLAYED_IN_TIME)) return false;
    throw error;
  }
}

/** The alert's text once one is open (waits up to `timeout`); throws if none opens. */
async function waitForAlertText(timeout: number): Promise<string> {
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
function fileTimestamp(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_` +
    `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  );
}

export class UICommands {
  // ── Actions ─────────────────────────────────────────────────────────────────────────────────

  /** Click (tap) an element. */
  static async genericClick(el: UIElement, description?: string): Promise<void> {
    await commandStep("Click", describeElement(el), description, async () => {
      await onElement("Click", el, description, (element) => element.click());
    });
  }

  /**
   * Double-click / double-tap an element. Native screens use the driver's gesture
   * (`mobile: doubleClickGesture` on Android, `mobile: doubleTap` on iOS); web views a mouse
   * double-click.
   */
  static async genericDoubleClick(el: UIElement, description?: string): Promise<void> {
    await commandStep("Double Click", describeElement(el), description, async () => {
      await onElement("Double Click", el, description, async (element) => {
        if (!isNativeContext()) return element.doubleClick();
        const gesture =
          getPlatform() === "ios" ? "mobile: doubleTap" : "mobile: doubleClickGesture";
        await browser.execute(gesture, { elementId: element.elementId });
      });
    });
  }

  /**
   * Replace an input's value. The report masks it when `{ sensitive: true }` is passed, when the
   * description or selector says password / PIN / token / OTP / secret / API key, or when the
   * field is a password field.
   */
  static async genericSetValue(
    el: UIElement,
    value: string,
    description?: string,
    options: SetValueOptions = {},
  ): Promise<void> {
    await commandStep(
      "Set Value",
      describeElement(el),
      description,
      async () => {
        await onElement("Set Value", el, description, (element) => element.setValue(value));
      },
      { input: reportedValue(el, value, description, "Set Value", options) },
    );
  }

  /** Clear an input. */
  static async genericClearValue(el: UIElement, description?: string): Promise<void> {
    await commandStep("Clear Value", describeElement(el), description, async () => {
      await onElement("Clear Value", el, description, (element) => element.clearValue());
    });
  }

  /**
   * Select a dropdown / picker option by its value. Web view: the `<select>` option whose
   * `value` attribute matches. iOS native: sets a picker wheel to `value`. Android native
   * pickers have no settable value — use `genericSelectCustomDropdown` (this throws and says so).
   */
  static async genericSelectByValue(
    el: UIElement,
    value: string,
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Select By Value",
      describeElement(el),
      description,
      async () => {
        await onElement("Select By Value", el, description, async (element) => {
          if (!isNativeContext()) return element.selectByAttribute("value", value);
          if (getPlatform() === "ios") return element.setValue(value);
          throw new Error(
            "genericSelectByValue: an Android native picker has no value to set — open it and " +
              "pick the option with genericSelectCustomDropdown(el, optionText)",
          );
        });
      },
      { input: value },
    );
  }

  /**
   * Open a custom dropdown / picker and pick the option whose visible text is exactly
   * `optionText` (exact match, so "Site" never picks "Site Admin"). Waits for the option to show.
   */
  static async genericSelectCustomDropdown(
    el: UIElement,
    optionText: string,
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Select Custom Dropdown",
      describeElement(el),
      description,
      async () => {
        await onElement("Select Custom Dropdown", el, description, (element) => element.click());
        const option = await $(optionSelector(optionText));
        await option.waitForDisplayed({
          timeoutMsg: `Dropdown option "${optionText}" did not appear`,
        });
        await option.click();
      },
      { input: optionText },
    );
  }

  /** Move the pointer over an element (web views; touch screens have no hover). */
  static async genericMoveTo(el: UIElement, description?: string): Promise<void> {
    await commandStep("Move To", describeElement(el), description, async () => {
      await onElement("Move To", el, description, (element) => element.moveTo());
    });
  }

  /** Check a checkbox / switch: clicks only if it is off, then waits until it reads on. */
  static async genericSelectCheckbox(el: UIElement, description?: string): Promise<void> {
    await commandStep("Select Checkbox", describeElement(el), description, async () =>
      onElement("Select Checkbox", el, description, (element) => setChecked(element, true)),
    );
  }

  /** Uncheck a checkbox / switch: clicks only if it is on, then waits until it reads off. */
  static async genericDeselectCheckbox(el: UIElement, description?: string): Promise<void> {
    await commandStep("Deselect Checkbox", describeElement(el), description, async () =>
      onElement("Deselect Checkbox", el, description, (element) => setChecked(element, false)),
    );
  }

  /** Press a key (or key sequence) with `browser.keys()`, e.g. `"Enter"`, `["Control", "a"]`. */
  static async genericKeyPress(key: string | string[], description?: string): Promise<void> {
    await commandStep(
      "Key Press",
      undefined,
      description,
      async () => {
        await browser.keys(key);
      },
      { input: Array.isArray(key) ? key.join("+") : key },
    );
  }

  /**
   * Type into a field one character at a time, appending to what is there (`addValue` per
   * character) — for PIN / OTP boxes that move focus per digit or react to each key. Masked in
   * the report as `genericSetValue` is.
   */
  static async genericTypeSequentially(
    el: UIElement,
    text: string,
    description?: string,
    options: SetValueOptions = {},
  ): Promise<void> {
    await commandStep(
      "Type Sequentially",
      describeElement(el),
      description,
      async () => {
        await onElement("Type Sequentially", el, description, async (element) => {
          for (const char of text) await element.addValue(char);
        });
      },
      { input: reportedValue(el, text, description, "Type Sequentially", options) },
    );
  }

  /** Close the on-screen keyboard if it is showing (a no-op when it isn't). Device sessions only. */
  static async genericHideKeyboard(description?: string): Promise<void> {
    await commandStep("Hide Keyboard", undefined, description, async () => {
      requireDevice("genericHideKeyboard");
      if (await browser.isKeyboardShown()) await browser.hideKeyboard();
    });
  }

  // ── Gestures ────────────────────────────────────────────────────────────────────────────────

  /**
   * Bring the element on screen. Native screens swipe until it is displayed (WebdriverIO's mobile
   * `scrollIntoView`: default down, up to 10 swipes, the screen's scrollable view) and throw if it
   * never appears; web views use the browser's own `scrollIntoView` (the options don't apply).
   */
  static async genericScrollIntoView(
    el: UIElement,
    description?: string,
    options: MobileScrollOptions = {},
  ): Promise<void> {
    await commandStep("Scroll Into View", describeElement(el), description, async () => {
      await onElement("Scroll Into View", el, description, async (element) => {
        if (isNativeContext()) await element.scrollIntoView(options);
        else await element.scrollIntoView();
      });
    });
  }

  /**
   * Swipe the screen (or `scrollableElement`) in `direction` — the way the finger moves, so
   * `"up"` reveals content further down. Native screens only.
   */
  static async genericSwipe(
    direction: SwipeDirection,
    description?: string,
    options: SwipeOptions = {},
  ): Promise<void> {
    await commandStep(
      "Swipe",
      undefined,
      description,
      async () => {
        requireDevice("genericSwipe");
        await browser.swipe({ direction, ...options });
      },
      { input: direction },
    );
  }

  /**
   * Press and hold an element for `durationMs` (default 1500 ms) — context menus, drag handles.
   * Device sessions only (in a desktop browser: `genericDragAndDrop`, `genericMoveTo`).
   */
  static async genericLongPress(
    el: UIElement,
    description?: string,
    durationMs = 1500,
  ): Promise<void> {
    await commandStep(
      `Long Press (${durationMs}ms)`,
      describeElement(el),
      description,
      async () => {
        requireDevice("genericLongPress");
        await onElement("Long Press", el, description, (element) =>
          element.longPress({ duration: durationMs }),
        );
      },
    );
  }

  /** Rotate the device, then wait until it reports the new orientation. Device sessions only. */
  static async genericSetOrientation(
    orientation: "PORTRAIT" | "LANDSCAPE",
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Set Orientation",
      undefined,
      description,
      async () => {
        requireDevice("genericSetOrientation");
        await browser.setOrientation(orientation);
        await browser.waitUntil(async () => (await browser.getOrientation()) === orientation, {
          timeoutMsg: `Device did not report ${orientation} after rotating`,
        });
      },
      { input: orientation },
    );
  }

  /**
   * Send the app to the background for `seconds`, then bring it back (`mobile: backgroundApp`) —
   * session-timeout and resume checks. Bounded by `seconds`; not a wait for the app's UI.
   */
  static async genericBackgroundApp(seconds: number, description?: string): Promise<void> {
    await commandStep(`Background App (${seconds}s)`, undefined, description, async () => {
      requireDevice("genericBackgroundApp");
      await browser.execute("mobile: backgroundApp", { seconds });
    });
  }

  // ── Context and alerts ──────────────────────────────────────────────────────────────────────

  /**
   * Switch into a web view — the one whose title / URL matches `match` (exact string or RegExp),
   * or the first one when `match` names neither. Waits up to `match.timeout` (default 10 s).
   */
  static async genericSwitchToWebView(
    match: WebViewMatch = {},
    description?: string,
  ): Promise<void> {
    const { title, url, timeout = 10000 } = match;
    const target = [title && `title ${String(title)}`, url && `url ${String(url)}`]
      .filter(Boolean)
      .join(", ");
    await commandStep(
      "Switch To Web View",
      target || undefined,
      description,
      async () => {
        requireDevice("genericSwitchToWebView");
        if (title !== undefined || url !== undefined) {
          await browser.switchContext({ title, url, androidWebviewConnectTimeout: timeout });
          return;
        }
        let webView: string | undefined;
        await browser.waitUntil(
          async () => {
            const contexts = (await browser.getContexts()) as unknown[];
            webView = contexts
              .map((c) => (typeof c === "string" ? c : String((c as { id?: string }).id)))
              .find((id) => id.startsWith("WEBVIEW"));
            return webView !== undefined;
          },
          { timeout, timeoutMsg: `No web view appeared within ${timeout}ms` },
        );
        await browser.switchContext(webView as string);
      },
      // The target is a title / URL match, not an element's selector.
      { locator: false },
    );
  }

  /** Switch back to the native app screen. */
  static async genericSwitchToNative(description?: string): Promise<void> {
    await commandStep("Switch To Native", undefined, description, async () => {
      requireDevice("genericSwitchToNative");
      await browser.switchContext("NATIVE_APP");
    });
  }

  /**
   * Wait (up to `timeout`, default 10 s) for a system / app alert, accept it, and return the text
   * it showed — so the Business Function can check the real message. Throws if no alert opens.
   */
  static async genericAcceptAlert(timeout = 10000, description?: string): Promise<string> {
    return commandStep(
      "Accept Alert",
      undefined,
      description,
      async () => {
        const text = await waitForAlertText(timeout);
        await browser.acceptAlert();
        return text;
      },
      { output: true },
    );
  }

  /** As `genericAcceptAlert`, but dismisses (cancels) the alert. Returns the text it showed. */
  static async genericDismissAlert(timeout = 10000, description?: string): Promise<string> {
    return commandStep(
      "Dismiss Alert",
      undefined,
      description,
      async () => {
        const text = await waitForAlertText(timeout);
        await browser.dismissAlert();
        return text;
      },
      { output: true },
    );
  }

  // ── Web pages (desktop browser; most also work in a web view) ──────────────────────────────

  /**
   * Open a URL. A path (`/login`) is resolved against the config's `baseUrl`; a full URL is opened
   * as it is. Waits only for the page load the browser reports: wait for the page's first element
   * after it (§8.0).
   */
  static async genericOpenUrl(url: string, description?: string): Promise<void> {
    await commandStep(
      "Open URL",
      undefined,
      description,
      async () => {
        await browser.url(url);
      },
      { input: url },
    );
  }

  /** Reload the current page. */
  static async genericRefresh(description?: string): Promise<void> {
    await commandStep("Refresh", undefined, description, async () => {
      await browser.refresh();
    });
  }

  /** The current page's URL. */
  static async genericGetUrl(description?: string): Promise<string> {
    return commandStep("Get URL", undefined, description, async () => browser.getUrl(), {
      output: true,
    });
  }

  /** The current page's title. */
  static async genericGetTitle(description?: string): Promise<string> {
    return commandStep("Get Title", undefined, description, async () => browser.getTitle(), {
      output: true,
    });
  }

  /** An element's attribute (`href`, `aria-expanded`, …); `null` when the element has none. */
  static async genericGetAttribute(
    el: UIElement,
    name: string,
    description?: string,
  ): Promise<string | null> {
    return commandStep(
      "Get Attribute",
      describeElement(el),
      description,
      async () =>
        onElement("Get Attribute", el, description, (element) => element.getAttribute(name)),
      { input: name, output: true },
    );
  }

  /** Select the `<select>` option whose visible text is `text`. */
  static async genericSelectByVisibleText(
    el: UIElement,
    text: string,
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Select By Visible Text",
      describeElement(el),
      description,
      async () => {
        await onElement("Select By Visible Text", el, description, (element) =>
          element.selectByVisibleText(text),
        );
      },
      { input: text },
    );
  }

  /**
   * Put a local file into a file `<input>` (the path is resolved from the working directory).
   * Throws when the file does not exist, before the browser is touched.
   */
  static async genericUploadFile(
    el: UIElement,
    filePath: string,
    description?: string,
  ): Promise<void> {
    const absolute = path.resolve(filePath);
    await commandStep(
      "Upload File",
      describeElement(el),
      description,
      async () => {
        if (!fs.existsSync(absolute)) throw new Error(`genericUploadFile: no file at ${absolute}`);
        await onElement("Upload File", el, description, (element) => element.setValue(absolute));
      },
      { input: path.basename(absolute) },
    );
  }

  /** Drag an element and drop it on another. */
  static async genericDragAndDrop(
    source: UIElement,
    target: UIElement,
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Drag And Drop",
      describeElement(source),
      description,
      async () => {
        const to = await toElement(target);
        await onElement("Drag And Drop", source, description, (element) => element.dragAndDrop(to));
      },
      { input: describeElement(target) },
    );
  }

  /**
   * Switch to the browser window / tab whose title or URL matches (exact string or RegExp),
   * waiting up to `match.timeout` (default 10 s) for it to open. Throws when none matches.
   */
  static async genericSwitchToWindow(match: WindowMatch, description?: string): Promise<void> {
    const { title, url, timeout = 10000 } = match;
    if (title === undefined && url === undefined) {
      throw new Error("genericSwitchToWindow: give a title or a url to match");
    }
    const target = [title && `title ${String(title)}`, url && `url ${String(url)}`]
      .filter(Boolean)
      .join(", ");
    await commandStep(
      "Switch To Window",
      target,
      description,
      async () => {
        const fits = async (): Promise<boolean> =>
          (title === undefined || matchesText(await browser.getTitle(), title)) &&
          (url === undefined || matchesText(await browser.getUrl(), url));
        await browser.waitUntil(
          async () => {
            for (const handle of await browser.getWindowHandles()) {
              await browser.switchToWindow(handle);
              if (await fits()) return true;
            }
            return false;
          },
          { timeout, timeoutMsg: `No window matching ${target} within ${timeout}ms` },
        );
      },
      // The target is a title / URL match, not an element's selector.
      { locator: false },
    );
  }

  /** Switch into an `<iframe>` (the element that holds it). */
  static async genericSwitchToFrame(frame: UIElement, description?: string): Promise<void> {
    await commandStep("Switch To Frame", describeElement(frame), description, async () => {
      await browser.switchFrame(await toElement(frame));
    });
  }

  /** Leave every frame: back to the page's top-level document. */
  static async genericSwitchToMainDocument(description?: string): Promise<void> {
    await commandStep("Switch To Main Document", undefined, description, async () => {
      await browser.switchFrame(null);
    });
  }

  // ── Waits ───────────────────────────────────────────────────────────────────────────────────

  /**
   * Wait until the element is displayed — once per state transition (screen load, modal open),
   * not before every action (§8.0). `timeout` defaults to the runner's `waitforTimeout`.
   */
  static async genericWaitForDisplayed(
    el: UIElement,
    timeout?: number,
    description?: string,
  ): Promise<void> {
    const command = timeout ? `Wait For Displayed (${timeout}ms)` : "Wait For Displayed";
    await commandStep(command, describeElement(el), description, async () => {
      await (await toElement(el)).waitForDisplayed({ timeout });
    });
  }

  /** Wait until the element is gone or hidden. `timeout` defaults to the runner's `waitforTimeout`. */
  static async genericWaitForHidden(
    el: UIElement,
    timeout?: number,
    description?: string,
  ): Promise<void> {
    const command = timeout ? `Wait For Hidden (${timeout}ms)` : "Wait For Hidden";
    await commandStep(command, describeElement(el), description, async () => {
      await (await toElement(el)).waitForDisplayed({ timeout, reverse: true });
    });
  }

  /**
   * Wait for a loading indicator (spinner, progress bar, overlay) to go. A loader that never shows
   * within `appearTimeout` (default 2000 ms) is fine — the screen was fast. A loader that is still
   * showing after `timeout` (default: the runner's `waitforTimeout`) **fails** — it is never read
   * as "done".
   */
  static async genericWaitForLoaderGone(
    loader: UIElement,
    timeout?: number,
    description?: string,
    { appearTimeout = 2000 }: LoaderWaitOptions = {},
  ): Promise<void> {
    const command = timeout ? `Wait For Loader Gone (${timeout}ms)` : "Wait For Loader Gone";
    await commandStep(command, describeElement(loader), description, async () => {
      if (!(await displayedWithin(loader, appearTimeout))) return;
      await (
        await toElement(loader)
      ).waitForDisplayed({
        timeout,
        reverse: true,
        timeoutMsg: `Loader ${await describeElement(loader)} still showing — the screen never finished loading`,
      });
    });
  }

  /** Wait until the element is enabled (a Save button after the form is filled). */
  static async genericWaitForEnabled(
    el: UIElement,
    timeout?: number,
    description?: string,
  ): Promise<void> {
    const command = timeout ? `Wait For Enabled (${timeout}ms)` : "Wait For Enabled";
    await commandStep(command, describeElement(el), description, async () => {
      await (await toElement(el)).waitForEnabled({ timeout });
    });
  }

  /**
   * Wait until the element's text (trimmed) equals `expected` — or contains it with
   * `{ containing: true }` — and return the text it then shows.
   */
  static async genericWaitForText(
    el: UIElement,
    expected: string,
    timeout?: number,
    description?: string,
    { containing = false }: WaitForTextOptions = {},
  ): Promise<string> {
    const want = expected.trim();
    return commandStep(
      timeout ? `Wait For Text (${timeout}ms)` : "Wait For Text",
      describeElement(el),
      description,
      async () => {
        const element = await toElement(el);
        let last = "";
        const matches = async () => {
          last = (await element.getText()).trim();
          return containing ? last.includes(want) : last === want;
        };
        try {
          await browser.waitUntil(matches, { timeout });
        } catch (error) {
          throw new Error(
            `${await describeElement(el)} text never ${containing ? "contained" : "equalled"} "${want}" ` +
              `(last: "${last}"): ${String(error)}`,
          );
        }
        return last;
      },
      { input: want, output: true },
    );
  }

  // ── Reads (return what the app shows) ───────────────────────────────────────────────────────

  /** The element's text, as the app shows it (not trimmed). */
  static async genericGetText(el: UIElement, description?: string): Promise<string> {
    return commandStep(
      "Get Text",
      describeElement(el),
      description,
      async () => onElement("Get Text", el, description, (element) => element.getText()),
      { output: true },
    );
  }

  /** An input's current value. */
  static async genericGetValue(el: UIElement, description?: string): Promise<string> {
    return commandStep(
      "Get Value",
      describeElement(el),
      description,
      async () => onElement("Get Value", el, description, (element) => element.getValue()),
      { output: true },
    );
  }

  /** Whether the element is displayed right now — no wait (a visibility gate; `false` if absent). */
  static async genericIsDisplayed(el: UIElement, description?: string): Promise<boolean> {
    return commandStep(
      "Is Displayed",
      describeElement(el),
      description,
      async () => (await toElement(el)).isDisplayed(),
      { output: true },
    );
  }

  /**
   * Whether the element is displayed within `timeout` ms — `false` instead of a throw when it
   * doesn't show (an optional dialog, the §10.2 concurrent alert check). Errors other than the
   * timeout (a lost session) still throw.
   */
  static async genericIsDisplayedWithin(
    el: UIElement,
    timeout: number,
    description?: string,
  ): Promise<boolean> {
    return commandStep(
      `Is Displayed Within (${timeout}ms)`,
      describeElement(el),
      description,
      async () => displayedWithin(el, timeout),
      { output: true },
    );
  }

  /** Whether a checkbox / switch / option is on (Android `checked`, iOS switch `value`, else selected). */
  static async genericIsSelected(el: UIElement, description?: string): Promise<boolean> {
    return commandStep(
      "Is Selected",
      describeElement(el),
      description,
      async () => readChecked(await toElement(el)),
      { output: true },
    );
  }

  /** Whether the element is enabled. */
  static async genericIsEnabled(el: UIElement, description?: string): Promise<boolean> {
    return commandStep(
      "Is Enabled",
      describeElement(el),
      description,
      async () => (await toElement(el)).isEnabled(),
      { output: true },
    );
  }

  // ── Screenshots ─────────────────────────────────────────────────────────────────────────────

  /**
   * Take a screenshot and attach it to the Allure report. Throws if the screenshot fails. Skipped
   * when the global screenshot switch is off (`configureScreenshots` / `UI_SCREENSHOTS`).
   */
  static async genericScreenshot(description?: string): Promise<void> {
    if (!screenshotsEnabled()) {
      log.debug(`Screenshot skipped (screenshots off): ${description ?? "Screenshot"}`);
      return;
    }
    await commandStep("Screenshot", undefined, description, async () => {
      const shot = await browser.takeScreenshot();
      ScreenshotManager.attachSuccessScreenshot(shot, description ?? "Screenshot");
    });
  }

  /**
   * Save a screenshot as `screenshots/<D_Mon_YYYY>/<name>_<YYYYMMDD_HHMMSS>.png` (under the
   * working directory), attach it to the Allure report, and return the file path. In a web view
   * `zoomLevel` (< 1 shows more content) is applied to the page for the shot and then restored;
   * a native screen can't be zoomed, so it is ignored there. The image carries the date-time strip
   * (0.10.0). Returns `""` and captures nothing when the global screenshot switch is off.
   */
  static async captureGenericScreenshot(screenshotName: string, zoomLevel = 1): Promise<string> {
    if (!screenshotsEnabled()) {
      log.debug(`Screenshot skipped (screenshots off): ${screenshotName}`);
      return "";
    }
    const now = new Date();
    const fileName = `${screenshotName.replace(/[^a-zA-Z0-9-_]/g, "_")}_${fileTimestamp(now)}.png`;
    const month = now.toLocaleString("en-US", { month: "short" });
    const dateFolder = `${now.getDate()}_${month}_${now.getFullYear()}`;
    const filePath = path.join(process.cwd(), "screenshots", dateFolder, fileName);

    return commandStep(
      "Capture Screenshot",
      undefined,
      screenshotName,
      async () => {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const zoom = !isNativeContext() && zoomLevel !== 1;
        const previous = zoom ? String(await browser.execute(ZOOM_SCRIPT, zoomLevel)) : undefined;
        try {
          const png = stampScreenshot(Buffer.from(await browser.takeScreenshot(), "base64"));
          fs.writeFileSync(filePath, png);
          await addAttachment(`Screenshot: ${screenshotName}`, png, "image/png");
        } finally {
          if (previous !== undefined) await browser.execute(RESTORE_ZOOM_SCRIPT, previous);
        }
        return filePath;
      },
      { output: true },
    );
  }
}

/** `UICommands.captureGenericScreenshot` as a plain function (the import §8.1 shows). */
export async function captureGenericScreenshot(
  screenshotName: string,
  zoomLevel = 1,
): Promise<string> {
  return UICommands.captureGenericScreenshot(screenshotName, zoomLevel);
}

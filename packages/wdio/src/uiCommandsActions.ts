/**
 * UICommands' actions, gestures, context switches and alerts. `UICommands` (uiCommands.ts)
 * extends this class, so page objects call them as before: `UICommands.genericClick(…)`. Moved
 * out of uiCommands.ts for its size (IGS review AR-165, AR165-029), unchanged.
 */
import { waitTimeout } from "@igs/mobile-core/timeouts";
import { $, browser } from "@wdio/globals";

import { getPlatform } from "./platform";

import {
  UIElement,
  SetValueOptions,
  SwipeDirection,
  MobileScrollOptions,
  SwipeOptions,
  WebViewMatch,
  reportedValue,
  describeElement,
  onElement,
  isNativeContext,
  commandStep,
  optionSelector,
  setChecked,
  waitForAlertText,
} from "./uiCommandsSupport";

/** The first half of `UICommands`; call the commands through `UICommands`. */
/** Throw when the session is a desktop browser: `command` needs a device (Appium). */
function requireDevice(command: string): void {
  if (!browser.isMobile) {
    throw new Error(
      `${command} needs a mobile device session (Appium); this session is a desktop browser`,
    );
  }
}

export class UICommandsActions {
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

  /** Close the on-screen keyboard if it is showing (a no-op when it isn't). */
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

  /** Press and hold an element for `durationMs` (default 1500 ms) — context menus, drag handles. */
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

  /** Rotate the device, then wait until it reports the new orientation. */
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
   * or the first one when `match` names neither. Waits up to `match.timeout` (default: the `standard` wait tier, 10 s).
   */
  static async genericSwitchToWebView(
    match: WebViewMatch = {},
    description?: string,
  ): Promise<void> {
    const { title, url, timeout = waitTimeout("standard") } = match;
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
   * Wait (up to `timeout`, default: the `standard` wait tier, 10 s) for a system / app alert, accept it, and return the text
   * it showed — so the Business Function can check the real message. Throws if no alert opens.
   */
  static async genericAcceptAlert(
    timeout = waitTimeout("standard"),
    description?: string,
  ): Promise<string> {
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
  static async genericDismissAlert(
    timeout = waitTimeout("standard"),
    description?: string,
  ): Promise<string> {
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
}

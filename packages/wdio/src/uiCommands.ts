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
 * the page commands (uiCommandsWebPage.ts). The device-only commands throw a clear error there.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { log } from "@igs/mobile-core/log";
import { addAttachment } from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";

import { ScreenshotManager, screenshotsEnabled, stampScreenshot } from "./screenshots";

import { UICommandsWebPage } from "./uiCommandsWebPage";
import {
  describeElement,
  toElement,
  onElement,
  isNativeContext,
  ZOOM_SCRIPT,
  RESTORE_ZOOM_SCRIPT,
  commandStep,
  readChecked,
  displayedWithin,
  fileTimestamp,
  type UIElement,
  type LoaderWaitOptions,
  type WaitForTextOptions,
} from "./uiCommandsSupport";

export type {
  UIElement,
  SetValueOptions,
  SwipeDirection,
  MobileScrollOptions,
  SwipeOptions,
  WebViewMatch,
  LoaderWaitOptions,
  WaitForTextOptions,
} from "./uiCommandsSupport";
export type { WindowMatch } from "./uiCommandsWebPage";

// The commands are split over two classes for size (AR165-029): actions, gestures, context and
// alerts in UICommandsActions (uiCommandsActions.ts); waits, reads and screenshots here.
export class UICommands extends UICommandsWebPage {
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
            { cause: error },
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

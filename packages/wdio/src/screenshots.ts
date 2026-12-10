import { log } from "@igs/mobile-core/log";
import { stampPng } from "@igs/mobile-core/screenshotStamp";
import allure from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";

/** Screenshot settings for UICommands, the assertions and the config's failure hook. All optional. */
export type ScreenshotSettings = {
  /**
   * Global screenshot switch. `false` skips every success screenshot (an assertion's `screenshot`
   * argument, `genericScreenshot`, `captureGenericScreenshot`, `ScreenshotManager`'s success
   * screenshots), even where the call asks for one; failure screenshots are still taken. The
   * `UI_SCREENSHOTS` env var (`true`/`false`) overrides it for a run. Default `true`.
   */
  screenshots?: boolean;
  /**
   * Draw the date and time (local with zone and UTC offset, then UTC) in a dark strip added below
   * every screenshot; the screen itself is not covered. Default `true`.
   */
  screenshotTimestamp?: boolean;
};

/** Env var that overrides the `screenshots` setting for a run (`true`/`false`, `1`/`0`, `on`/`off`). */
export const SCREENSHOTS_ENV = "UI_SCREENSHOTS";

// Process-wide, so every copy of the package in a process sees one value.
const SETTINGS_KEY = Symbol.for("@igs/mobile-wdio/screenshotSettings");
const shared = globalThis as unknown as Record<symbol, ScreenshotSettings | undefined>;

/** Set this repo's screenshot settings. Call once, before tests run (e.g. in the wdio config). */
export function configureScreenshots(settings: ScreenshotSettings): void {
  for (const [name, value] of Object.entries(settings ?? {})) {
    if (!["screenshots", "screenshotTimestamp"].includes(name)) {
      throw new Error(`configureScreenshots: unknown setting "${name}"`);
    }
    if (value !== undefined && typeof value !== "boolean") {
      throw new Error(`configureScreenshots: ${name} must be true or false, got ${String(value)}`);
    }
  }
  shared[SETTINGS_KEY] = { ...settings };
}

let warnedEnv = false;

/**
 * The global screenshot switch: the `UI_SCREENSHOTS` env var, then the `screenshots` setting, then
 * `true`. When `false`, only failure screenshots are taken.
 */
export function screenshotsEnabled(): boolean {
  const raw = process.env[SCREENSHOTS_ENV]?.trim().toLowerCase();
  if (raw) {
    if (["1", "true", "yes", "on"].includes(raw)) return true;
    if (["0", "false", "no", "off"].includes(raw)) return false;
    if (!warnedEnv) {
      warnedEnv = true;
      log.warn(`${SCREENSHOTS_ENV}="${process.env[SCREENSHOTS_ENV]}" is not true/false — ignored`);
    }
  }
  return shared[SETTINGS_KEY]?.screenshots ?? true;
}

/** `png` with the date-time strip below it, unless the `screenshotTimestamp` setting is `false`. */
export function stampScreenshot(png: Buffer): Buffer {
  if (shared[SETTINGS_KEY]?.screenshotTimestamp === false) return png;
  return stampPng(png);
}

/**
 * Take a screenshot of the running session and attach it to the Allure report. Never throws: a
 * failed screenshot is logged, so it can't hide the failure it was taken for. A success screenshot
 * is skipped when the global switch is off. Internal — used by the assertions and UICommands.
 */
export async function attachBrowserScreenshot(label: string, failure: boolean): Promise<void> {
  if (!failure && !screenshotsEnabled()) return;
  try {
    const shot = await browser.takeScreenshot();
    ScreenshotManager.attachScreenshot(shot, label, failure);
  } catch (error) {
    log.warn(`Screenshot for "${label}" failed (non-fatal): ${String(error)}`);
  }
}

/**
 * Attaches base64 screenshots (e.g. from `browser.takeScreenshot()`) to the Allure report, with
 * the date-time strip (0.10.0). Success screenshots are skipped when the global switch is off.
 */
export class ScreenshotManager {
  /** Attach a screenshot named after the test, labelled as a failure or a test screenshot. */
  static attachScreenshot(
    screenshotBase64: string,
    testTitle: string,
    isFailure: boolean = true,
  ): void {
    if (!isFailure && !screenshotsEnabled()) return;
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const screenshotType = isFailure ? "Failure Screenshot" : "Test Screenshot";

    allure.addAttachment(
      `${screenshotType} - ${testTitle} - ${timestamp}`,
      stampScreenshot(Buffer.from(screenshotBase64, "base64")),
      "image/png",
    );
  }

  /** Attach a screenshot labelled "Failure Screenshot". */
  static attachFailureScreenshot(screenshotBase64: string, testTitle: string): void {
    this.attachScreenshot(screenshotBase64, testTitle, true);
  }

  /** Attach a screenshot labelled "Test Screenshot". */
  static attachSuccessScreenshot(screenshotBase64: string, testTitle: string): void {
    this.attachScreenshot(screenshotBase64, testTitle, false);
  }
}

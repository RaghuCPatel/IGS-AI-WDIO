import * as path from "path";

/**
 * App-under-test identity — the ONE place the mobile binary + platform identifiers live.
 *
 * Capabilities (local / cloud / Device Farm) and AppHelper all read from here, so switching
 * build flavour (dev / qa / release) is an env change, never a code edit.
 *
 * Env overrides (set in .env locally; the Device Farm workflow sets ANDROID_APP_PATH):
 *   ANDROID_APP_PATH      path to the .apk        (default: android_apk/SampleApp.apk)
 *   ANDROID_APP_PACKAGE   Android applicationId   (optional — Appium reads it from the .apk)
 *   ANDROID_APP_ACTIVITY  Android launch activity (optional — Appium reads it from the .apk)
 *   IOS_APP_PATH          path to the .ipa        (default: android_apk/SampleApp.ipa)
 *   IOS_BUNDLE_ID         iOS bundle identifier   (optional for install; required by resetApp
 *                         and by IOS_APP_INSTALLED)
 *   IOS_APP_INSTALLED     true → the app is already on the device (TestFlight / App Store): no
 *                         install and no uninstall; launched by IOS_BUNDLE_ID
 *   IOS_WDA_URL           URL of a WebDriverAgent already running on the device, e.g.
 *                         http://[<tunnel address>]:8100 (`npm run ios:wda` starts it and prints it)
 */
export const APP_NAME = "SampleApp";

const ANDROID_APP_FILE = process.env.ANDROID_APP_PATH || "android_apk/SampleApp.apk";
const IOS_APP_FILE = process.env.IOS_APP_PATH || "android_apk/SampleApp.ipa";

export const ANDROID_APP = {
  /** Repo-relative path, as uploaded to Device Farm / BrowserStack. */
  file: ANDROID_APP_FILE,
  path: path.resolve(ANDROID_APP_FILE),
  appPackage: process.env.ANDROID_APP_PACKAGE ?? "",
  appActivity: process.env.ANDROID_APP_ACTIVITY ?? "",
} as const;

export const IOS_APP = {
  file: IOS_APP_FILE,
  path: path.resolve(IOS_APP_FILE),
  bundleId: process.env.IOS_BUNDLE_ID ?? "",
  /** The app is already installed (TestFlight / App Store): never install or uninstall it. */
  installed: process.env.IOS_APP_INSTALLED === "true",
  /** A WebDriverAgent already running on the device; empty → Appium builds and starts its own. */
  wdaUrl: process.env.IOS_WDA_URL ?? "",
} as const;

/**
 * Android package/activity capabilities — emitted only when set, so an unset value lets
 * UiAutomator2 derive them from the .apk instead of launching a wrong (stale) package.
 */
export function androidAppIdentityCaps(): Record<string, string> {
  return {
    ...(ANDROID_APP.appPackage && { "appium:appPackage": ANDROID_APP.appPackage }),
    ...(ANDROID_APP.appActivity && { "appium:appActivity": ANDROID_APP.appActivity }),
  };
}

/** iOS bundleId capability — emitted only when set (XCUITest reads it from the .ipa otherwise). */
export function iosAppIdentityCaps(): Record<string, string> {
  return IOS_APP.bundleId ? { "appium:bundleId": IOS_APP.bundleId } : {};
}

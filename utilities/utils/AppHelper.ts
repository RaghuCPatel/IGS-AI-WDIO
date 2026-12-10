import { browser } from "@wdio/globals";

import { getPlatform, resetApp as resetAppShared } from "@igs/mobile-wdio";

import { ANDROID_APP, APP_NAME, IOS_APP } from "../../config/app.config.js";

type AppiumBrowser = {
  getCurrentPackage(): Promise<string>;
} & WebdriverIO.Browser;

const isCloud = (process.env.EXECUTION_ENV ?? "local") === "cloud";

/**
 * Platform-aware app reset of any app by its bundle/package ID: the shared `resetApp` from
 * @igs/mobile-wdio, with this repo's execution environment (`EXECUTION_ENV`) and
 * iOS build path filled in.
 *
 * With IOS_APP_INSTALLED=true (a TestFlight build, no IPA to reinstall from) iOS uses the
 * cloud path — terminate + relaunch — so the reset never uninstalls the app from the device.
 */
export async function resetApp(bundleId: string): Promise<void> {
  const keepInstalledApp = getPlatform() === "ios" && IOS_APP.installed;
  await resetAppShared(bundleId, { cloud: isCloud || keepInstalledApp, iosAppPath: IOS_APP.path });
}

/**
 * Returns the app-under-test's bundle/package ID for the currently running platform,
 * from `config/app.config.ts` (IOS_BUNDLE_ID / ANDROID_APP_PACKAGE).
 * Android falls back to the package the session launched from the .apk.
 */
export async function getAppBundleId(): Promise<string> {
  if (getPlatform() === "ios") {
    if (!IOS_APP.bundleId) {
      throw new Error(`IOS_BUNDLE_ID is not set — required to reset the ${APP_NAME} iOS app.`);
    }
    return IOS_APP.bundleId;
  }
  return ANDROID_APP.appPackage || (await (browser as AppiumBrowser).getCurrentPackage());
}

/**
 * Convenience wrapper — auto-detects platform and resets the app under test (SampleApp).
 * This is what most spec files should call in beforeEach.
 *
 * Usage:
 *   import { resetAppUnderTest } from '../../../utilities/utils/AppHelper.js'
 *   beforeEach(async () => { await resetAppUnderTest() })
 */
export async function resetAppUnderTest(): Promise<void> {
  await resetApp(await getAppBundleId());
}

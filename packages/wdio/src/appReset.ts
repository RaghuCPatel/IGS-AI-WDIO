import { execSync } from "node:child_process";

import { browser } from "@wdio/globals";

import { getPlatform } from "./platform";

type AppiumBrowser = {
  terminateApp(bundleId: string): Promise<void>;
  activateApp(bundleId: string): Promise<void>;
} & WebdriverIO.Browser;

/** Where the session runs and, for local iOS, which build to reinstall. */
export type ResetAppOptions = {
  /** Cloud device farm (e.g. BrowserStack) instead of a local device. Default: false. */
  cloud?: boolean;
  /** Local iOS only: path of the .ipa reinstalled after the uninstall. Required there. */
  iosAppPath?: string;
};

/**
 * Platform-aware app reset: leaves the app freshly installed or with its data cleared, then
 * launched.
 *
 * Android (local and cloud) : `mobile: clearApp` + `activateApp`
 * iOS local                 : `mobile: removeApp` + reinstall via `ideviceinstaller` + `mobile: launchApp`
 * iOS cloud                 : `terminateApp` + `activateApp` (no `ideviceinstaller` on a farm)
 *
 * The bounded waits below are OS/process-lifecycle pauses (app termination, uninstall,
 * install, launch settling): there is no app UI element to wait on for "the OS finished
 * tearing down/installing the app". This is the bounded hard-wait exception AGENTS.md rule 5
 * allows, not an ordinary hard sleep; keep the durations if you touch this function.
 *
 * @param bundleId - iOS bundle ID or Android package of the app under test
 */
export async function resetApp(bundleId: string, options: ResetAppOptions = {}): Promise<void> {
  const { cloud = false, iosAppPath } = options;
  const caps = browser.capabilities as Record<string, unknown>;

  if (getPlatform() === "ios") {
    if (cloud) {
      try {
        await (browser as AppiumBrowser).terminateApp(bundleId);
        await browser.pause(1500); // audit-allow: C4.1 — OS-level process teardown, no app UI to wait on
      } catch {
        /* the app was not running */
      }
      await (browser as AppiumBrowser).activateApp(bundleId);
    } else {
      if (!iosAppPath) {
        throw new Error(
          "resetApp: iosAppPath is required to reinstall the app on a local iOS device.",
        );
      }
      const udid = (caps.udid as string) || (caps["appium:udid"] as string) || "";

      await browser.execute("mobile: removeApp", { bundleId });
      await browser.pause(2000); // audit-allow: C4.1 — OS-level uninstall, no app UI to wait on

      const udidFlag = udid ? `-u ${udid} ` : "";
      execSync(`ideviceinstaller ${udidFlag}-i "${iosAppPath}"`, { stdio: "pipe" });
      await browser.pause(3000); // audit-allow: C4.1 — device needs a moment to register the newly installed app

      await browser.execute("mobile: launchApp", { bundleId });
    }
  } else {
    // Use activateApp, not the `mobile:` launch variants, which BrowserStack blocks.
    await browser.execute("mobile: clearApp", { appId: bundleId });
    await browser.pause(1000); // audit-allow: C4.1 — OS-level data wipe, no app UI to wait on
    await (browser as AppiumBrowser).activateApp(bundleId);
  }
  await browser.pause(3000); // audit-allow: C4.1 — lets the freshly (re)launched app settle before the caller interacts with it
}

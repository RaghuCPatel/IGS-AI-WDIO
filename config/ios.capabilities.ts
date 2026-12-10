import type { DetectedDevice } from "@igs/mobile-wdio";

import { IOS_APP, iosAppIdentityCaps } from "./app.config";

/**
 * Capabilities for one local iOS device. The shared config factory (`config/wdio.conf.ts`)
 * detects the connected devices with libimobiledevice (`idevice_id`, `ideviceinfo`; or reads
 * `IOS_DEVICE_UDID` / `IOS_VERSION` / `IOS_DEVICE_NAME` when none is connected) and calls this
 * once per device.
 *
 * Two install modes (config/app.config.ts): install the IPA at IOS_APP_PATH (default), or
 * IOS_APP_INSTALLED=true for a TestFlight build already on the device. IOS_WDA_URL connects to
 * a WebDriverAgent already running on the device instead of building one.
 */
export function iosCapabilities(device: DetectedDevice): WebdriverIO.Capabilities {
  return {
    platformName: "iOS",
    "appium:deviceName": device.model,
    "appium:automationName": "XCUITest",
    "appium:udid": device.udid,
    "appium:platformVersion": device.version,
    ...(IOS_APP.installed ? installedAppCaps() : ipaInstallCaps()),
    ...(IOS_APP.wdaUrl && { "appium:webDriverAgentUrl": IOS_APP.wdaUrl }),
    "appium:autoAcceptAlerts": true,
    "appium:newCommandTimeout": 240,
    "appium:useNewWDA": false, // reuse existing WDA build — faster
    "appium:wdaLaunchTimeout": 120000,
    "appium:wdaConnectionTimeout": 120000,
    "appium:shouldUseSingletonTestManager": false,
  } as WebdriverIO.Capabilities;
}

/** Default: install the IPA at IOS_APP_PATH each session. */
function ipaInstallCaps(): Record<string, unknown> {
  return {
    "appium:app": IOS_APP.path, // installs the IPA on the device
    ...iosAppIdentityCaps(), // bundleId — used to launch after install
    "appium:noReset": false, // false = reinstall the app each session
    "appium:fullReset": false, // keeps app data; set true for clean slate
    "appium:skipInstall": false, // always install from appium:app path
    "appium:iosInstallPause": 8000, // wait after install before launch
  };
}

/**
 * IOS_APP_INSTALLED=true: the build on the device came from TestFlight / the App Store and
 * cannot be reinstalled from a file, so the session never installs or uninstalls it — it only
 * launches it by bundle id (IOS_BUNDLE_ID, required here).
 */
function installedAppCaps(): Record<string, unknown> {
  if (!IOS_APP.bundleId) {
    throw new Error("IOS_APP_INSTALLED=true needs IOS_BUNDLE_ID (the installed app's bundle id).");
  }
  return {
    "appium:bundleId": IOS_APP.bundleId,
    "appium:noReset": true,
    "appium:fullReset": false,
    "appium:skipInstall": true,
  };
}

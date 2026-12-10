import type { DetectedDevice } from "@igs/mobile-wdio";

import { ANDROID_APP, androidAppIdentityCaps } from "./app.config";

/**
 * Capabilities for one local Android device. The shared config factory (`config/wdio.conf.ts`)
 * detects the connected devices with `adb` (or reads `DEVICE_UDID` / `ANDROID_VERSION` /
 * `DEVICE_NAME` when none is connected) and calls this once per device.
 */
export function androidCapabilities(device: DetectedDevice): WebdriverIO.Capabilities {
  return {
    platformName: "Android",
    "appium:deviceName": device.name,
    "appium:automationName": "UiAutomator2",
    "appium:udid": device.udid,
    "appium:platformVersion": device.version,
    "appium:app": ANDROID_APP.path,
    ...androidAppIdentityCaps(),
    "appium:autoGrantPermissions": true,
    "appium:newCommandTimeout": 240,
    "appium:noReset": false,
  } as WebdriverIO.Capabilities;
}

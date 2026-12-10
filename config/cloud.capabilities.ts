/**
 * BrowserStack Cloud Capabilities (EXECUTION_ENV=cloud)
 *
 * Credentials come from the environment and are read by the shared config factory, which fails
 * the run early without them: BROWSERSTACK_USERNAME, BROWSERSTACK_ACCESS_KEY.
 *
 * Apps: BS_APP_URL_ANDROID / BS_APP_URL_IOS — the already-uploaded app URLs (bs://…). A device
 * whose app URL is empty fails the run before it starts; use PLATFORM=android or ios to run one
 * platform only.
 */

import { APP_NAME, androidAppIdentityCaps, iosAppIdentityCaps } from "./app.config";

const BS_APP_ANDROID = process.env.BS_APP_URL_ANDROID ?? "";
const BS_APP_IOS = process.env.BS_APP_URL_IOS ?? "";

/**
 * Cloud device list — add/remove entries to run on more/fewer devices. The list is a coverage
 * matrix: with PARALLEL=true every device runs every spec at the same time (never split).
 * Full device/OS list: https://www.browserstack.com/list-of-browsers-and-platforms/app_automate
 */
const BUILD_NAME = `Build_${new Date().toISOString().slice(0, 10)}`;
const BS_PROJECT_NAME = `${APP_NAME} Mobile Tests`;

export const cloudCapabilities: WebdriverIO.Capabilities[] = [
  // ── Android device ──────────────────────────────────────────────────────
  {
    platformName: "Android",
    "appium:deviceName": "Samsung Galaxy S23",
    "appium:platformVersion": "13.0",
    "appium:automationName": "UiAutomator2",
    "appium:app": BS_APP_ANDROID,
    ...androidAppIdentityCaps(),
    "appium:autoGrantPermissions": true,
    "appium:newCommandTimeout": 300,
    "appium:noReset": false,
    "bstack:options": {
      projectName: BS_PROJECT_NAME,
      buildName: BUILD_NAME,
      sessionName: "Android_Cloud_S23",
      debug: true,
      networkLogs: true,
    },
  },
  // ── iOS device ──────────────────────────────────────────────────────────
  {
    platformName: "iOS",
    "appium:deviceName": "iPhone 14",
    "appium:platformVersion": "16",
    "appium:automationName": "XCUITest",
    "appium:app": BS_APP_IOS,
    ...iosAppIdentityCaps(),
    "appium:autoAcceptAlerts": true,
    "appium:newCommandTimeout": 300,
    "appium:noReset": false,
    "bstack:options": {
      projectName: BS_PROJECT_NAME,
      buildName: BUILD_NAME,
      sessionName: "iOS_Cloud_iPhone14",
      debug: true,
      networkLogs: true,
    },
  },
];

// The iOS device check: the built UICommands against the Settings app on a real iPhone or iPad,
// run by test/device/ios-settings.ios.mjs. Needs a running Appium (XCUITest driver) on
// APPIUM_HOST:APPIUM_PORT (default 127.0.0.1:4723) and the device's IOS_UDID. On a real device
// WebDriverAgent must be signed or prebuilt (WDA_DERIVED_DATA_PATH, as on Device Farm).
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.RUN_ANALYSIS_OUT ?? path.join(here, ".out");
const wda = process.env.WDA_DERIVED_DATA_PATH;

export const config = {
  runner: "local",
  rootDir: here,
  hostname: process.env.APPIUM_HOST ?? "127.0.0.1",
  port: Number(process.env.APPIUM_PORT ?? 4723),
  path: "/",
  specs: [path.join(here, "settings.spec.ts")],
  maxInstances: 1,
  capabilities: [
    {
      platformName: "iOS",
      "appium:automationName": "XCUITest",
      "appium:udid": process.env.IOS_UDID,
      "appium:bundleId": "com.apple.Preferences",
      "appium:forceAppLaunch": true,
      "appium:newCommandTimeout": 120,
      ...(wda ? { "appium:derivedDataPath": wda, "appium:usePrebuiltWDA": true } : {}),
    },
  ],
  logLevel: "error",
  waitforTimeout: 10000,
  // The first session on a device starts WebDriverAgent, which is slow.
  connectionRetryTimeout: 300000,
  connectionRetryCount: 1,
  framework: "mocha",
  mochaOpts: { ui: "bdd", timeout: 180000 },
  reporters: [["allure", { outputDir: path.join(out, "allure-results") }]],
};

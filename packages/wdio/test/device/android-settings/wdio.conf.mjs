// A tiny app in the 4-layer shape against Android Settings on an emulator or device, run by
// test/device/android-settings.device.mjs (npm run test:device): real Appium + UiAutomator2,
// mocha, @wdio/allure-reporter. Its failures are planted. Needs a running Appium on
// APPIUM_HOST:APPIUM_PORT (default 127.0.0.1:4723) started with --relaxed-security (the PIN
// screen opens by intent through `mobile: shell`), and a device ANDROID_UDID (default
// emulator-5554). Reporter options and afterTest are the ones createWdioConfig gives the apps.
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import allureReporter from "@wdio/allure-reporter";

const here = path.dirname(fileURLToPath(import.meta.url));
// Everything the run writes goes under RUN_ANALYSIS_OUT (a temp folder), never into the package.
const out = process.env.RUN_ANALYSIS_OUT ?? path.join(here, ".out");

export const config = {
  runner: "local",
  rootDir: here,
  hostname: process.env.APPIUM_HOST ?? "127.0.0.1",
  port: Number(process.env.APPIUM_PORT ?? 4723),
  path: "/",
  specs: [path.join(here, "apps/S/test/specs/**/*.spec.ts")],
  maxInstances: 1,
  capabilities: [
    {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:udid": process.env.ANDROID_UDID ?? "emulator-5554",
      "appium:appPackage": "com.android.settings",
      "appium:appActivity": ".Settings",
      "appium:noReset": true,
      "appium:newCommandTimeout": 120,
    },
  ],
  logLevel: "error",
  waitforTimeout: 3000,
  connectionRetryCount: 1,
  framework: "mocha",
  mochaOpts: { ui: "bdd", timeout: 90000 },
  reporters: [
    [
      "allure",
      { outputDir: path.join(out, "allure-results"), disableWebdriverStepsReporting: true },
    ],
  ],
  async afterTest(test, _context, result) {
    allureReporter.addAttachment(
      "Console Log",
      `[device fixture] ${test.title} finished`,
      "text/plain",
    );
    if (result.error) {
      const png = Buffer.from(await browser.takeScreenshot(), "base64");
      allureReporter.addAttachment(`Failure Screenshot - ${test.title}`, png, "image/png");
    }
  },
};

import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

import allureReporter from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";

import { configureWaitTimeouts } from "@igs/mobile-core/timeouts";
import { RetrySafeSoftAssertionService, userGrep } from "@igs/mobile-wdio";

import {
  ANDROID_APP,
  APP_NAME,
  IOS_APP,
  androidAppIdentityCaps,
  iosAppIdentityCaps,
} from "./app.config";
import { RUN_TIMEOUTS } from "./runTimeouts";

// Resolve paths relative to this config file so they work regardless of CWD on Device Farm
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

// The shared wait tiers, as createWdioConfig sets them for a local run (config/runTimeouts.ts).
configureWaitTimeouts(RUN_TIMEOUTS.waitTimeouts);

/**
 * The run's platform and test selection, written into the bundle by scripts/run-devicefarm.ts
 * (PLATFORM, TC_SPEC, TC_GREP; non-secret options only). No file or no PLATFORM: Android, every
 * spec of the app.
 */
const runOptionsFile = path.join(ROOT, "devicefarm-run.json");
const runOptions: { PLATFORM?: "android" | "ios"; TC_SPEC?: string; TC_GREP?: string } =
  fs.existsSync(runOptionsFile) ? JSON.parse(fs.readFileSync(runOptionsFile, "utf8")) : {};

/**
 * Allure results (IGS review AR165-032): in $DEVICEFARM_LOG_DIR, which Device Farm keeps as the
 * job's Customer Artifacts (testspec.yaml `artifacts`); scripts/devicefarm-artifacts.ts fetches
 * them after a run the workflow waited for. Off the device host: <repo>/allure-results.
 */
const allureResults = path.join(process.env.DEVICEFARM_LOG_DIR || ROOT, "allure-results");

/** Android: UiAutomator2 on the device Device Farm assigned (Appium finds it through adb). */
function androidCapabilities(): WebdriverIO.Capabilities {
  return {
    platformName: "Android",
    "appium:automationName": "UiAutomator2",
    "appium:app": process.env.DEVICEFARM_APP_PATH || ANDROID_APP.file,
    ...androidAppIdentityCaps(),
    "appium:noReset": false,
    "appium:fullReset": false,
  } as WebdriverIO.Capabilities;
}

/**
 * iOS: XCUITest on the device Device Farm assigned. The device identity comes from the
 * DEVICEFARM_DEVICE_* variables the host sets; the WebDriverAgent is Device Farm's prebuilt one
 * (DEVICEFARM_WDA_DERIVED_DATA_PATH, chosen in testspec.ios.yaml), never built on the host.
 * Device Farm re-signs the .ipa for its devices, so the build only needs to be a device build.
 */
function iosCapabilities(): WebdriverIO.Capabilities {
  const wdaDerivedData = process.env.DEVICEFARM_WDA_DERIVED_DATA_PATH;
  return {
    platformName: "iOS",
    "appium:automationName": "XCUITest",
    "appium:app": process.env.DEVICEFARM_APP_PATH || IOS_APP.file,
    ...iosAppIdentityCaps(),
    ...(process.env.DEVICEFARM_DEVICE_UDID && {
      "appium:udid": process.env.DEVICEFARM_DEVICE_UDID,
    }),
    ...(process.env.DEVICEFARM_DEVICE_NAME && {
      "appium:deviceName": process.env.DEVICEFARM_DEVICE_NAME,
    }),
    ...(process.env.DEVICEFARM_DEVICE_OS_VERSION && {
      "appium:platformVersion": process.env.DEVICEFARM_DEVICE_OS_VERSION,
    }),
    ...(wdaDerivedData && {
      "appium:derivedDataPath": wdaDerivedData,
      "appium:usePrebuiltWDA": true,
    }),
    "appium:noReset": false,
    "appium:fullReset": false,
    "appium:autoAcceptAlerts": true,
    "appium:newCommandTimeout": 240,
    "appium:wdaLaunchTimeout": 120000,
    "appium:wdaConnectionTimeout": 120000,
    "appium:waitForIdleTimeout": 2, // seconds; as config/ios.capabilities.ts (the app is often not idle)
  } as WebdriverIO.Capabilities;
}

export const config: WebdriverIO.Config = {
  runner: "local",
  tsConfigPath: path.join(ROOT, "tsconfig.json"),

  // AWS Device Farm already runs Appium on 127.0.0.1:4723
  port: 4723,
  hostname: "127.0.0.1",
  path: "/",

  framework: "mocha",
  mochaOpts: {
    ui: "bdd",
    timeout: RUN_TIMEOUTS.test,
    retries: RUN_TIMEOUTS.retries,
    // TC_GREP: brackets are literal, as in a local run ("[TC001]|[TC002]").
    ...(runOptions.TC_GREP && { grep: userGrep(runOptions.TC_GREP) }),
  },

  waitforTimeout: RUN_TIMEOUTS.waitfor,
  connectionRetryTimeout: RUN_TIMEOUTS.connectionRetry,
  connectionRetryCount: 3,

  specs: [
    runOptions.TC_SPEC
      ? path.join(ROOT, runOptions.TC_SPEC)
      : path.join(ROOT, `apps/${APP_NAME}/test/specs/**/*.spec.ts`),
  ],

  capabilities: [runOptions.PLATFORM === "ios" ? iosCapabilities() : androidCapabilities()],

  // Do NOT start Appium — Device Farm provides it. The soft assertion service fails a test at its
  // end when a softAssert* recorded a failure; the retry-safe one, as createWdioConfig registers,
  // starts each retry attempt with none. (Cast: its typings don't match WDIO's ServiceEntry,
  // though WDIO runs it as documented.)
  services: [[RetrySafeSoftAssertionService, {}]] as WebdriverIO.Config["services"],
  reporters: [
    "spec",
    [
      "allure",
      {
        outputDir: allureResults,
        // As the shared factory (createWdioConfig): WebdriverIO's own command steps attach each
        // request body, so a typed password would be in the report; UICommands' steps name every
        // action, so the command steps add nothing the report needs.
        disableWebdriverStepsReporting: true,
        reportedEnvironmentVars: {
          Execution: "AWS Device Farm",
          Platform: runOptions.PLATFORM === "ios" ? "iOS" : "Android",
          ...(process.env.DEVICEFARM_DEVICE_NAME && { Device: process.env.DEVICEFARM_DEVICE_NAME }),
          ...(process.env.DEVICEFARM_DEVICE_OS_VERSION && {
            "OS Version": process.env.DEVICEFARM_DEVICE_OS_VERSION,
          }),
        },
      },
    ],
  ] as WebdriverIO.Config["reporters"],

  // A failed test's screen, attached to its Allure result (the run analysis reports a failure
  // without one as NO_SCREENSHOT). Best effort: a lost session must not hide the test's own error.
  async afterTest(test, _context, result) {
    if (result.passed) return;
    try {
      const png = await browser.takeScreenshot();
      allureReporter.addAttachment(
        `Failure screenshot: ${test.title}`,
        Buffer.from(png, "base64"),
        "image/png",
      );
    } catch {
      // No session or no screen: the failure is reported without a screenshot.
    }
  },
};

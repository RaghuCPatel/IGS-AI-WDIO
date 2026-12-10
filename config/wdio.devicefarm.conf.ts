import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

import { SoftAssertionService } from "expect-webdriverio";

import { userGrep } from "@igs/mobile-wdio";

import { ANDROID_APP, APP_NAME, androidAppIdentityCaps } from "./app.config";

// Resolve paths relative to this config file so they work regardless of CWD on Device Farm
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

/**
 * The run's test selection, written into the bundle by scripts/run-devicefarm.ts from TC_SPEC /
 * TC_GREP (non-secret options only). No file: every spec of the app.
 */
const runOptionsFile = path.join(ROOT, "devicefarm-run.json");
const runOptions: { TC_SPEC?: string; TC_GREP?: string } = fs.existsSync(runOptionsFile)
  ? JSON.parse(fs.readFileSync(runOptionsFile, "utf8"))
  : {};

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
    timeout: 300000,
    // TC_GREP: brackets are literal, as in a local run ("[TC001]|[TC002]").
    ...(runOptions.TC_GREP && { grep: userGrep(runOptions.TC_GREP) }),
  },

  waitforTimeout: 30000,
  connectionRetryTimeout: 120000,
  connectionRetryCount: 3,

  specs: [
    runOptions.TC_SPEC
      ? path.join(ROOT, runOptions.TC_SPEC)
      : path.join(ROOT, `apps/${APP_NAME}/test/specs/**/*.spec.ts`),
  ],

  capabilities: [
    {
      platformName: "Android",
      "appium:automationName": "UiAutomator2",
      "appium:app": process.env.DEVICEFARM_APP_PATH || ANDROID_APP.file,
      ...androidAppIdentityCaps(),
      "appium:noReset": false,
      "appium:fullReset": false,
    },
  ],

  // Do NOT start Appium — Device Farm provides it. SoftAssertionService fails a test at its end
  // when a softAssert* recorded a failure. (Cast: its typings don't match WDIO's ServiceEntry,
  // though WDIO runs it as documented.)
  services: [[SoftAssertionService, {}]] as WebdriverIO.Config["services"],
  reporters: ["spec"],
};

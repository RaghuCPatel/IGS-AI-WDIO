/**
 * WebdriverIO config — this repo's settings for the shared factory `createWdioConfig`
 * (@igs/mobile-wdio). The factory detects connected devices, chooses the platform,
 * switches between local Appium and BrowserStack, splits work across local devices, and fills
 * the Allure report (environment, device labels, per-test console log, failure screenshot).
 *
 * Run switches (env vars; see README → "Running tests"):
 *   EXECUTION_ENV  local (default) | cloud (BrowserStack)
 *   PLATFORM       android | ios | both — local default: what's connected; cloud default: both
 *   PARALLEL       true → one session per device at once (local devices share the work)
 *   TC_SPEC        one spec file (repo-relative)
 *   TC_GREP        filter by title, e.g. "[TC001]|[TC002]" (brackets are literal)
 *   ZEPHYR_ENABLED true → post results to Zephyr Scale
 *
 * AWS Device Farm uses its own config: `wdio.devicefarm.conf.ts`.
 */
import "dotenv/config";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { createWdioConfig } from "@igs/mobile-wdio";

import { androidCapabilities } from "./android.capabilities";
import { cloudCapabilities } from "./cloud.capabilities";
import { iosCapabilities } from "./ios.capabilities";
import { RUN_TIMEOUTS } from "./runTimeouts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = createWdioConfig({
  rootDir: ROOT,
  specs: "apps/**/test/specs/**/*.spec.ts",
  // Each it() title starts with its test case ID, e.g. "[PROJ-12-TC01]: Login with valid credentials" (or the older "[TC001] …").
  testId: /\[(?:[A-Z][A-Z0-9]*-\d+-)?TC\d+\]/,
  capabilities: { android: androidCapabilities, ios: iosCapabilities, cloud: cloudCapabilities },
  timeouts: { test: RUN_TIMEOUTS.test, waitfor: RUN_TIMEOUTS.waitfor },
  waitTimeouts: RUN_TIMEOUTS.waitTimeouts,
  retries: RUN_TIMEOUTS.retries,
  local: { appiumPort: 4723, freeStaleAppiumPort: true },
});

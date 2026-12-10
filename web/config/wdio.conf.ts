/**
 * WebdriverIO config — this web project's settings for the shared factory `createWebWdioConfig`
 * (@igs/mobile-wdio 0.11.0). The factory starts a local desktop browser (WebdriverIO finds or
 * downloads it and its driver: no Appium), and fills the Allure report (environment, browser
 * labels, per-test console log, failure screenshot) the same way the mobile config does.
 *
 * Run from this folder (web/). Run switches (env vars; see README → "Running tests"):
 *   TEST_ENV       the catalog environment (default qa); its base URL comes from .env
 *   BROWSER        chrome (default) | edge | firefox, or a list: chrome,firefox
 *   HEADLESS       true | false — unset: headless only when CI is set
 *   WORKERS        spec files at once per browser (default 1)
 *   TC_SPEC        one spec file (web/-relative)
 *   TC_GREP        filter by title, e.g. "[PROJ-12-TC01]" (brackets are literal)
 *   ZEPHYR_ENABLED true → post results to Zephyr Scale
 */
import "dotenv/config";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { createWebWdioConfig } from "@igs/mobile-wdio";

import { BASE_URL } from "../utilities/config/testEnvironment";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = createWebWdioConfig({
  rootDir: ROOT,
  specs: "apps/**/test/specs/**/*.spec.ts",
  baseUrl: BASE_URL,
  timeouts: { test: 120000, waitfor: 10000, pageLoad: 30000 },
  window: { width: 1440, height: 900 },
});

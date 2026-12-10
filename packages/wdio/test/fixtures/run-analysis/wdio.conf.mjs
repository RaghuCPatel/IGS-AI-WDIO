// A tiny app in the 4-layer shape (Page Object → Business Function → test), run by
// run-analysis.test.mjs under real WebdriverIO + mocha + @wdio/allure-reporter in headless
// Chrome. Its failures are planted: never run it as a package test. The reporter options and the
// afterTest hook are the ones createWdioConfig gives the app repos (WebdriverIO's own command
// steps off, a failure screenshot, a "Console Log" attachment).
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import allureReporter from "@wdio/allure-reporter";

const here = path.dirname(fileURLToPath(import.meta.url));
// Everything the run writes goes under RUN_ANALYSIS_OUT (a temp folder), never into the package.
const out = process.env.RUN_ANALYSIS_OUT ?? path.join(here, ".out");

export const config = {
  runner: "local",
  // Chrome runs headless, so no display is needed. Without this, WebdriverIO on Linux with no
  // DISPLAY (a CI runner) starts the worker through `xvfb-run`, which breaks the worker's IPC
  // channel: its first process.send fails with "write EINVAL" and the run writes no results.
  autoXvfb: false,
  rootDir: here,
  specs: [path.join(here, "apps/X/test/specs/**/*.spec.ts")],
  maxInstances: 1,
  capabilities: [
    {
      browserName: "chrome",
      "goog:chromeOptions": {
        args: ["--headless=new", "--disable-gpu", "--no-sandbox", "--window-size=1024,768"],
      },
    },
  ],
  logLevel: "error",
  waitforTimeout: 2000,
  framework: "mocha",
  mochaOpts: { ui: "bdd", timeout: 30000 },
  reporters: [
    [
      "allure",
      { outputDir: path.join(out, "allure-results"), disableWebdriverStepsReporting: true },
    ],
  ],
  async afterTest(test, _context, result) {
    allureReporter.addAttachment("Console Log", `[fixture] ${test.title} finished`, "text/plain");
    if (result.error) {
      const png = Buffer.from(await browser.takeScreenshot(), "base64");
      allureReporter.addAttachment(`Failure Screenshot - ${test.title}`, png, "image/png");
    }
  },
};

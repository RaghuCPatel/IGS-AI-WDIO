// createWdioConfig's options and hooks, with fake shell commands and a temporary spec tree (no
// device, no Appium, no BrowserStack): cloud runs, the Allure environment, onPrepare, console
// capture, log context, wait tiers, retries and the soft assertion service. Split from
// config.test.mjs for its size (IGS review AR-165, AR165-029). Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { waitTimeout, waitTimeouts } from "@igs/mobile-core/timeouts";

import {
  createConsoleCapture,
  createWdioConfig,
  RetrySafeSoftAssertionService,
  ZephyrReporter,
} from "../dist/index.js";

import { makeRepo, fakeShell, options, launch } from "./configFixtures.mjs";

test("cloud: BrowserStack hub and service; both platforms by default; PLATFORM filters", () => {
  const root = makeRepo({ a: ["[TC001] a"] });
  const creds = {
    EXECUTION_ENV: "cloud",
    BROWSERSTACK_USERNAME: "u",
    BROWSERSTACK_ACCESS_KEY: "k",
  };
  const shell = fakeShell();
  const { config } = launch(root, creds, shell);
  assert.equal(config.hostname, "hub.browserstack.com");
  assert.equal(config.port, 443);
  assert.equal(config.user, "u");
  assert.deepEqual(config.services[0], ["browserstack", { browserstackLocal: false }]);
  assert.equal(config.capabilities.length, 2);
  assert.deepEqual(shell.calls, [], "a cloud run never calls adb / idevice_id");
  const env = config.reporters[1][1].reportedEnvironmentVars;
  assert.equal(env.Execution, "BrowserStack");
  assert.match(env.Device_2, /^iPhone {2}\| {2}UDID: BrowserStack/);
  const ios = launch(root, { ...creds, PLATFORM: "ios" }, fakeShell()).config;
  assert.deepEqual(
    ios.capabilities.map((c) => c["appium:deviceName"]),
    ["iPhone"],
  );
});

test("cloud fails early: no credentials, or a device with no app", () => {
  const root = makeRepo({ a: [] });
  assert.throws(
    () => launch(root, { EXECUTION_ENV: "cloud" }, fakeShell()),
    /BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY/,
  );
  const noApp = {
    capabilities: {
      ...options(root).capabilities,
      cloud: [{ platformName: "iOS", "appium:deviceName": "iPhone", "appium:app": "" }],
    },
  };
  assert.throws(
    () =>
      launch(
        root,
        { EXECUTION_ENV: "cloud", BROWSERSTACK_USERNAME: "u", BROWSERSTACK_ACCESS_KEY: "k" },
        fakeShell(),
        noApp,
      ),
    /"iPhone" has no appium:app/,
  );
  assert.throws(
    () => launch(root, { EXECUTION_ENV: "Cloud" }, fakeShell()),
    /EXECUTION_ENV must be/,
  );
  // Unset, blank or spaces: a local run (Appium on the local port), never an error.
  for (const env of [{}, { EXECUTION_ENV: "" }, { EXECUTION_ENV: "  " }]) {
    const { config } = launch(root, { PLATFORM: "android", ...env }, fakeShell({ android: ["A"] }));
    assert.equal(config.hostname, "localhost", JSON.stringify(env));
  }
});

test("Allure environment lists every local device; Zephyr reporter only when enabled", () => {
  const root = makeRepo({ a: [] });
  const { config } = launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }));
  const [name, allure] = config.reporters[1];
  assert.equal(name, "allure");
  assert.equal(allure.outputDir, path.join(root, "allure-results"));
  // WebdriverIO's own command steps attach request bodies: a typed password would be in them.
  assert.equal(allure.disableWebdriverStepsReporting, true);
  assert.deepEqual(allure.reportedEnvironmentVars, {
    Execution: "Local Appium",
    Platform: "android",
    Device_1: "Model-A  |  UDID: A  |  14",
  });
  assert.equal(config.reporters.length, 2);
  const zephyr = launch(
    root,
    { PLATFORM: "android", ZEPHYR_ENABLED: "true" },
    fakeShell({ android: ["A"] }),
  );
  assert.equal(zephyr.config.reporters[2][0], ZephyrReporter);
});

test("onPrepare: cleans allure-results; stops only an Appium process on the port; never on Windows", () => {
  const root = makeRepo({ a: [] });
  fs.mkdirSync(path.join(root, "allure-results"));
  const shell = fakeShell({
    android: ["A"],
    extra: {
      "lsof -ti tcp:4723 -sTCP:LISTEN": "123\n456\n",
      "ps -p 123 -o args=": "node /usr/bin/appium --port 4723",
      "ps -p 456 -o args=": "postgres: writer",
      "kill -9 123": "",
    },
  });
  const local = { local: { appiumPort: 4723, freeStaleAppiumPort: true } };
  const { config } = launch(root, { PLATFORM: "android" }, shell, local);
  config.onPrepare();
  assert.ok(!fs.existsSync(path.join(root, "allure-results")));
  assert.ok(shell.calls.includes("kill -9 123"));
  assert.ok(!shell.calls.includes("kill -9 456"));

  const win = fakeShell({ android: ["A"] });
  const ctx = { env: { PLATFORM: "android" }, argv: [], run: win.run, platform: "win32" };
  // On Windows the clean-up is skipped quietly: no warning on every run (U11).
  const warned = [];
  const originalWarn = console.warn;
  console.warn = (...a) => warned.push(a.join(" "));
  try {
    createWdioConfig(options(root, local), ctx).onPrepare();
  } finally {
    console.warn = originalWarn;
  }
  assert.ok(!win.calls.some((c) => c.startsWith("lsof")));
  assert.ok(!warned.some((w) => w.includes("not supported")), warned.join(" | "));
});

test("console capture: output still printed; per-test slice; stop restores the console", () => {
  const printed = [];
  const fakeConsole = {
    log: (...a) => printed.push(a.join(" ")),
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  };
  const originalLog = fakeConsole.log;
  const capture = createConsoleCapture(fakeConsole, () => new Date("2026-10-06T00:00:00Z"));
  capture.start();
  fakeConsole.log("before");
  capture.mark();
  fakeConsole.log("in test", { a: 1 });
  fakeConsole.warn(new Error("boom"));
  const lines = capture.sinceMark();
  assert.equal(lines[0], '[2026-10-06T00:00:00.000Z] [LOG] in test {"a":1}');
  assert.match(lines[1], /\[WARN\] Error: boom/);
  assert.equal(lines.length, 2);
  assert.deepEqual(printed, ["before", "in test [object Object]"]);
  capture.stop();
  assert.equal(fakeConsole.log, originalLog);
});

test("a worker's log lines carry the worker and the running test's ID (CW-013)", async () => {
  const root = makeRepo({ a: ["[TC001] a", "[TC002] b"] });
  const { worker } = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true" },
    fakeShell({ android: ["A", "B"] }),
  );
  const w = worker(1);
  const { log, setLogContextProvider } = await import("@igs/mobile-core/log");
  const lines = [];
  const saved = console.log;
  // Ours first: the config's console capture (started in `before`) wraps whatever is there.
  console.log = (...a) => lines.push(a.join(" "));
  try {
    w.before();
    await w.beforeTest({ title: "[TC002] b" });
    log.info("inside the test");
    await w.afterTest({ title: "[TC002] b" }, {}, {});
    log.info("between tests");
  } finally {
    console.log = saved;
    setLogContextProvider(undefined);
  }
  assert.ok(
    lines.some((l) => /\] \[INFO\] \[w1-0 TC002\] inside the test$/.test(l)),
    lines.join("\n"),
  );
  assert.ok(
    lines.some((l) => /\] \[INFO\] \[w1-0\] between tests$/.test(l)),
    lines.join("\n"),
  );
});

test("waitTimeouts: sets the named wait tiers in this process; unset keeps the defaults; a bad tier fails", () => {
  const root = makeRepo({ a: ["[TC001] x"] });
  launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }), {
    waitTimeouts: { long: 45000 },
  });
  assert.equal(waitTimeout("long"), 45000);
  assert.equal(waitTimeout("standard"), 10000);
  launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }));
  assert.deepEqual(waitTimeouts(), {
    short: 5000,
    standard: 10000,
    extended: 15000,
    slow: 20000,
    long: 30000,
  });
  assert.throws(
    () =>
      launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }), {
        waitTimeouts: { huge: 1 },
      }),
    /Unknown wait tier "huge"/,
  );
});

test("retries: unset or 0 = none (as before); 1–3 go to mochaOpts in every worker; others fail", () => {
  const root = makeRepo({ a: ["[TC001] x"] });
  const none = launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }));
  assert.equal(none.config.mochaOpts.retries, undefined);
  const zero = launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }), { retries: 0 });
  assert.equal(zero.config.mochaOpts.retries, undefined);
  const one = launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }), { retries: 1 });
  assert.equal(one.config.mochaOpts.retries, 1);
  assert.equal(one.worker(0).mochaOpts.retries, 1);
  for (const bad of [-1, 4, 1.5]) {
    assert.throws(
      () => launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }), { retries: bad }),
      /retries must be a whole number from 0 to 3/,
    );
  }
});

test("the soft assertion service is the retry-safe one", () => {
  const root = makeRepo({ a: ["[TC001] x"] });
  const { config } = launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A"] }));
  assert.ok(config.services.some(([s]) => s === RetrySafeSoftAssertionService));
});

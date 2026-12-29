// createWdioConfig and its helpers, with fake shell commands and a temporary spec tree: no device,
// no Appium, no BrowserStack. Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import {
  createWdioConfig,
  dealRoundRobin,
  detectAndroidDevices,
  extractTestIds,
  findSpecFiles,
  PLAN_ENV,
  resolvePlatform,
  splitEvenly,
  userGrep,
} from "../dist/index.js";

import { makeRepo, fakeShell, options, launch } from "./configFixtures.mjs";

// ─── pure helpers ────────────────────────────────────────────────────────────

test("splitEvenly: sizes differ by at most one, exactly n groups, never 'all' for a short group", () => {
  assert.deepEqual(splitEvenly([1, 2, 3, 4, 5], 4), [[1, 2], [3], [4], [5]]);
  assert.deepEqual(splitEvenly(["a", "b"], 4), [["a"], ["b"], [], []]);
  assert.deepEqual(splitEvenly([1, 2, 3], 1), [[1, 2, 3]]);
});

test("dealRoundRobin: every spec lands on exactly one device", () => {
  assert.deepEqual(dealRoundRobin(["s0", "s1", "s2"], 2), [["s0", "s2"], ["s1"]]);
  assert.deepEqual(dealRoundRobin(["s0"], 3), [["s0"], [], []]);
});

test("extractTestIds: it / it.only, any quote, declaration order, no duplicates, custom format", () => {
  const src = [
    `it("[TC002] second", async () => {});`,
    `it.only('[TC001] first', async () => {});`,
    "it(`[TC003] third`, async () => {});",
    `it("[TC002] again", async () => {});`,
    `it("no id here", async () => {});`,
    `split("[TC009]") // not an it() title`,
  ].join("\n");
  assert.deepEqual(extractTestIds(src, /\[TC\d+\]/), ["[TC002]", "[TC001]", "[TC003]"]);
  assert.deepEqual(extractTestIds(`it("T2113: Create", () => {});`, /T\d+:/g), ["T2113:"]);
});

test("findSpecFiles: only the glob's files, absolute and sorted; node_modules never walked", () => {
  const root = makeRepo({ b: [], a: [] });
  const found = findSpecFiles(root, "apps/**/test/specs/**/*.spec.ts");
  assert.deepEqual(
    found.map((f) => path.relative(root, f).split(path.sep).join("/")),
    ["apps/App/test/specs/a.spec.ts", "apps/App/test/specs/b.spec.ts"],
  );
  assert.deepEqual(findSpecFiles(root, "apps/missing/**/*.spec.ts"), []);
});

test("userGrep: brackets literal, alternation kept", () => {
  assert.equal(userGrep("[TC001]|[TC002]"), "\\[TC001\\]|\\[TC002\\]");
  assert.ok(new RegExp(userGrep("[TC001]")).test("[TC001] Login"));
});

// ─── devices ─────────────────────────────────────────────────────────────────

test("detectAndroidDevices: authorised devices only (CRLF too); env fallback when none", () => {
  const shell = fakeShell({
    extra: {
      "adb devices":
        "List of devices attached\r\nAAA\tdevice\r\nBBB\tunauthorized\r\nCCC\toffline\r\n",
    },
  });
  const found = detectAndroidDevices(shell.run, {});
  assert.deepEqual(
    found.map((d) => [d.udid, d.model, d.version, d.name, d.fromEnv]),
    [["AAA", "Model-AAA", "14", "Device_1", false]],
  );
  const none = detectAndroidDevices(fakeShell().run, { DEVICE_UDID: "X1", DEVICE_NAME: "Pixel" });
  assert.deepEqual(
    none.map((d) => [d.udid, d.model, d.fromEnv]),
    [["X1", "Pixel", true]],
  );
});

test("resolvePlatform: PLATFORM wins; else what's connected; a bad PLATFORM fails", () => {
  assert.equal(resolvePlatform(fakeShell().run, { PLATFORM: "ios" }), "ios");
  assert.equal(resolvePlatform(fakeShell({ android: ["A"], ios: ["I"] }).run, {}), "both");
  assert.equal(resolvePlatform(fakeShell({ ios: ["I"] }).run, {}), "ios");
  assert.equal(resolvePlatform(fakeShell().run, {}), "android");
  assert.throws(
    () => resolvePlatform(fakeShell().run, { PLATFORM: "Android" }),
    /PLATFORM must be/,
  );
});

// ─── createWdioConfig ────────────────────────────────────────────────────────

test("required options are named; rootDir must be absolute", () => {
  assert.throws(
    () => createWdioConfig({ rootDir: "/r" }, { env: {}, run: fakeShell().run }),
    /specs, testId, capabilities\.android, .*local\.freeStaleAppiumPort required/,
  );
  assert.throws(
    () => createWdioConfig(options("relative/dir"), { env: {}, run: fakeShell().run }),
    /rootDir must be absolute/,
  );
});

test("local, not parallel: every device runs every spec; Appium service on the port", () => {
  const root = makeRepo({ a: ["[TC001] x"], b: ["[TC002] y"] });
  const { config, env } = launch(root, { PLATFORM: "android" }, fakeShell({ android: ["A", "B"] }));
  assert.equal(config.capabilities.length, 2);
  assert.equal(config.maxInstances, 1);
  assert.equal(config.capabilities[0].platformName, "Android");
  assert.equal(config.capabilities[0]["appium:udid"], "A");
  assert.ok(config.capabilities.every((c) => c["wdio:specs"] === undefined));
  // One session at a time on a physical device.
  assert.ok(config.capabilities.every((c) => c["wdio:maxInstances"] === 1));
  assert.equal(config.specs.length, 2);
  assert.ok(config.specs.every((s) => path.isAbsolute(s)));
  assert.deepEqual(config.services[0], ["appium", { args: { port: 4723 }, command: "appium" }]);
  assert.equal(config.hostname, "localhost");
  assert.equal(config.mochaOpts.timeout, 360000);
  assert.equal(config.waitforTimeout, 10000);
  assert.equal(env.PLATFORM, "android");
  assert.ok(env[PLAN_ENV]);
});

test("parallel, one spec, 5 tests on 4 devices: 2/1/1/1 — no device re-runs everything", () => {
  const root = makeRepo({ a: ["[TC001] a", "[TC002] b", "[TC003] c", "[TC004] d", "[TC005] e"] });
  const { config, worker } = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true" },
    fakeShell({ android: ["A", "B", "C", "D"] }),
  );
  assert.equal(config.maxInstances, 4);
  assert.equal(config.mochaOpts.grep, undefined);
  const greps = [0, 1, 2, 3].map((i) => worker(i).mochaOpts.grep);
  assert.deepEqual(greps, [
    "(\\[TC001\\]|\\[TC002\\])",
    "(\\[TC003\\])",
    "(\\[TC004\\])",
    "(\\[TC005\\])",
  ]);
  // Each test matches exactly one worker's grep.
  for (const title of ["[TC001] a", "[TC002] b", "[TC003] c", "[TC004] d", "[TC005] e"]) {
    assert.equal(greps.filter((g) => new RegExp(g).test(title)).length, 1, title);
  }
});

test("parallel, one spec, 2 tests on 4 devices: only 2 devices are used", () => {
  const root = makeRepo({ a: ["[TC001] a", "[TC002] b"] });
  const { config, worker } = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true" },
    fakeShell({ android: ["A", "B", "C", "D"] }),
  );
  assert.deepEqual(
    config.capabilities.map((c) => c["appium:udid"]),
    ["A", "B"],
  );
  assert.equal(worker(1).mochaOpts.grep, "(\\[TC002\\])");
});

test("parallel, both platforms, one spec: each platform's devices share the tests", () => {
  const root = makeRepo({ a: ["[TC001] a", "[TC002] b", "[TC003] c"] });
  const { config, worker } = launch(
    root,
    { PARALLEL: "true" },
    fakeShell({ android: ["A", "B"], ios: ["I"] }),
  );
  assert.deepEqual(
    config.capabilities.map((c) => c.platformName),
    ["Android", "Android", "iOS"],
  );
  assert.deepEqual(
    [0, 1, 2].map((i) => worker(i).mochaOpts.grep),
    ["(\\[TC001\\]|\\[TC002\\])", "(\\[TC003\\])", "(\\[TC001\\]|\\[TC002\\]|\\[TC003\\])"],
  );
});

test("parallel, 3 specs on 2 devices: every spec runs (round-robin), none is dropped", () => {
  const root = makeRepo({ a: ["[TC001] a"], b: ["[TC002] b"], c: ["[TC003] c"] });
  const { config } = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true" },
    fakeShell({ android: ["A", "B"] }),
  );
  assert.deepEqual(
    config.capabilities.map((c) => c["wdio:specs"].map((s) => path.basename(s))),
    [["a.spec.ts", "c.spec.ts"], ["b.spec.ts"]],
  );
});

test("TC_GREP narrows the split and stays the grep when nothing is split", () => {
  const root = makeRepo({ a: ["[TC001] a", "[TC002] b", "[TC003] c"] });
  const split = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true", TC_GREP: "[TC001]|[TC003]" },
    fakeShell({ android: ["A", "B"] }),
  );
  assert.deepEqual(
    [0, 1].map((i) => split.worker(i).mochaOpts.grep),
    ["(\\[TC001\\])", "(\\[TC003\\])"],
  );
  const single = launch(
    root,
    { PLATFORM: "android", TC_GREP: "[TC002]" },
    fakeShell({ android: ["A"] }),
  );
  assert.equal(single.config.mochaOpts.grep, "\\[TC002\\]");
});

test("TC_GREP in a split is matched against the whole title, not just the ID", () => {
  const root = makeRepo({ a: ["[TC001] login ok", "[TC002] logout", "[TC003] login bad"] });
  const { worker } = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true", TC_GREP: "login" },
    fakeShell({ android: ["A", "B"] }),
  );
  assert.deepEqual(
    [0, 1].map((i) => worker(i).mochaOpts.grep),
    ["(\\[TC001\\])", "(\\[TC003\\])"],
  );
});

test("a test without an ID still runs, on exactly one device, by its full title", () => {
  const root = makeRepo({ a: ["[TC001] a", "sanity (check)", "[TC002] b"] });
  const { worker } = launch(
    root,
    { PLATFORM: "android", PARALLEL: "true" },
    fakeShell({ android: ["A", "B"] }),
  );
  const greps = [0, 1].map((i) => worker(i).mochaOpts.grep);
  for (const title of ["[TC001] a", "sanity (check)", "[TC002] b"]) {
    assert.equal(greps.filter((g) => new RegExp(g).test(title)).length, 1, title);
  }
});

test("a CLI --mochaOpts.grep turns the split off (WDIO would replace each device's grep)", () => {
  const root = makeRepo({ a: ["[TC001] a", "[TC002] b"] });
  for (const argv of [["--mochaOpts.grep", "[TC001]"], ["--mochaOpts.grep=[TC001]"]]) {
    const { config, worker } = launch(
      root,
      { PLATFORM: "android", PARALLEL: "true" },
      fakeShell({ android: ["A", "B"] }),
      {},
      argv,
    );
    assert.equal(config.capabilities.length, 2);
    assert.equal(worker(1).mochaOpts.grep, undefined);
    assert.equal(config.mochaOpts.grep, undefined, "the CLI value is WDIO's to apply");
  }
});

test("a CLI --spec is resolved against the working directory, as WDIO does", () => {
  const root = makeRepo({ a: ["[TC001] a"], b: ["[TC002] b"] });
  const { config } = launch(
    root,
    { PLATFORM: "android" },
    fakeShell({ android: ["A"] }),
    {},
    ["--spec", "App/test/specs/b.spec.ts"],
    path.join(root, "apps"),
  );
  assert.deepEqual(config.specs, [path.join(root, "apps", "App", "test", "specs", "b.spec.ts")]);
});

test("cloud with PARALLEL: a device matrix — every device runs every spec, nothing split", () => {
  const creds = {
    EXECUTION_ENV: "cloud",
    BROWSERSTACK_USERNAME: "u",
    BROWSERSTACK_ACCESS_KEY: "k",
    PARALLEL: "true",
    PLATFORM: "android",
  };
  const twoAndroid = {
    capabilities: {
      ...options("/x").capabilities,
      cloud: [
        { platformName: "Android", "appium:deviceName": "S23", "appium:app": "bs://a" },
        { platformName: "Android", "appium:deviceName": "Pixel", "appium:app": "bs://a" },
      ],
    },
  };
  const one = makeRepo({ a: ["[TC001] a", "[TC002] b"] });
  const single = launch(one, creds, fakeShell(), twoAndroid);
  assert.equal(single.config.capabilities.length, 2);
  assert.equal(single.worker(1).mochaOpts.grep, undefined);
  const many = makeRepo({ a: ["[TC001] a"], b: ["[TC002] b"], c: ["[TC003] c"] });
  const multi = launch(many, creds, fakeShell(), twoAndroid);
  assert.ok(multi.config.capabilities.every((c) => c["wdio:specs"] === undefined));
  assert.equal(multi.config.maxInstances, 2);
});

test("TC_SPEC: the run's specs are that one file (WDIO and the split agree)", () => {
  const root = makeRepo({ a: ["[TC001] a"], b: ["[TC002] b"] });
  const { config } = launch(
    root,
    { PLATFORM: "android", TC_SPEC: "apps/App/test/specs/b.spec.ts" },
    fakeShell({ android: ["A"] }),
  );
  assert.deepEqual(config.specs, [path.join(root, "apps", "App", "test", "specs", "b.spec.ts")]);
});

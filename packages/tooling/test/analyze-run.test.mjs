// igs-analyze-run over a synthetic allure-results folder shaped like @wdio/allure-reporter 9.x
// output (mocha): one *-result.json per attempt, `fullName` "<spec>#<describe>.<title>", the
// `describe` title as parentSuite, attachments as child steps, UICommands steps "<Command> -
// <description> (<selector>)" with "Locator" / "Called from" attachments, the asserts' steps
// "Assert … | <label> | Expected: …". The real-output check is packages/wdio's
// run-analysis.test.mjs (a real WebdriverIO run in headless Chrome); this file covers the rest.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const script = path.join(import.meta.dirname, "..", "scripts", "analyze-run.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "analyze-run-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ROOT = "C:\\work\\repo\\";
const PO = `${ROOT}apps\\X\\pageObjects\\dashboard\\DashboardPage.ts`;
const BF = `${ROOT}apps\\X\\businessFunction\\dashboard\\xOpenApp.ts`;
const SPEC = `${ROOT}apps\\X\\test\\specs\\study\\open.spec.ts`;
const notFound =
  "Can't call click on element with selector \"~launch\" because element wasn't found";

let n = 0;
let dir;
/** A fresh results folder for one test. */
function folder(name) {
  dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  return dir;
}
/** An attachment as @wdio/allure-reporter writes it: a child step holding the attachment. */
function att(name, body, type = "text/plain") {
  n++;
  const source = `a${n}-attachment.${type === "text/plain" ? "txt" : "png"}`;
  fs.writeFileSync(path.join(dir, source), body);
  return { name, steps: [], attachments: [{ name, source, type }] };
}
/** One result file. */
function result(r) {
  n++;
  const spec = r.spec ?? "apps/X/test/specs/study/open.spec.ts";
  const out = {
    uuid: `u${n}`,
    historyId: r.historyId ?? `h-${r.name}`,
    testCaseId: `c-${r.name}`,
    status: "passed",
    start: n * 1000,
    stop: n * 1000 + 500,
    steps: [],
    attachments: [],
    labels: [{ name: "parentSuite", value: "X - Study" }],
    fullName: `../../${spec}#X - Study.${r.name}`,
    ...r,
  };
  delete out.spec;
  fs.writeFileSync(path.join(dir, `u${n}-result.json`), JSON.stringify(out));
}
/** A UICommands click on `~launch` that was not found, inside a manual step. */
const clickFailure = (stepName, { attachments = true } = {}) => [
  {
    name: stepName,
    status: "broken",
    steps: [
      {
        name: "Click - Launch the app (~launch)",
        status: "broken",
        statusDetails: { message: notFound },
        steps: attachments
          ? [
              att("Locator", "~launch"),
              att(
                "Called from",
                [
                  `DashboardPage.launchApp (${PO}:42:7)`,
                  `async executeXOpenApp (${BF}:31:19)`,
                  `async Context.<anonymous> (${SPEC}:20:17)`,
                ].join("\n"),
              ),
              att("Failure Screenshot - Click - x", "png", "image/png"),
            ]
          : [],
      },
    ],
  },
];
const run = (...args) =>
  spawnSync(process.execPath, [script, "--results", dir, "--out", path.join(dir, "out"), ...args], {
    encoding: "utf8",
  });
const digestOf = (...args) => {
  const r = run("--json", ...args);
  return { status: r.status, d: JSON.parse(r.stdout), stderr: r.stderr };
};

test("one cause, two tests: grouped as P1; location from Locator and Called from", () => {
  folder("grouped");
  result({ name: "[ST-1-TC01]: Opens the dashboard" });
  for (const tc of ["TC02", "TC03"]) {
    result({
      name: `[ST-1-${tc}]: Launches the app`,
      status: "broken",
      statusDetails: { message: notFound },
      steps: clickFailure("Step 2 — Launch the app"),
    });
  }
  const { status, d } = digestOf();
  assert.equal(status, 1);
  assert.deepEqual([d.summary.total, d.summary.passed, d.summary.broken], [3, 1, 2], "counts");
  assert.equal(d.groups.length, 1);
  const f = d.failures.find((x) => x.id === "ST-1-TC02");
  assert.equal(f.priority, "P1");
  assert.equal(f.category, "SELECTOR");
  assert.equal(f.app, "X");
  assert.equal(f.suite, "X - Study");
  assert.equal(f.spec, "apps/X/test/specs/study/open.spec.ts");
  assert.equal(f.where.manualStep, "Step 2 — Launch the app");
  assert.equal(f.where.locator, "~launch");
  assert.equal(f.where.surfacedIn, "Page Object");
  assert.deepEqual(f.where.pageObject, {
    fn: "DashboardPage.launchApp",
    file: "apps/X/pageObjects/dashboard/DashboardPage.ts",
    line: 42,
  });
  assert.equal(f.where.businessFunction.fn, "executeXOpenApp");
  assert.deepEqual(f.gaps, []);
});

test("an older package (no attachments): the locator from the step name or the message", () => {
  folder("old-package");
  result({
    name: "[ST-1-TC04]: Launches the app",
    status: "broken",
    statusDetails: { message: notFound },
    steps: clickFailure("Step 1 — Launch the app", { attachments: false }),
  });
  const f = digestOf().d.failures[0];
  assert.equal(f.where.locator, "~launch");
  assert.equal(f.where.surfacedIn, "Framework / outside the repo");
  assert.ok(f.gaps.includes("NO_SCREENSHOT"));
});

test("test case IDs: [ST-1-TC01]:, [TC001] and T2113: — and a title with none is a gap", () => {
  folder("ids");
  for (const name of ["[TC001] Opens the app", "T2113: Fills the form", "fills the form"]) {
    result({
      name,
      status: "failed",
      statusDetails: { message: 'expect(received).toBe(expected)\n\nExpected: "a"\nReceived: "b"' },
      steps: [
        {
          name: "Step 1 — Check it",
          status: "failed",
          steps: [{ name: "Assert To Be | Form title | Expected: a", status: "failed" }],
        },
      ],
    });
  }
  const { d } = digestOf();
  const ids = d.failures.map((f) => f.id).sort((a, b) => String(a).localeCompare(String(b)));
  assert.deepEqual(ids, [null, "T2113", "TC001"]);
  const untitled = d.failures.find((f) => f.id === null);
  assert.ok(untitled.gaps.includes("NO_MTC_ID"));
  for (const f of d.failures) {
    assert.equal(f.category, "ASSERTION");
    assert.equal(f.where.check, "Form title");
    assert.equal(f.expected, '"a"');
    assert.equal(f.received, '"b"');
  }
});

// A Business Function that catches a UICommand's error (`try { waitUntilClosed } catch { … }`)
// leaves that command's step failed while the test goes on. The failure that ended the test
// comes later; the digest must report that one, not the caught wait.
test("a caught UICommand error before the real failure is not reported as the failure", () => {
  folder("caught");
  const caughtMsg = 'element ("~instructions") still displayed after 5000ms';
  const assertMsg = 'Expected: "Home"\nReceived: "Instructions"';
  const caught = () => ({
    name: "Wait Until Not Displayed - Instructions closed (~instructions)",
    status: "broken",
    statusDetails: { message: caughtMsg },
    steps: [att("Locator", "~instructions")],
  });
  const failedAssert = {
    name: "Assert Text Equals | Step 3: heading | Expected: Home",
    status: "failed",
    statusDetails: { message: assertMsg },
  };
  // The real failure in a later step
  result({
    name: "[ST-4-TC01]: Later step fails",
    status: "failed",
    statusDetails: { message: assertMsg },
    steps: [
      { name: "Step 2 — Close the instructions", status: "broken", steps: [caught()] },
      { name: "Step 3 — Check the heading", status: "failed", steps: [failedAssert] },
    ],
  });
  // The real failure in the same step, after the caught wait
  result({
    name: "[ST-4-TC02]: Same step fails",
    status: "failed",
    statusDetails: { message: assertMsg },
    steps: [
      {
        name: "Step 2 — Close the instructions",
        status: "failed",
        steps: [caught(), { name: "Read heading", status: "passed" }, failedAssert],
      },
    ],
  });
  const { status, d } = digestOf();
  assert.equal(status, 1);
  const byId = Object.fromEntries(d.failures.map((f) => [f.id, f]));

  const later = byId["ST-4-TC01"];
  assert.equal(later.category, "ASSERTION");
  assert.equal(later.message, 'Expected: "Home"');
  assert.equal(later.where.manualStep, "Step 3 — Check the heading");
  assert.equal(later.where.failingStep, "Assert Text Equals | Step 3: heading | Expected: Home");
  assert.notEqual(later.where.locator, "~instructions");

  const same = byId["ST-4-TC02"];
  assert.equal(same.category, "ASSERTION");
  assert.equal(same.where.manualStep, "Step 2 — Close the instructions");
  assert.equal(same.where.failingStep, "Assert Text Equals | Step 3: heading | Expected: Home");
  assert.notEqual(same.where.locator, "~instructions");
});

test("an element assertion: label and selector from its step name", () => {
  folder("element-assert");
  result({
    name: "[ST-1-TC05]: Shows the banner",
    status: "failed",
    statusDetails: { message: 'Expect $(`~banner`) to be displayed\n\nExpected: "displayed"' },
    steps: [
      {
        name: "Step 1 — Check the banner",
        status: "failed",
        steps: [{ name: "Assert Visible | Welcome banner (~banner)", status: "failed" }],
      },
    ],
  });
  const f = digestOf().d.failures[0];
  assert.equal(f.category, "ASSERTION");
  assert.equal(f.where.check, "Welcome banner");
  assert.equal(f.where.locator, "~banner");
});

test("categories: a dead session is INFRA, a wait is TIMEOUT, Appium unreachable is INFRA", () => {
  folder("categories");
  for (const [tc, message] of [
    ["TC06", "session not created: Could not find a connected Android device"],
    ["TC07", 'element ("~list") still not displayed after 10000ms'],
    ["TC08", 'Unable to connect to "http://127.0.0.1:4723/", make sure browser driver is running'],
    ["TC09", "Timeout of 60000ms exceeded."],
  ]) {
    result({ name: `[ST-1-${tc}]: x`, status: "broken", statusDetails: { message } });
  }
  const by = Object.fromEntries(digestOf().d.failures.map((f) => [f.id, f]));
  assert.equal(by["ST-1-TC06"].category, "INFRA");
  assert.equal(by["ST-1-TC07"].category, "TIMEOUT");
  assert.equal(by["ST-1-TC07"].where.locator, "~list", "the selector from the message");
  assert.equal(by["ST-1-TC08"].category, "INFRA");
  assert.equal(by["ST-1-TC09"].category, "TIMEOUT");
  assert.ok(by["ST-1-TC09"].gaps.includes("NO_MANUAL_STEP"));
});

test("a failed mocha hook is P1: the tests it guards did not run", () => {
  folder("hook");
  result({
    name: '"before all" hook for X - Study',
    status: "broken",
    statusDetails: { message: "session not created" },
  });
  const f = digestOf().d.failures[0];
  assert.equal(f.priority, "P1");
  assert.equal(f.setup, true);
  assert.deepEqual(f.gaps, ["NO_SCREENSHOT"], "no test case ID or step expected of a hook");
});

test("flaky and self-healed are not passes; the Console Log tail is shown", () => {
  folder("flaky");
  result({ name: "[ST-1-TC10]: Retries", historyId: "h10", status: "failed" });
  result({ name: "[ST-1-TC10]: Retries", historyId: "h10", status: "passed" });
  result({
    name: "[ST-1-TC11]: Healed",
    labels: [{ name: "tag", value: "self-healed" }],
  });
  result({
    name: "[ST-1-TC12]: Logs",
    status: "broken",
    statusDetails: { message: notFound },
    steps: [...clickFailure("Step 1 — Launch the app"), att("Console Log", "line 1\nline 2")],
  });
  const { d } = digestOf();
  assert.equal(d.summary.flaky, 1);
  assert.equal(d.summary.healed, 1);
  assert.equal(d.summary.passed, 0);
  assert.deepEqual(d.failures[0].logTail, ["line 1", "line 2"]);
});

test("--app keeps only the specs under apps/<App>/", () => {
  folder("app-filter");
  result({ name: "[ST-1-TC13]: X passes" });
  result({
    name: "[ST-2-TC01]: Y fails",
    status: "failed",
    spec: "apps/Y/test/specs/a.spec.ts",
  });
  assert.equal(run("--app", "X").status, 0, "Y's failure is not X's");
  assert.equal(run("--app", "Y").status, 1);
  const none = run("--app", "Z");
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no test results .* for apps\/Z\//);
});

test("a failed test labelled known-defect is reported apart from the new failures", () => {
  folder("known");
  const boom = { message: "Error: boom" };
  // addLabel("known-defect", text) from @wdio/allure-reporter writes a label on the result.
  result({
    name: "[ST-7-TC01]: known, by label",
    status: "failed",
    statusDetails: boom,
    labels: [
      { name: "parentSuite", value: "X - Study" },
      { name: "tag", value: "smoke" },
      { name: "known-defect", value: "stale list after switch" },
    ],
  });
  result({
    name: "[ST-7-TC02]: known, by step",
    status: "failed",
    statusDetails: boom,
    steps: [{ name: "known-defect:no space", status: "passed", steps: [] }],
  });
  result({
    name: "[ST-7-TC03]: new one",
    status: "failed",
    statusDetails: { message: "Error: other" },
  });
  const r = run("--app", "X", "--json");
  assert.equal(r.status, 1, "a known defect still fails the run");
  const d = JSON.parse(r.stdout);
  assert.equal(d.summary.failed, 3, "known defects still count as failed");
  assert.deepEqual(
    d.knownDefects.map((k) => [k.id, k.note]),
    [
      ["ST-7-TC01", "stale list after switch"],
      ["ST-7-TC02", "no space"],
    ],
  );
  assert.deepEqual(
    d.failures.map((f) => [f.id, f.priority]),
    [
      ["ST-7-TC03", "P2"],
      ["ST-7-TC01", "KD"],
      ["ST-7-TC02", "KD"],
    ],
    "new failures first; known defects are not ranked P1/P2 and not grouped with them",
  );
  assert.equal(d.groups.length, 0, "two known defects with one signature are not a P1 group");
  assert.deepEqual(d.byCategory, { OTHER: 1 }, "the category counts cover new failures only");
  assert.deepEqual(d.byTag, {}, "a known defect's tags are not counted");
  const md = fs.readFileSync(path.join(dir, "out", "X-run-analysis.md"), "utf8");
  assert.match(md, /## Known defects/);
  assert.ok(md.indexOf("## Failures") < md.indexOf("## Known defects"));
});

test("writes the markdown digest and ends with RUN_RESULT", () => {
  folder("markdown");
  result({
    name: "[ST-1-TC14]: Launches the app",
    status: "broken",
    statusDetails: { message: notFound },
    steps: clickFailure("Step 2 — Launch the app"),
  });
  const r = run("--app", "X");
  assert.equal(r.status, 1);
  assert.match(r.stdout.trim().split(/\r?\n/).at(-1), /^RUN_RESULT: FAIL$/);
  const md = fs.readFileSync(path.join(dir, "out", "X-run-analysis.md"), "utf8");
  assert.match(md, /^# Run analysis — X/m);
  assert.match(md, /\| P2 \| `ST-1-TC14` \| SELECTOR \| `Step 2 — Launch the app` \|/);
  assert.match(md, /app `X`/);
  assert.ok(fs.existsSync(path.join(dir, "out", "X-run-analysis.json")));
});

// --history (AR165-034; web-common B67): runs analysed one after another against one file.
const histFailing = (tc) => ({
  name: `[ST-3-TC0${tc}]: f ${tc}`,
  historyId: `hist-${tc}`,
  status: "failed",
  statusDetails: { message: "Error: expect(received).toBe(expected)" },
});
const histPassing = (tc) => ({ ...histFailing(tc), status: "passed", statusDetails: undefined });
/** Analyses one run of `records` against the history file `hist`; returns the JSON digest. */
const histRun = (name, hist, records) => {
  folder(name);
  for (const r of records) result(r);
  const r = run("--json", "--history", hist);
  return JSON.parse(r.stdout || "{}");
};

test("history: new, still failing (N runs in a row) and fixed across runs; the file keeps each run", () => {
  const hist = path.join(tmp, "hist", "run-history.json");
  // run 1: TC1 and TC2 fail (first run: nothing to compare)
  const one = histRun("hist-1", hist, [histFailing(1), histFailing(2), histPassing(3)]);
  assert.equal(one.history.previousRuns, 0);
  assert.deepEqual(one.history.newFailures.sort(), ["ST-3-TC01", "ST-3-TC02"]);
  assert.match(
    fs.readFileSync(path.join(dir, "out", "all-run-analysis.md"), "utf8"),
    /## Since the last run\n\nFirst run in the history: nothing to compare with yet\./,
  );
  // run 2: TC1 still fails, TC2 passes (fixed), TC3 fails (new)
  const two = histRun("hist-2", hist, [histFailing(1), histPassing(2), histFailing(3)]);
  assert.equal(two.history.previousRuns, 1);
  assert.deepEqual(two.history.newFailures, ["ST-3-TC03"]);
  assert.deepEqual(two.history.stillFailing, [{ key: "ST-3-TC01", runs: 2 }]);
  assert.deepEqual(two.history.fixed, ["ST-3-TC02"]);
  assert.equal(two.failures.find((f) => f.id === "ST-3-TC01").runsFailing, 2);
  assert.equal(two.history.runs, undefined, "the earlier runs stay out of the digest");
  const md = fs.readFileSync(path.join(dir, "out", "all-run-analysis.md"), "utf8");
  assert.match(md, /Still failing \(1\):\*\* `ST-3-TC01` 2 runs in a row/);
  assert.match(md, /Fixed since the last run \(1\):\*\* `ST-3-TC02`/);
  const file = JSON.parse(fs.readFileSync(hist, "utf8"));
  assert.equal(file.runs.length, 2);
  assert.deepEqual(file.runs[1].failed.sort(), ["ST-3-TC01", "ST-3-TC03"]);
  assert.deepEqual([file.runs[1].total, file.runs[1].failedCount], [3, 2]);
});

test("history: a failed mocha hook is not a test; flaky counts over the recent runs", () => {
  const hist = path.join(tmp, "hist-flaky.json");
  const hook = {
    name: '"before all" hook for "f 1"',
    historyId: "hook",
    status: "broken",
    statusDetails: { message: notFound },
  };
  const flaky = (tc) => [histFailing(tc), histPassing(tc)];
  histRun("hist-f1", hist, [hook, ...flaky(4)]);
  const two = histRun("hist-f2", hist, [hook, ...flaky(4)]);
  assert.deepEqual(two.history.newFailures, [], "the hook is not counted");
  assert.deepEqual(two.history.stillFailing, []);
  assert.equal(two.failures[0].runsFailing, undefined);
  assert.deepEqual(two.history.flaky, [{ key: "ST-3-TC04", inLast10: 2 }]);
  const md = fs.readFileSync(path.join(dir, "out", "all-run-analysis.md"), "utf8");
  assert.match(md, /Flaky \(1\):\*\* `ST-3-TC04` 2 of the last 2 runs/);
  assert.deepEqual(JSON.parse(fs.readFileSync(hist, "utf8")).runs[1].flaky, ["ST-3-TC04"]);
});

test("history: a file that is not a run history, or no file name, is a usage error (exit 2)", () => {
  const hist = path.join(tmp, "hist-bad.json");
  fs.writeFileSync(hist, "not json");
  folder("hist-bad");
  result(histPassing(1));
  const bad = run("--history", hist);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /not a run-history file/);
  assert.equal(fs.readFileSync(hist, "utf8"), "not json", "never a silent reset");
  assert.equal(run("--history").status, 2);
  assert.ok(!("history" in digestOf().d), "no --history, no history in the digest");
});

test("all passed: exit 0, RUN_RESULT: PASS; no results, bad argument or unreadable: exit 2", () => {
  folder("pass");
  result({ name: "[ST-1-TC15]: Passes" });
  fs.writeFileSync(path.join(dir, "bad-result.json"), "{ not json");
  const ok = run();
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /RUN_RESULT: PASS/);
  assert.equal(digestOf().d.summary.unreadableFiles, 1);
  folder("empty");
  assert.equal(run().status, 2);
  assert.equal(
    spawnSync(process.execPath, [script, "--results", path.join(tmp, "missing")]).status,
    2,
  );
  assert.equal(spawnSync(process.execPath, [script, "--nope"]).status, 2);
});

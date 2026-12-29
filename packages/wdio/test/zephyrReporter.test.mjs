// Runs the built ZephyrReporter with a fake, slow Zephyr helper (no network): the cycle starts
// once, posts run in event order, `isSynchronised` holds the worker until the last post is done,
// an error doesn't stop the queue, and a disabled helper is never called.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { test } from "node:test";

import { ZephyrReporter } from "../dist/index.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A helper whose every call takes a moment and is recorded; `failOn` names a call that throws. */
function fakeHelper({ enabled = true, failOn } = {}) {
  const calls = [];
  const call =
    (name) =>
    async (...args) => {
      await tick();
      calls.push([name, ...args]);
      if (name === failOn) throw new Error(`${name} failed`);
    };
  return {
    calls,
    helper: {
      isEnabled: () => enabled,
      createRunCycle: call("createRunCycle"),
      addAndMarkInProgress: call("addAndMarkInProgress"),
      postResult: call("postResult"),
    },
  };
}

/** The reporter as the WDIO runner builds a `stdout` reporter: with a write stream. */
const newReporter = (helper) => new ZephyrReporter({ helper, writeStream: { write: () => true } });

const testStats = (title, extra = {}) => ({ title, fullTitle: `Suite ${title}`, ...extra });

/** Resolves once the reporter says it is synchronised (what WDIO waits for). */
async function synchronised(reporter) {
  while (!reporter.isSynchronised) await tick();
}

test("posts in event order, starting the cycle once; synchronised only when done", async () => {
  const { calls, helper } = fakeHelper();
  const reporter = newReporter(helper);
  assert.equal(reporter.isSynchronised, true);

  reporter.onTestStart(testStats("T1001 a"));
  reporter.onTestPass(testStats("T1001 a"));
  reporter.onTestStart(testStats("T1002 b"));
  reporter.onTestFail(testStats("T1002 b", { error: new Error("toast missing") }));
  reporter.onTestSkip(testStats("T1003 c"));
  assert.equal(reporter.isSynchronised, false);

  await synchronised(reporter);
  assert.deepEqual(calls, [
    ["createRunCycle"],
    ["addAndMarkInProgress", "Suite T1001 a"],
    ["postResult", "Suite T1001 a", "passed"],
    ["addAndMarkInProgress", "Suite T1002 b"],
    ["postResult", "Suite T1002 b", "failed", "toast missing"],
    ["postResult", "Suite T1003 c", "skipped"],
  ]);
});

test("a failure message falls back to errors[0]; a skip before any start still starts the cycle", async () => {
  const { calls, helper } = fakeHelper();
  const reporter = newReporter(helper);
  reporter.onTestSkip(testStats("T1003 c"));
  reporter.onTestFail(testStats("T1004 d", { errors: [new Error("first")] }));
  await synchronised(reporter);
  assert.deepEqual(calls, [
    ["createRunCycle"],
    ["postResult", "Suite T1003 c", "skipped"],
    ["postResult", "Suite T1004 d", "failed", "first"],
  ]);
});

test("an error in one post is logged and the queue carries on", async () => {
  const { calls, helper } = fakeHelper({ failOn: "addAndMarkInProgress" });
  const reporter = newReporter(helper);
  reporter.onTestStart(testStats("T1001 a"));
  reporter.onTestPass(testStats("T1001 a"));
  await synchronised(reporter);
  assert.deepEqual(calls.at(-1), ["postResult", "Suite T1001 a", "passed"]);
});

test("a disabled helper is never called", async () => {
  const { calls, helper } = fakeHelper({ enabled: false });
  const reporter = newReporter(helper);
  reporter.onTestStart(testStats("T1001 a"));
  reporter.onTestPass(testStats("T1001 a"));
  assert.equal(reporter.isSynchronised, true);
  await tick();
  assert.deepEqual(calls, []);
});

test("a retried test keeps one execution: a second start adds none, only the last result posts", async () => {
  const { calls, helper } = fakeHelper();
  const reporter = newReporter(helper);
  // mocha retries: attempt 1 fails (WDIO calls onTestRetry, not onTestFail), attempt 2 passes.
  reporter.onTestStart(testStats("T1001 a"));
  reporter.onTestRetry?.(testStats("T1001 a", { error: new Error("flaky") }));
  reporter.onTestStart(testStats("T1001 a"));
  reporter.onTestPass(testStats("T1001 a"));
  // The same title in a later, separate run of the test starts a new execution.
  reporter.onTestStart(testStats("T1001 a"));
  reporter.onTestFail(testStats("T1001 a", { error: new Error("broken") }));
  await synchronised(reporter);
  assert.deepEqual(calls, [
    ["createRunCycle"],
    ["addAndMarkInProgress", "Suite T1001 a"],
    ["postResult", "Suite T1001 a", "passed"],
    ["addAndMarkInProgress", "Suite T1001 a"],
    ["postResult", "Suite T1001 a", "failed", "broken"],
  ]);
});

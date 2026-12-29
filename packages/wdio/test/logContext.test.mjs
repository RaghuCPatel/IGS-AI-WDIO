// Log line context for WebdriverIO (IGS review CW-013), against the built package: the test ID
// from the app's pattern, the worker, and the provider's output. The wiring through
// createWdioConfig's hooks is tested in config.test.mjs. Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { setWdioLogTest, wdioLogContext, wdioTestIdOf } from "../dist/index.js";

afterEach(() => setWdioLogTest(undefined));

test("the test ID is the pattern's match without brackets, else the title's first 40 characters", () => {
  assert.equal(wdioTestIdOf("[TC007] Login works", /\[TC\d+\]/), "TC007");
  assert.equal(wdioTestIdOf("[T1234] [PROJ-3-TC02]: x", /\[PROJ-\d+-TC\d+\]/), "PROJ-3-TC02");
  // A global pattern behaves the same on every call (no lastIndex carried over).
  const g = /\[TC\d+\]/g;
  assert.equal(wdioTestIdOf("[TC001] a", g), "TC001");
  assert.equal(wdioTestIdOf("[TC001] a", g), "TC001");
  assert.equal(
    wdioTestIdOf("a title with no test ID: its first 40 characters", /\[TC\d+\]/),
    "a title with no test ID: its first 40 ch",
  );
});

test("the provider gives the worker and the running test, each only when known", () => {
  const withWorker = wdioLogContext({ testId: /\[TC\d+\]/, workerId: "1-0" });
  const noWorker = wdioLogContext({ testId: /\[TC\d+\]/ });
  assert.equal(withWorker(), "w1-0");
  assert.equal(noWorker(), undefined);
  setWdioLogTest("[TC007] Login works");
  assert.equal(withWorker(), "w1-0 TC007");
  assert.equal(noWorker(), "TC007");
  setWdioLogTest(undefined);
  assert.equal(withWorker(), "w1-0");
});

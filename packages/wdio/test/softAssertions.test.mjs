// RetrySafeSoftAssertionService (AR165-033): each attempt of a retried test starts with no soft
// failures; expect-webdriverio's own service keeps the failed attempt's. Against the built package.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { test } from "node:test";

import { SoftAssertService, SoftAssertionService } from "expect-webdriverio";

import { RetrySafeSoftAssertionService, softAssertionTestId } from "../dist/index.js";

const spec = { file: "/r/a.spec.ts", parent: "Sign in", title: "[TC01] signs in" };

/** Attempt 1: a soft failure, then a hard error; attempt 2: passes. The second result. */
function twoAttempts(service) {
  const store = SoftAssertService.getInstance();
  service.beforeTest(spec);
  store.addFailure(new Error("soft: heading differs"), "toHaveText");
  service.afterTest(spec, {}, { error: new Error("hard: element missing"), passed: false });
  service.beforeTest(spec);
  const second = { passed: true };
  service.afterTest(spec, {}, second);
  store.clearFailures(softAssertionTestId(spec));
  return second;
}

test("the test ID is the one expect-webdriverio keeps the failures under", () => {
  assert.equal(new SoftAssertionService().getTestId(spec), softAssertionTestId(spec));
});

test("expect-webdriverio's service fails the passing retry on the first attempt's soft failure", () => {
  const second = twoAttempts(new SoftAssertionService());
  assert.equal(second.passed, false);
  assert.match(String(second.error?.message), /heading differs/);
});

test("the retry-safe service: the passing retry passes", () => {
  const second = twoAttempts(new RetrySafeSoftAssertionService());
  assert.equal(second.passed, true);
  assert.equal(second.error, undefined);
});

test("the retry-safe service still fails a test on its own soft failures", () => {
  const service = new RetrySafeSoftAssertionService();
  service.beforeTest(spec);
  SoftAssertService.getInstance().addFailure(new Error("soft: count differs"), "toHaveText");
  const result = { passed: true };
  service.afterTest(spec, {}, result);
  assert.equal(result.passed, false);
  assert.match(String(result.error?.message), /count differs/);
  SoftAssertService.getInstance().clearFailures(softAssertionTestId(spec));
});

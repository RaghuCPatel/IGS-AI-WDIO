/**
 * Soft asserts: record the failure with `expect.soft` and continue; the soft assertion service
 * fails the test at its end. Exported from assertions.ts. Moved out of it for its size (IGS
 * review AR-165, AR165-029), unchanged.
 */
// Imported from expect-webdriverio itself, not @wdio/globals: the globals `expect` forwards only
// calls and a few asymmetric matchers, not `expect.soft` / `getSoftFailures`. It is the same
// instance the WDIO runner configures, and its soft-assert store is process-wide.
import { expect } from "expect-webdriverio";

import {
  type AssertElement,
  labelled,
  NOT_BLANK,
  toRegExp,
  missingValues,
  softAssertStep,
} from "./assertionsSupport";

// ── Soft asserts (record and continue) ───────────────────────────────────────────────────────

/** Soft check that the element's text equals `expected` exactly (waits for it). */
export async function softAssertTextEquals(
  el: AssertElement,
  expected: string,
  description: string,
) {
  await softAssertStep(
    "Soft Assert Text Equals",
    labelled(description, el),
    expected,
    undefined,
    () => expect.soft(el).toHaveText(expected),
  );
}

/** Soft check that an already-captured string contains `expected` (trimmed). */
export async function softAssertTextContains(
  actual: string,
  expected: string,
  description: string,
) {
  const e = expected.trim();
  await softAssertStep("Soft Assert Text Contains", description, e, actual, () =>
    expect.soft(actual).toContain(e),
  );
}

/** Soft check that any value equals `expected` (`===`). */
export async function softAssertToBe(actual: unknown, expected: unknown, description: string) {
  await softAssertStep("Soft Assert To Be", description, expected, actual, () =>
    expect.soft(actual).toBe(expected),
  );
}

/** Soft check that the element is displayed (waits for it). */
export async function softAssertVisible(el: AssertElement, description: string) {
  await softAssertStep(
    "Soft Assert Visible",
    labelled(description, el),
    "displayed",
    undefined,
    () => expect.soft(el).toBeDisplayed(),
  );
}

/** Soft check that the element is not displayed (waits for it to go). */
export async function softAssertHidden(el: AssertElement, description: string) {
  await softAssertStep(
    "Soft Assert Hidden",
    labelled(description, el),
    "not displayed",
    undefined,
    () => expect.soft(el).not.toBeDisplayed(),
  );
}

/** Soft check that the element is enabled (waits for it). */
export async function softAssertEnabled(el: AssertElement, description: string) {
  await softAssertStep("Soft Assert Enabled", labelled(description, el), "enabled", undefined, () =>
    expect.soft(el).toBeEnabled(),
  );
}

/** Soft check that the element is disabled (waits for it). */
export async function softAssertDisabled(el: AssertElement, description: string) {
  await softAssertStep(
    "Soft Assert Disabled",
    labelled(description, el),
    "disabled",
    undefined,
    () => expect.soft(el).toBeDisabled(),
  );
}

/** Soft check that a checkbox / switch / option is selected (waits for it). */
export async function softAssertSelected(el: AssertElement, description: string) {
  await softAssertStep(
    "Soft Assert Selected",
    labelled(description, el),
    "selected",
    undefined,
    () => expect.soft(el).toBeSelected(),
  );
}

/** Soft check that an input's value equals `expected` exactly (waits for it). */
export async function softAssertValueEquals(
  el: AssertElement,
  expected: string,
  description: string,
) {
  await softAssertStep(
    "Soft Assert Value Equals",
    labelled(description, el),
    expected,
    undefined,
    () => expect.soft(el).toHaveValue(expected),
  );
}

/** Soft check that an input's value contains `expected` (waits for it). */
export async function softAssertValueContains(
  el: AssertElement,
  expected: string,
  description: string,
) {
  await softAssertStep(
    "Soft Assert Value Contains",
    labelled(description, el),
    expected,
    undefined,
    () => expect.soft(el).toHaveValue(expected, { containing: true }),
  );
}

/** Soft check that an input has a value that isn't blank (waits for it). */
export async function softAssertValueIsNotEmpty(el: AssertElement, description: string) {
  await softAssertStep(
    "Soft Assert Value Is Not Empty",
    labelled(description, el),
    "not empty",
    undefined,
    () => expect.soft(el).toHaveValue(NOT_BLANK),
  );
}

/** Soft check that a number is greater than `threshold`. */
export async function softAssertToBeGreaterThan(
  actual: number,
  threshold: number,
  description: string,
) {
  await softAssertStep(
    "Soft Assert To Be Greater Than",
    description,
    `> ${threshold}`,
    actual,
    () => expect.soft(actual).toBeGreaterThan(threshold),
  );
}

/** Soft check that an array (or string) has `expectedLength` items. */
export async function softAssertToHaveLength(
  actual: { length: number },
  expectedLength: number,
  description: string,
) {
  await softAssertStep(
    "Soft Assert To Have Length",
    description,
    expectedLength,
    actual.length,
    () => expect.soft(actual).toHaveLength(expectedLength),
  );
}

/** Soft check that a string matches `pattern` (a RegExp, or a string taken as a regex source). */
export async function softAssertToMatch(
  actual: string,
  pattern: string | RegExp,
  description: string,
) {
  const regex = toRegExp(pattern);
  await softAssertStep("Soft Assert To Match", description, String(regex), actual, () =>
    expect.soft(actual).toMatch(regex),
  );
}

/** Soft check that a value is truthy. */
export async function softAssertToBeTruthy(actual: unknown, description: string) {
  await softAssertStep("Soft Assert To Be Truthy", description, "truthy", actual, () =>
    expect.soft(actual).toBeTruthy(),
  );
}

/** Soft check that a captured string contains every one of `expectedValues`. */
export async function softAssertAllValuesPresent(
  actual: string,
  expectedValues: string[],
  description: string,
) {
  const missing = missingValues(actual, expectedValues);
  await softAssertStep(
    "Soft Assert All Values Present",
    description,
    expectedValues.join(", "),
    actual,
    () => expect.soft(missing).toEqual([]),
  );
}

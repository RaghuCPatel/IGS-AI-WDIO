/**
 * Hard and soft assertions for WebdriverIO specs: each wraps an `expect-webdriverio` check in an
 * Allure step, logs actual vs expected on failure, and attaches a screenshot (always on
 * failure, on success when asked). The names and signatures are the ones the master prompt's
 * §9 lists.
 *
 * - Hard asserts throw: the test stops at the first failure.
 * - Soft asserts record the failure with `expect.soft` and continue. The repo's `wdio.conf.ts`
 *   must register expect-webdriverio's `SoftAssertionService`, which fails the test at its end
 *   when any soft assertion failed (see the package README).
 * - Element asserts wait for their condition (expect-webdriverio's `wait` option) before they
 *   fail; value asserts compare values the Business Function already returned.
 */
import { browser } from "@wdio/globals";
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
  assertStep,
} from "./assertionsSupport";

export { type AssertElement } from "./assertionsSupport";
export {
  softAssertTextEquals,
  softAssertTextContains,
  softAssertToBe,
  softAssertVisible,
  softAssertHidden,
  softAssertEnabled,
  softAssertDisabled,
  softAssertSelected,
  softAssertValueEquals,
  softAssertValueContains,
  softAssertValueIsNotEmpty,
  softAssertToBeGreaterThan,
  softAssertToHaveLength,
  softAssertToMatch,
  softAssertToBeTruthy,
  softAssertAllValuesPresent,
} from "./assertionsSoft";

// Split for size (AR165-029): the shared helpers are in assertionsSupport.ts, the soft asserts in
// assertionsSoft.ts; both are exported from here as before.

// ── Hard asserts: element state ──────────────────────────────────────────────────────────────

/** Assert the element is displayed (waits for it). */
export async function assertVisible(el: AssertElement, description: string, screenshot = false) {
  await assertStep(
    "Assert Visible",
    labelled(description, el),
    undefined,
    undefined,
    () => expect(el).toBeDisplayed(),
    screenshot,
  );
}

/** Assert the element is not displayed (waits for it to go). */
export async function assertHidden(el: AssertElement, description: string, screenshot = false) {
  await assertStep(
    "Assert Hidden",
    labelled(description, el),
    undefined,
    undefined,
    () => expect(el).not.toBeDisplayed(),
    screenshot,
  );
}

/** Assert the element's text equals `expected` exactly (waits for it). */
export async function assertTextEquals(
  el: AssertElement,
  expected: string,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert Text Equals",
    labelled(description, el),
    expected,
    undefined,
    () => expect(el).toHaveText(expected),
    screenshot,
  );
}

/** Assert the element's text contains `expected` (waits for it). */
export async function assertTextContains(
  el: AssertElement,
  expected: string,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert Text Contains",
    labelled(description, el),
    expected,
    undefined,
    () => expect(el).toHaveText(expected, { containing: true }),
    screenshot,
  );
}

/** Assert an input's value equals `expected` exactly (waits for it). */
export async function assertValueEquals(
  el: AssertElement,
  expected: string,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert Value Equals",
    labelled(description, el),
    expected,
    undefined,
    () => expect(el).toHaveValue(expected),
    screenshot,
  );
}

/** Assert an input's value contains `expected` (waits for it). */
export async function assertValueContains(
  el: AssertElement,
  expected: string,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert Value Contains",
    labelled(description, el),
    expected,
    undefined,
    () => expect(el).toHaveValue(expected, { containing: true }),
    screenshot,
  );
}

/** Assert an input has a value that isn't blank (waits for it) — e.g. a field the app pre-fills. */
export async function assertValueIsNotEmpty(
  el: AssertElement,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert Value Is Not Empty",
    labelled(description, el),
    "not empty",
    undefined,
    () => expect(el).toHaveValue(NOT_BLANK),
    screenshot,
  );
}

/** Assert a checkbox / switch / option is selected (waits for it). */
export async function assertSelected(el: AssertElement, description: string, screenshot = false) {
  await assertStep(
    "Assert Selected",
    labelled(description, el),
    undefined,
    undefined,
    () => expect(el).toBeSelected(),
    screenshot,
  );
}

/** Assert the element is enabled (waits for it). */
export async function assertEnabled(el: AssertElement, description: string, screenshot = false) {
  await assertStep(
    "Assert Enabled",
    labelled(description, el),
    undefined,
    undefined,
    () => expect(el).toBeEnabled(),
    screenshot,
  );
}

/** Assert the element is disabled (waits for it). */
export async function assertDisabled(el: AssertElement, description: string, screenshot = false) {
  await assertStep(
    "Assert Disabled",
    labelled(description, el),
    undefined,
    undefined,
    () => expect(el).toBeDisabled(),
    screenshot,
  );
}

/** Assert the current URL contains `expected` (waits for it). Web-view contexts only: a native app screen has no URL. */
export async function assertUrlContains(expected: string, description: string, screenshot = false) {
  await assertStep(
    "Assert URL Contains",
    description,
    expected,
    undefined,
    () => expect(browser).toHaveUrl(expected, { containing: true }),
    screenshot,
  );
}

// ── Hard asserts: values a Business Function returned ────────────────────────────────────────

/** Assert an already-captured string equals `expected` exactly (both trimmed). */
export async function assertTextEqualsDirectly(
  actual: string,
  expected: string,
  description: string,
  screenshot = false,
) {
  const a = actual.trim();
  const e = expected.trim();
  await assertStep(
    "Assert Text Equals (Direct)",
    description,
    e,
    a,
    () => expect(a).toBe(e),
    screenshot,
  );
}

/** Assert any value (boolean, number, string) equals `expected` (`===`). */
export async function assertToBe(
  actual: unknown,
  expected: unknown,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert To Be",
    description,
    expected,
    actual,
    () => expect(actual).toBe(expected),
    screenshot,
  );
}

/** Assert a string contains `substring`. */
export async function assertToContain(
  actual: string,
  substring: string,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert To Contain",
    description,
    substring,
    actual,
    () => expect(actual).toContain(substring),
    screenshot,
  );
}

/** Assert a number is greater than `threshold`. */
export async function assertToBeGreaterThan(
  actual: number,
  threshold: number,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert To Be Greater Than",
    description,
    `> ${threshold}`,
    actual,
    () => expect(actual).toBeGreaterThan(threshold),
    screenshot,
  );
}

/** Assert an array (or string) has `expectedLength` items. */
export async function assertToHaveLength(
  actual: { length: number },
  expectedLength: number,
  description: string,
  screenshot = false,
) {
  await assertStep(
    "Assert To Have Length",
    description,
    expectedLength,
    actual.length,
    () => expect(actual).toHaveLength(expectedLength),
    screenshot,
  );
}

/** Assert a string matches `pattern` — a RegExp, or a string taken as a regex source (`"^\\d{6}$"`). */
export async function assertToMatch(
  actual: string,
  pattern: string | RegExp,
  description: string,
  screenshot = false,
) {
  const regex = toRegExp(pattern);
  await assertStep(
    "Assert To Match",
    description,
    String(regex),
    actual,
    () => expect(actual).toMatch(regex),
    screenshot,
  );
}

/** Assert a value is truthy (a non-empty string, a non-zero number, `true`, an object). */
export async function assertToBeTruthy(actual: unknown, description: string, screenshot = false) {
  await assertStep(
    "Assert To Be Truthy",
    description,
    "truthy",
    actual,
    () => expect(actual).toBeTruthy(),
    screenshot,
  );
}

/** Assert a captured string contains every one of `expectedValues`; a failure names the missing ones. */
export async function assertAllValuesPresent(
  actual: string,
  expectedValues: string[],
  description: string,
  screenshot = false,
) {
  const missing = missingValues(actual, expectedValues);
  await assertStep(
    "Assert All Values Present",
    description,
    expectedValues.join(", "),
    actual,
    () => expect(missing).toEqual([]),
    screenshot,
  );
}

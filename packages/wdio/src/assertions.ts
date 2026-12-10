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
import { log } from "@igs/mobile-core/log";
import { addAttachment, step } from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";
// Imported from expect-webdriverio itself, not @wdio/globals: the globals `expect` forwards only
// calls and a few asymmetric matchers, not `expect.soft` / `getSoftFailures`. It is the same
// instance the WDIO runner configures, and its soft-assert store is process-wide.
import { expect } from "expect-webdriverio";
import type { ChainablePromiseElement } from "webdriverio";

import { callerFrames } from "./callerFrames";
import { attachBrowserScreenshot as attachScreenshot } from "./screenshots";

/** An element as page objects hand it over: a `$()` result, awaited or not. */
export type AssertElement = ChainablePromiseElement | WebdriverIO.Element;

/**
 * The element's selector for step names and logs. A `$()` result that is not awaited yet holds it
 * as a promise (WebdriverIO 9), so it is awaited: read synchronously it shows "[object Promise]".
 */
const describeElement = async (el: AssertElement): Promise<string> =>
  String((await el.selector) ?? "element");

/** An element check's step label, `<description> (<selector>)`. */
const labelled = async (description: string, el: AssertElement): Promise<string> =>
  `${description} (${await describeElement(el)})`;

/** A value with at least one non-space character. */
const NOT_BLANK = /\S/;

/** A pattern as a RegExp: a string is a regex source (`"^\\d+$"`), never a plain substring. */
const toRegExp = (pattern: string | RegExp): RegExp =>
  typeof pattern === "string" ? new RegExp(pattern) : pattern;

/** The `expectedValues` that `actual` does not contain, in order. */
const missingValues = (actual: string, expectedValues: string[]): string[] =>
  expectedValues.filter((value) => !actual.includes(value));

/**
 * Run one check inside an Allure step. On failure: log actual vs expected, attach "Called from"
 * (the test / helper lines that called the assert) and a failure screenshot, rethrow. On success:
 * attach a screenshot only when `screenshot` is true.
 */
async function assertStep(
  command: string,
  descriptionOf: string | Promise<string>,
  expected: unknown,
  actual: unknown,
  check: () => unknown,
  screenshot = false,
): Promise<void> {
  // Read first, before any await, while the call chain is intact: an error thrown inside the
  // Allure step loses it. (So an element's label arrives as a promise, awaited below.)
  const calledFrom = callerFrames();
  const description = await descriptionOf;
  const name = [command, description, expected !== undefined && `Expected: ${String(expected)}`]
    .filter(Boolean)
    .join(" | ");
  log.debug(name);
  await step(name, async () => {
    try {
      await check();
    } catch (error) {
      log.error(`${command} failed — ${description}`, {
        ...(actual !== undefined && { actual }),
        ...(expected !== undefined && { expected }),
      });
      if (calledFrom.length)
        await addAttachment("Called from", calledFrom.join("\n"), "text/plain");
      await attachScreenshot(command, true);
      throw error;
    }
    if (screenshot) await attachScreenshot(command, false);
  });
}

/**
 * Run one soft check inside an Allure step: a failure is recorded (expect.soft) and logged, with
 * "Called from" and a screenshot, and the test continues. `SoftAssertionService` fails the test at
 * its end.
 */
async function softAssertStep(
  command: string,
  descriptionOf: string | Promise<string>,
  expected: unknown,
  actual: unknown,
  check: () => unknown,
): Promise<void> {
  const calledFrom = callerFrames();
  const description = await descriptionOf;
  const before = expect.getSoftFailures().length;
  await step([command, description, `Expected: ${String(expected)}`].join(" | "), async () => {
    await check();
    if (expect.getSoftFailures().length > before && calledFrom.length) {
      await addAttachment("Called from", calledFrom.join("\n"), "text/plain");
    }
  });
  if (expect.getSoftFailures().length > before) {
    log.warn(`${command} failed (recorded, test continues) — ${description}`, {
      ...(actual !== undefined && { actual }),
      expected,
    });
    await attachScreenshot(command, true);
  }
}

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

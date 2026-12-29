/**
 * What the hard and soft asserts share: the element type, the element's name for step names, and
 * the step wrappers (Allure step, log, screenshot). Moved out of assertions.ts for its size (IGS
 * review AR-165, AR165-029), unchanged.
 */
import { log } from "@igs/mobile-core/log";
import { addAttachment, step } from "@wdio/allure-reporter";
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
export const labelled = async (description: string, el: AssertElement): Promise<string> =>
  `${description} (${await describeElement(el)})`;

/** A value with at least one non-space character. */
export const NOT_BLANK = /\S/;

/** A pattern as a RegExp: a string is a regex source (`"^\\d+$"`), never a plain substring. */
export const toRegExp = (pattern: string | RegExp): RegExp =>
  typeof pattern === "string" ? new RegExp(pattern) : pattern;

/** The `expectedValues` that `actual` does not contain, in order. */
export const missingValues = (actual: string, expectedValues: string[]): string[] =>
  expectedValues.filter((value) => !actual.includes(value));

/**
 * Run one check inside an Allure step. On failure: log actual vs expected, attach "Called from"
 * (the test / helper lines that called the assert) and a failure screenshot, rethrow. On success:
 * attach a screenshot only when `screenshot` is true.
 */
export async function assertStep(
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
export async function softAssertStep(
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

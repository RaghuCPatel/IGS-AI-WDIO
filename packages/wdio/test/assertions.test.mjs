// Runs the built assertions with the real expect-webdriverio against a fake browser and fake
// elements (no device): hard asserts pass and throw, screenshots on failure / on request, element
// asserts wait for their condition, and soft asserts record instead of throwing.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { _setGlobal } from "@wdio/globals";
import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";
import { expect as wdioExpect, setOptions } from "expect-webdriverio";

import {
  assertAllValuesPresent,
  assertDisabled,
  assertEnabled,
  assertHidden,
  assertSelected,
  assertTextContains,
  assertTextEquals,
  assertTextEqualsDirectly,
  assertToBe,
  assertToBeGreaterThan,
  assertToContain,
  assertToBeTruthy,
  assertToHaveLength,
  assertToMatch,
  assertUrlContains,
  assertValueContains,
  assertValueEquals,
  assertValueIsNotEmpty,
  assertVisible,
  softAssertAllValuesPresent,
  softAssertDisabled,
  softAssertEnabled,
  softAssertHidden,
  softAssertSelected,
  softAssertTextContains,
  softAssertTextEquals,
  softAssertToBe,
  softAssertToBeGreaterThan,
  softAssertToBeTruthy,
  softAssertToHaveLength,
  softAssertToMatch,
  softAssertValueContains,
  softAssertValueEquals,
  softAssertValueIsNotEmpty,
  softAssertVisible,
} from "../dist/index.js";

// Element waits: short, so a failing element check gives up fast.
setOptions({ wait: 300, interval: 20 });

let screenshots = 0;
beforeEach(() => {
  screenshots = 0;
  _setGlobal("browser", {
    takeScreenshot: async () => {
      screenshots++;
      return Buffer.from("png").toString("base64");
    },
    getUrl: async () => "https://app.example.com/webview/settings",
  });
  wdioExpect.clearSoftFailures();
});

/**
 * A fake element; `state` can change while an assert is waiting. `selector`, `parent` and
 * `getElement` are what expect-webdriverio checks to treat an object as an element.
 */
const element = (state) => ({
  selector: "~fake",
  parent: {},
  elementId: "e1",
  getElement() {
    return this;
  },
  isDisplayed: async () => state.displayed ?? true,
  getText: async () => state.text ?? "",
  getValue: async () => state.value ?? "",
  getProperty: async (name) => (name === "value" ? (state.value ?? "") : undefined),
  isSelected: async () => state.selected ?? false,
  isEnabled: async () => state.enabled ?? true,
});

test("value asserts pass on a match and throw on a mismatch", async () => {
  await assertToBe(5, 5, "count");
  await assertTextEqualsDirectly("  Saved  ", "Saved", "toast (trimmed)");
  await assertToContain("Contact created", "created", "toast");
  await assertToBeGreaterThan(3, 0, "rows");
  await assertToHaveLength(["a", "b"], 2, "items");
  await assert.rejects(assertToBe(true, false, "flag"));
  await assert.rejects(assertTextEqualsDirectly("Saved", "Deleted", "toast"));
  await assert.rejects(assertToContain("Contact created", "deleted", "toast"));
  await assert.rejects(assertToBeGreaterThan(0, 0, "rows"));
  await assert.rejects(assertToHaveLength(["a"], 2, "items"));
});

test("a failure attaches a screenshot; a pass only when asked", async () => {
  await assertToBe(1, 1, "no screenshot");
  assert.equal(screenshots, 0);
  await assertToBe(1, 1, "with screenshot", true);
  assert.equal(screenshots, 1);
  await assert.rejects(assertToBe(1, 2, "fails"));
  assert.equal(screenshots, 2);
});

test("a failing assert attaches Called from: the line that called it; a soft one too", async () => {
  const allure = new MessageHolderTestRuntime();
  setGlobalTestRuntime(allure);
  const calledFrom = () =>
    allure
      .messages()
      .filter((m) => m.type === "attachment_content" && m.data.name === "Called from")
      .map((m) => Buffer.from(m.data.content, "base64").toString());
  await assertToBe(1, 1, "passes");
  assert.deepEqual(calledFrom(), []);
  await assert.rejects(assertToBe(1, 2, "fails"));
  await softAssertToBe(1, 2, "soft fails");
  assert.equal(calledFrom().length, 2);
  for (const frames of calledFrom()) {
    assert.match(frames.split("\n")[0], /test\/assertions\.test\.mjs:\d+:\d+/);
    assert.doesNotMatch(frames, /dist\/index\.js|node_modules/);
  }
  wdioExpect.clearSoftFailures();
});

test("element asserts pass on the element's state", async () => {
  const el = element({ text: "Welcome", value: "jane", selected: true });
  await assertVisible(el, "heading");
  await assertTextEquals(el, "Welcome", "heading");
  await assertTextContains(el, "Wel", "heading");
  await assertValueEquals(el, "jane", "username");
  await assertSelected(el, "remember me");
  await assertEnabled(el, "login button");
  await assertHidden(element({ displayed: false }), "spinner");
  await assertDisabled(element({ enabled: false }), "submit");
});

test("element asserts wait for the condition, then fail if it never comes", async () => {
  const state = { text: "Loading" };
  setTimeout(() => (state.text = "Ready"), 60);
  await assertTextEquals(element(state), "Ready", "status");
  await assert.rejects(assertTextEquals(element({ text: "Loading" }), "Ready", "status"));
  await assert.rejects(assertVisible(element({ displayed: false }), "heading"));
});

test("assertUrlContains reads the web-view URL", async () => {
  await assertUrlContains("/settings", "settings page");
  await assert.rejects(assertUrlContains("/profile", "profile page"));
});

test("soft asserts record a failure, keep going, and fail at assertSoftFailures", async () => {
  await softAssertToBe(1, 1, "passes");
  assert.equal(wdioExpect.getSoftFailures().length, 0);

  await softAssertToBe(1, 2, "fails");
  await softAssertTextContains("Contact created", "deleted", "fails");
  await softAssertTextEquals(element({ text: "Hello" }), "Bye", "fails");
  assert.equal(wdioExpect.getSoftFailures().length, 3);
  assert.equal(screenshots, 3);

  assert.throws(() => wdioExpect.assertSoftFailures(), /3 soft assertion failures/);
  assert.equal(wdioExpect.getSoftFailures().length, 0);
});

test("value asserts added in 0.5.0: match, truthy, all values present", async () => {
  await assertToMatch("482913", String.raw`^\d{6}$`, "OTP is 6 digits");
  await assertToMatch("Visit 3 of 10", /of \d+/, "progress");
  await assertToBeTruthy("Saved", "toast shown");
  await assertAllValuesPresent(
    "Name: Jane · Site: 101 · Role: CRC",
    ["Jane", "101", "CRC"],
    "summary",
  );
  // A string pattern is a regex source, never a substring: "." matches any character.
  await assertToMatch("a-b", "a.b", "regex dot");
  await assert.rejects(assertToMatch("48291", String.raw`^\d{6}$`, "OTP"));
  await assert.rejects(assertToBeTruthy("", "empty"));
  await assert.rejects(assertToBeTruthy(0, "zero"));
  await assert.rejects(
    assertAllValuesPresent("Name: Jane · Site: 101", ["Jane", "102", "CRC"], "summary"),
    (error) => /102/.test(String(error.message)) && /CRC/.test(String(error.message)),
  );
});

test("element value asserts added in 0.5.0: contains and not empty (wait, then fail)", async () => {
  await assertValueContains(element({ value: "jane@example.com" }), "@example", "email");
  await assertValueIsNotEmpty(element({ value: " jane " }), "prefilled name");
  await assert.rejects(assertValueContains(element({ value: "jane" }), "@", "email"));
  await assert.rejects(assertValueIsNotEmpty(element({ value: "   " }), "blank name"));
  await assert.rejects(assertValueIsNotEmpty(element({ value: "" }), "empty name"));
});

test("soft asserts added in 0.5.0 pass quietly, and each failure is recorded without throwing", async () => {
  const good = element({ value: "jane", selected: true });
  await softAssertVisible(good, "heading");
  await softAssertHidden(element({ displayed: false }), "spinner");
  await softAssertEnabled(good, "save");
  await softAssertDisabled(element({ enabled: false }), "submit");
  await softAssertSelected(good, "remember me");
  await softAssertValueEquals(good, "jane", "username");
  await softAssertValueContains(good, "ja", "username");
  await softAssertValueIsNotEmpty(good, "username");
  await softAssertToBeGreaterThan(2, 1, "rows");
  await softAssertToHaveLength([1, 2], 2, "items");
  await softAssertToMatch("2026-10-06", String.raw`^\d{4}-\d{2}-\d{2}$`, "date");
  await softAssertToBeTruthy(true, "flag");
  await softAssertAllValuesPresent("a b c", ["a", "c"], "letters");
  assert.equal(wdioExpect.getSoftFailures().length, 0);
  assert.equal(screenshots, 0);

  const bad = element({ value: "", displayed: false, enabled: false, selected: false });
  await softAssertVisible(bad, "heading");
  await softAssertHidden(element({ displayed: true }), "spinner");
  await softAssertEnabled(bad, "save");
  await softAssertDisabled(element({ enabled: true }), "submit");
  await softAssertSelected(bad, "remember me");
  await softAssertValueEquals(bad, "jane", "username");
  await softAssertValueContains(bad, "ja", "username");
  await softAssertValueIsNotEmpty(bad, "username");
  await softAssertToBeGreaterThan(0, 1, "rows");
  await softAssertToHaveLength([1], 2, "items");
  await softAssertToMatch("06/10/2026", String.raw`^\d{4}-`, "date");
  await softAssertToBeTruthy(null, "flag");
  await softAssertAllValuesPresent("a b", ["a", "z"], "letters");
  assert.equal(wdioExpect.getSoftFailures().length, 13);
  assert.equal(screenshots, 13);
  assert.throws(() => wdioExpect.assertSoftFailures(), /13 soft assertion failures/);
});

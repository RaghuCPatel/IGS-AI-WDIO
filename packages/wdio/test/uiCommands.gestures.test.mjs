// Runs the built UICommands against a fake browser and fake elements (no device, no Appium), with
// a recording Allure runtime: typing, keyboard, gestures, context switches, alerts and waits.
// Split from uiCommands.test.mjs for its size (IGS review AR-165, AR165-029).
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { test } from "node:test";

import { UICommands } from "../dist/index.js";

import {
  allure,
  calls,
  steps,
  attachments,
  element,
  session,
  setCalls,
} from "./uiCommandsFakes.mjs";

// ── Typing, keyboard, gestures, context, alerts ─────────────────────────────────────────────

test("type sequentially: one addValue per character; sensitive text is masked", async () => {
  const pin = element("~pin");
  await UICommands.genericTypeSequentially(pin, "1234", "Enter PIN", { sensitive: true });
  assert.deepEqual(calls, [
    ["~pin.addValue", "1"],
    ["~pin.addValue", "2"],
    ["~pin.addValue", "3"],
    ["~pin.addValue", "4"],
  ]);
  assert.deepEqual(steps(), ["Type Sequentially - Enter PIN (~pin) | Input: ******"]);
  assert.ok(!JSON.stringify(allure.messages()).includes("1234"));
});

test("hide keyboard: only when it is showing", async () => {
  await UICommands.genericHideKeyboard();
  session({ keyboard: true });
  await UICommands.genericHideKeyboard("Close keyboard");
  assert.deepEqual(calls, [["isKeyboardShown"], ["isKeyboardShown"], ["hideKeyboard"]]);
});

test("scroll into view: mobile options on a native screen, the browser's own in a web view", async () => {
  const row = element("~row-42");
  await UICommands.genericScrollIntoView(row, "Find row", { direction: "up", maxScrolls: 5 });
  session({ native: false });
  await UICommands.genericScrollIntoView(row);
  assert.deepEqual(calls, [
    ["~row-42.scrollIntoView", { direction: "up", maxScrolls: 5 }],
    ["~row-42.scrollIntoView"],
  ]);
  assert.equal(steps()[0], "Scroll Into View - Find row (~row-42)");
});

test("swipe, long press, orientation, background app", async () => {
  const list = element("~list");
  await UICommands.genericSwipe("up", "Next page", { percent: 0.5, scrollableElement: list });
  await UICommands.genericLongPress(element("~card"), "Open menu");
  await UICommands.genericLongPress(element("~card"), undefined, 3000);
  await UICommands.genericSetOrientation("LANDSCAPE", "Rotate");
  await UICommands.genericBackgroundApp(5, "Resume check");
  assert.deepEqual(calls, [
    ["swipe", { direction: "up", percent: 0.5, scrollableElement: list }],
    ["~card.longPress", { duration: 1500 }],
    ["~card.longPress", { duration: 3000 }],
    ["setOrientation", "LANDSCAPE"],
    ["execute", "mobile: backgroundApp", { seconds: 5 }],
  ]);
  assert.deepEqual(steps(), [
    "Swipe - Next page | Input: up",
    "Long Press (1500ms) - Open menu (~card)",
    "Long Press (3000ms) (~card)",
    "Set Orientation - Rotate | Input: LANDSCAPE",
    "Background App (5s) - Resume check",
  ]);
});

test("switch to web view: by title/url through switchContext, else the first WEBVIEW context", async () => {
  session({ contexts: ["NATIVE_APP", { id: "WEBVIEW_com.app" }] });
  await UICommands.genericSwitchToWebView({ url: /\/consent/ }, "Consent page");
  await UICommands.genericSwitchToWebView();
  await UICommands.genericSwitchToNative();
  assert.deepEqual(calls, [
    ["switchContext", { title: undefined, url: /\/consent/, androidWebviewConnectTimeout: 10000 }],
    ["getContexts"],
    ["switchContext", "WEBVIEW_com.app"],
    ["switchContext", "NATIVE_APP"],
  ]);
  assert.equal(steps()[0], String.raw`Switch To Web View - Consent page (url /\/consent/)`);
});

test("switch to web view: throws when none appears", async () => {
  await assert.rejects(
    UICommands.genericSwitchToWebView({ timeout: 500 }),
    /No web view appeared within 500ms/,
  );
});

test("alerts: accept / dismiss return the text shown; throws when no alert opens", async () => {
  session({ alert: "Allow camera access?" });
  assert.equal(await UICommands.genericAcceptAlert(5000, "Allow camera"), "Allow camera access?");
  assert.equal(await UICommands.genericDismissAlert(), "Allow camera access?");
  assert.deepEqual(calls, [["acceptAlert"], ["dismissAlert"]]);
  assert.deepEqual(attachments(), [
    ["Output", "Allow camera access?"],
    ["Output", "Allow camera access?"],
  ]);
  session();
  setCalls([]);
  await assert.rejects(UICommands.genericAcceptAlert(800), /No alert appeared within 800ms/);
  assert.ok(!calls.some(([c]) => c === "acceptAlert"));
});

// ── Waits ────────────────────────────────────────────────────────────────────────────────────

test("is displayed within: true / false on timeout; any other error still throws", async () => {
  assert.equal(
    await UICommands.genericIsDisplayedWithin(element("~a", { displayed: true }), 3000),
    true,
  );
  assert.equal(
    await UICommands.genericIsDisplayedWithin(
      element("~b", { displayed: false }),
      3000,
      "Optional dialog",
    ),
    false,
  );
  await assert.rejects(
    UICommands.genericIsDisplayedWithin(element("~c", { waitError: "session deleted" }), 3000),
    /session deleted/,
  );
  assert.deepEqual(steps().slice(0, 2), [
    "Is Displayed Within (3000ms) (~a)",
    "Is Displayed Within (3000ms) - Optional dialog (~b)",
  ]);
});

test("loader gone: fine when it never shows or goes; FAILS when it is still showing", async () => {
  // Never appears: only the short appear-wait runs.
  const never = element("~spinner", { displayed: false });
  await UICommands.genericWaitForLoaderGone(never, 20000, "Saving", { appearTimeout: 1000 });
  assert.deepEqual(
    calls.map(([c, o]) => [c, o.timeout, Boolean(o.reverse)]),
    [["~spinner.waitForDisplayed", 1000, false]],
  );

  // Shows, then goes.
  setCalls([]);
  let shown = true;
  const goes = element("~spinner", { displayed: () => (shown = !shown) === false });
  await UICommands.genericWaitForLoaderGone(goes, 20000);
  assert.deepEqual(
    calls.map(([c, o]) => [c, o.timeout, Boolean(o.reverse)]),
    [
      ["~spinner.waitForDisplayed", 2000, false],
      ["~spinner.waitForDisplayed", 20000, true],
    ],
  );

  // Stuck: never read as done.
  const stuck = element("~spinner", { displayed: true });
  await assert.rejects(UICommands.genericWaitForLoaderGone(stuck, 20000), /still showing/);
});

test("wait for enabled passes the timeout through", async () => {
  await UICommands.genericWaitForEnabled(element("~save"), 8000, "Save enabled");
  assert.deepEqual(calls, [["~save.waitForEnabled", { timeout: 8000 }]]);
  assert.deepEqual(steps(), ["Wait For Enabled (8000ms) - Save enabled (~save)"]);
});

test("wait for text: exact or containing (trimmed), returns the text; a timeout names the last text", async () => {
  const status = element("~status");
  let n = 0; // the text changes on the third read
  status.getText = async () => (++n > 2 ? " Synced 3 forms " : " Syncing… ");
  assert.equal(
    await UICommands.genericWaitForText(status, "Synced 3 forms", 5000),
    "Synced 3 forms",
  );
  assert.equal(
    await UICommands.genericWaitForText(status, "Synced", undefined, "Sync done", {
      containing: true,
    }),
    "Synced 3 forms",
  );
  status.getText = async () => "Syncing…";
  await assert.rejects(
    UICommands.genericWaitForText(status, "Synced", 1000),
    /text never equalled "Synced" \(last: "Syncing…"\)/,
  );
});

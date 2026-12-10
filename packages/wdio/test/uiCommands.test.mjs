// Runs the built UICommands against a fake browser and fake elements (no device, no Appium), with
// a recording Allure runtime: every command's element call and step name, outputs attached, the
// failure screenshot, value masking, and the native / web-view branches (double-tap, select by
// value, custom dropdown selector, checkbox state, screenshot zoom).
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, beforeEach, test } from "node:test";

import { _setGlobal } from "@wdio/globals";
import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";

import { captureGenericScreenshot, UICommands } from "../dist/index.js";

let allure; // recording Allure runtime, fresh per test
let calls; // [command, ...args] for every element / browser call

/** Step names started so far. */
const steps = () =>
  allure
    .messages()
    .filter((m) => m.type === "step_start")
    .map((m) => m.data.name);
/** Attachments so far: name → decoded content (images as their byte length). */
const attachments = () =>
  allure
    .messages()
    .filter((m) => m.type === "attachment_content")
    .map((m) => [
      m.data.name,
      m.data.contentType === "text/plain"
        ? Buffer.from(m.data.content, "base64").toString()
        : `${Buffer.from(m.data.content, "base64").length} bytes`,
    ]);

/** Record a call and return `result` (or throw when `result` is an Error). */
const recorder =
  (name, result) =>
  async (...args) => {
    calls.push([name, ...args]);
    if (result instanceof Error) throw result;
    return typeof result === "function" ? result(...args) : result;
  };

/** A fake element; `state` holds what it reports and can change between calls. */
const element = (selector, state = {}, fail = []) => {
  const el = { selector, elementId: `id-${selector}` };
  const cmd = (name, result) =>
    recorder(`${selector}.${name}`, fail.includes(name) ? new Error(`${name} failed`) : result);
  Object.assign(el, {
    click: cmd("click", () => {
      if ("checked" in state) state.checked = !state.checked;
    }),
    doubleClick: cmd("doubleClick"),
    setValue: cmd("setValue"),
    clearValue: cmd("clearValue"),
    addValue: cmd("addValue"),
    selectByAttribute: cmd("selectByAttribute"),
    moveTo: cmd("moveTo"),
    scrollIntoView: cmd("scrollIntoView"),
    longPress: cmd("longPress"),
    waitForEnabled: cmd("waitForEnabled"),
    // Times out (with WebdriverIO's timeoutMsg) only when the test set `displayed` explicitly;
    // `waitError` stands in for a non-timeout failure such as a lost session.
    waitForDisplayed: cmd("waitForDisplayed", (opts = {}) => {
      if (state.waitError) throw new Error(state.waitError);
      if (!("displayed" in state)) return;
      const shown = typeof state.displayed === "function" ? state.displayed() : state.displayed;
      if (opts.reverse ? shown : !shown) throw new Error(opts.timeoutMsg ?? "wait timed out");
    }),
    getText: cmd("getText", () => state.text ?? ""),
    getValue: cmd("getValue", () => state.value ?? ""),
    isDisplayed: cmd("isDisplayed", () => state.displayed ?? true),
    isEnabled: cmd("isEnabled", () => state.enabled ?? true),
    isSelected: cmd("isSelected", () => Boolean(state.checked)),
    getAttribute: cmd("getAttribute", (name) => {
      if (name === "checked") return String(Boolean(state.checked));
      if (name === "value") return state.iosSwitch ? (state.checked ? "1" : "0") : null;
      return null;
    }),
  });
  // The password-field check (Android `password`, iOS / web `type`) is not recorded in `calls`,
  // so the other tests' call lists stay as they are.
  const recorded = el.getAttribute;
  el.waitForExist = async () => {};
  el.getAttribute = async (name) =>
    name === "password" || name === "type" ? (state[name] ?? null) : recorded(name);
  return el;
};

/** A fake session: `native` / `platform` pick the branch; `$` returns the option element. */
function session({
  native = true,
  platform = "Android",
  screenshotFails = false,
  keyboard = false,
  alert, // text of an open alert; undefined = none
  contexts = ["NATIVE_APP"],
} = {}) {
  const option = element("option");
  let orientation = "PORTRAIT";
  _setGlobal("browser", {
    isKeyboardShown: recorder("isKeyboardShown", keyboard),
    hideKeyboard: recorder("hideKeyboard"),
    swipe: recorder("swipe"),
    setOrientation: recorder("setOrientation", (o) => (orientation = o)),
    getOrientation: async () => orientation,
    getContexts: recorder("getContexts", contexts),
    switchContext: recorder("switchContext"),
    getAlertText: async () => {
      if (alert === undefined) throw new Error("no such alert");
      return alert;
    },
    acceptAlert: recorder("acceptAlert"),
    dismissAlert: recorder("dismissAlert"),
    capabilities: { platformName: platform },
    isMobile: true,
    isNativeContext: native,
    takeScreenshot: recorder(
      "takeScreenshot",
      screenshotFails ? new Error("no screen") : Buffer.from("png").toString("base64"),
    ),
    keys: recorder("keys"),
    execute: recorder("execute", (script) =>
      String(script).includes("requestAnimationFrame") ? "1" : undefined,
    ),
    async waitUntil(condition, { timeoutMsg } = {}) {
      for (let i = 0; i < 5; i++) if (await condition()) return true;
      throw new Error(timeoutMsg);
    },
  });
  _setGlobal("$", (selector) => {
    calls.push(["$", selector]);
    return option;
  });
}

beforeEach(() => {
  calls = [];
  allure = new MessageHolderTestRuntime();
  setGlobalTestRuntime(allure);
  session();
});

test("actions call the element command inside a named step", async () => {
  const el = element("~save");
  await UICommands.genericClick(el, "Click save");
  await UICommands.genericClearValue(el, "Clear name");
  await UICommands.genericMoveTo(el);
  await UICommands.genericKeyPress(["Control", "a"], "Select all");
  assert.deepEqual(calls, [
    ["~save.click"],
    ["~save.clearValue"],
    ["~save.moveTo"],
    ["keys", ["Control", "a"]],
  ]);
  assert.deepEqual(steps(), [
    "Click - Click save (~save)",
    "Clear Value - Clear name (~save)",
    "Move To (~save)",
    "Key Press - Select all | Input: Control+a",
  ]);
});

test("a $() result that is still a promise is awaited first", async () => {
  const el = element("~save");
  const pending = Object.assign(Promise.resolve(el), { selector: "~save" });
  await UICommands.genericClick(pending, "Click save");
  assert.deepEqual(calls, [["~save.click"]]);
  assert.deepEqual(steps(), ["Click - Click save (~save)"]);
});

test("a $() result whose selector is still a promise is named by the selector, not [object Promise]", async () => {
  // WebdriverIO 9: `$("~save").selector` is a Promise until the element is awaited.
  const el = element("~save");
  const pending = Object.assign(Promise.resolve(el), { selector: Promise.resolve("~save") });
  await UICommands.genericClick(pending, "Click save");
  assert.deepEqual(steps(), ["Click - Click save (~save)"]);
  assert.deepEqual(attachments(), [["Locator", "~save"]]);
});

test("setValue shows the value, or a mask when sensitive; the field gets the real value", async () => {
  const user = element("~username");
  await UICommands.genericSetValue(user, "jane", "Fill username");
  await UICommands.genericSetValue(user, "S3cret!", "Fill it", { sensitive: true });
  assert.deepEqual(calls, [
    ["~username.setValue", "jane"],
    ["~username.setValue", "S3cret!"],
  ]);
  assert.deepEqual(steps(), [
    "Set Value - Fill username (~username) | Input: jane",
    "Set Value - Fill it (~username) | Input: ******",
  ]);
  assert.ok(!JSON.stringify(allure.messages()).includes("S3cret!"));
});

test("setValue masks without being asked: a name that says secret, or a password field", async () => {
  const byName = element("~login_password");
  await UICommands.genericSetValue(byName, "S3cret-1", "Fill it");
  await UICommands.genericSetValue(element("~code"), "S3cret-2", "Enter the OTP");
  await UICommands.genericSetValue(element("~field", { password: "true" }), "S3cret-3", "Fill");
  session({ platform: "iOS" });
  const secure = element("~field", { type: "XCUIElementTypeSecureTextField" });
  await UICommands.genericSetValue(secure, "S3cret-4", "Fill");
  session({ native: false });
  await UICommands.genericTypeSequentially(element("#pw", { type: "password" }), "S3cret-5");
  assert.deepEqual(steps(), [
    "Set Value - Fill it (~login_password) | Input: ******",
    "Set Value - Enter the OTP (~code) | Input: ******",
    "Set Value - Fill (~field) | Input: ******",
    "Set Value - Fill (~field) | Input: ******",
    "Type Sequentially (#pw) | Input: ******",
  ]);
  assert.ok(!/S3cret-\d/.test(JSON.stringify(allure.messages())));
});

test("the selector is attached as Locator before the action, so a failed action names it", async () => {
  await assert.rejects(
    UICommands.genericClick(element("~save", {}, ["click"]), "Click save"),
    /click failed/,
  );
  assert.deepEqual(attachments()[0], ["Locator", "~save"]);
  // A target that is not an element (a web view's title) is not a locator.
  session({ contexts: ["NATIVE_APP", "WEBVIEW_1"] });
  allure = new MessageHolderTestRuntime();
  setGlobalTestRuntime(allure);
  await UICommands.genericSwitchToWebView({ title: "Help" });
  assert.deepEqual(attachments(), []);
});

test("a failing command attaches Called from: this file's line that called it", async () => {
  await assert.rejects(UICommands.genericClick(element("~save", {}, ["click"])), /click failed/);
  const calledFrom = attachments().find(([name]) => name === "Called from");
  assert.ok(calledFrom, "no Called from attachment");
  assert.match(calledFrom[1].split("\n")[0], /test\/uiCommands\.test\.mjs:\d+:\d+/);
  assert.doesNotMatch(calledFrom[1], /dist\/index\.js|node_modules/);
});

test("reads return what the element reports and attach it as Output", async () => {
  const el = element("~toast", {
    text: " SuccessContact created. ",
    value: "jane",
    enabled: false,
  });
  assert.equal(await UICommands.genericGetText(el, "Read toast"), " SuccessContact created. ");
  assert.equal(await UICommands.genericGetValue(el), "jane");
  assert.equal(await UICommands.genericIsDisplayed(el), true);
  assert.equal(await UICommands.genericIsEnabled(el), false);
  assert.deepEqual(
    attachments().filter(([name]) => name === "Output"),
    [
      ["Output", " SuccessContact created. "],
      ["Output", "jane"],
      ["Output", "true"],
      ["Output", "false"],
    ],
  );
});

test("a read whose name says it is a secret attaches a masked Output", async () => {
  const el = element("~otp_code", { text: "482913" });
  assert.equal(await UICommands.genericGetText(el, "Read the OTP"), "482913");
  assert.deepEqual(
    attachments().filter(([name]) => name === "Output"),
    [["Output", "******"]],
  );
});

test("waits pass the timeout through (runner default when omitted) and wait for hidden in reverse", async () => {
  const el = element("~form");
  await UICommands.genericWaitForDisplayed(el, 10000, "Wait for form");
  await UICommands.genericWaitForDisplayed(el);
  await UICommands.genericWaitForHidden(el, 5000, "Spinner gone");
  assert.deepEqual(calls, [
    ["~form.waitForDisplayed", { timeout: 10000 }],
    ["~form.waitForDisplayed", { timeout: undefined }],
    ["~form.waitForDisplayed", { timeout: 5000, reverse: true }],
  ]);
  assert.deepEqual(steps(), [
    "Wait For Displayed (10000ms) - Wait for form (~form)",
    "Wait For Displayed (~form)",
    "Wait For Hidden (5000ms) - Spinner gone (~form)",
  ]);
});

test("a failing command rethrows the original error and attaches a failure screenshot", async () => {
  const el = element("~save", {}, ["click"]);
  await assert.rejects(UICommands.genericClick(el, "Click save"), /click failed/);
  const [locator, calledFrom, [name, content], ...rest] = attachments();
  assert.deepEqual(locator, ["Locator", "~save"]);
  assert.equal(calledFrom[0], "Called from");
  assert.match(name, /^Failure Screenshot - Click - /);
  assert.equal(content, "3 bytes");
  assert.deepEqual(rest, []);
});

test("a failing screenshot never hides the command's own error", async () => {
  session({ screenshotFails: true });
  const el = element("~save", {}, ["click"]);
  await assert.rejects(UICommands.genericClick(el), /click failed/);
});

test("double click: native gesture per platform, mouse double-click in a web view", async () => {
  const el = element("~row");
  await UICommands.genericDoubleClick(el);
  session({ platform: "iOS" });
  await UICommands.genericDoubleClick(el);
  session({ native: false });
  await UICommands.genericDoubleClick(el);
  assert.deepEqual(calls, [
    ["execute", "mobile: doubleClickGesture", { elementId: "id-~row" }],
    ["execute", "mobile: doubleTap", { elementId: "id-~row" }],
    ["~row.doubleClick"],
  ]);
});

test("select by value: <select> in a web view, picker wheel on iOS, a clear error on Android", async () => {
  const el = element("~country");
  session({ native: false });
  await UICommands.genericSelectByValue(el, "IN", "Pick country");
  session({ platform: "iOS" });
  await UICommands.genericSelectByValue(el, "India");
  session({ platform: "Android" });
  await assert.rejects(UICommands.genericSelectByValue(el, "IN"), /genericSelectCustomDropdown/);
  assert.deepEqual(calls.slice(0, 2), [
    ["~country.selectByAttribute", "value", "IN"],
    ["~country.setValue", "India"],
  ]);
});

test("custom dropdown: opens it, waits for the exact-text option, picks it", async () => {
  const el = element("~role");
  await UICommands.genericSelectCustomDropdown(el, 'Site "Admin"', "Pick role");
  assert.deepEqual(calls, [
    ["~role.click"],
    ["$", 'android=new UiSelector().text("Site \\"Admin\\"")'],
    ["option.waitForDisplayed", { timeoutMsg: 'Dropdown option "Site "Admin"" did not appear' }],
    ["option.click"],
  ]);
  assert.deepEqual(steps(), ['Select Custom Dropdown - Pick role (~role) | Input: Site "Admin"']);
});

test("custom dropdown option selector on iOS and in a web view", async () => {
  const el = element("~role");
  session({ platform: "iOS" });
  await UICommands.genericSelectCustomDropdown(el, "Site Admin");
  session({ native: false });
  await UICommands.genericSelectCustomDropdown(el, "Site Admin");
  await UICommands.genericSelectCustomDropdown(el, `Bob's "team"`);
  assert.deepEqual(
    calls.filter(([c]) => c === "$").map(([, s]) => s),
    [
      '-ios predicate string:label == "Site Admin"',
      '//*[normalize-space(text())="Site Admin"]',
      `//*[normalize-space(text())=concat("Bob's ", '"', "team", '"', "")]`,
    ],
  );
});

test("checkbox: clicks only when needed, reads Android `checked`, iOS switch value, web selected", async () => {
  const off = { checked: false };
  const box = element("~agree", off);
  await UICommands.genericSelectCheckbox(box, "Agree");
  assert.equal(off.checked, true);
  await UICommands.genericSelectCheckbox(box, "Agree (already on)");
  assert.equal(calls.filter(([c]) => c === "~agree.click").length, 1);
  assert.equal(await UICommands.genericIsSelected(box), true);
  assert.ok(calls.some(([c, a]) => c === "~agree.getAttribute" && a === "checked"));

  session({ platform: "iOS" });
  const iosSwitch = element("~notify", { checked: true, iosSwitch: true });
  await UICommands.genericDeselectCheckbox(iosSwitch);
  assert.equal(await UICommands.genericIsSelected(iosSwitch), false);

  session({ native: false });
  calls = [];
  const webBox = element("#terms", { checked: false });
  await UICommands.genericSelectCheckbox(webBox);
  assert.ok(calls.some(([c]) => c === "#terms.isSelected"));
  assert.ok(!calls.some(([c]) => c === "#terms.getAttribute"));
});

test("checkbox: throws when the click doesn't change the state", async () => {
  const stuck = element("~agree", {}); // no `checked` key: the click never toggles it
  await assert.rejects(UICommands.genericSelectCheckbox(stuck, "Agree"), /still unchecked/);
});

test("genericScreenshot attaches a test screenshot and throws if it can't take one", async () => {
  await UICommands.genericScreenshot("Form filled");
  assert.match(attachments()[0][0], /^Test Screenshot - Form filled - /);
  session({ screenshotFails: true });
  await assert.rejects(UICommands.genericScreenshot("Again"), /no screen/);
});

const cwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "uicommands-"));
after(() => {
  process.chdir(cwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("captureGenericScreenshot saves under screenshots/<date>/, attaches, returns the path", async () => {
  process.chdir(tmp);
  const file = await captureGenericScreenshot("Contact form/PreSave", 0.5);
  assert.ok(file.startsWith(path.join(tmp, "screenshots")));
  assert.match(path.basename(file), /^Contact_form_PreSave_\d{8}_\d{6}\.png$/);
  assert.equal(fs.readFileSync(file).toString(), "png");
  assert.ok(attachments().some(([name]) => name === "Screenshot: Contact form/PreSave"));
  // Native: no zoom script runs.
  assert.ok(!calls.some(([c]) => c === "execute"));
});

test("captureGenericScreenshot zooms a web view for the shot and restores it", async () => {
  process.chdir(tmp);
  session({ native: false });
  await UICommands.captureGenericScreenshot("Report", 0.5);
  const executes = calls.filter(([c]) => c === "execute");
  assert.equal(executes.length, 2);
  assert.equal(executes[0][2], 0.5);
  assert.deepEqual(executes[1].slice(2), ["1"]);
});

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
  calls = [];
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
  calls = [];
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

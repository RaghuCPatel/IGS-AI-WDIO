// Runs the built UICommands against a fake browser and fake elements (no device, no Appium), with
// a recording Allure runtime: every command's element call and step name, outputs attached, the
// failure screenshot, value masking, and the native / web-view branches (double-tap, select by
// value, custom dropdown selector, checkbox state, screenshot zoom).
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";

import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";

import { captureGenericScreenshot, UICommands } from "../dist/index.js";

import {
  allure,
  calls,
  steps,
  attachments,
  element,
  session,
  setCalls,
  setAllure,
} from "./uiCommandsFakes.mjs";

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
  setAllure(new MessageHolderTestRuntime());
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
  setCalls([]);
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
  // macOS reports the working folder resolved (/var → /private/var), so compare resolved.
  assert.ok(file.startsWith(path.join(fs.realpathSync(tmp), "screenshots")));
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

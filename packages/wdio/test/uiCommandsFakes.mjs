// The fake browser and elements the UICommands tests run against (uiCommands.test.mjs,
// uiCommands.gestures.test.mjs), with a recording Allure runtime reset before each test. Moved out
// of uiCommands.test.mjs for its size (IGS review AR-165, AR165-029), unchanged apart from the
// two setters below (a test file cannot assign an imported binding).
import { beforeEach } from "node:test";

import { _setGlobal } from "@wdio/globals";
import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";

export let allure; // recording Allure runtime, fresh per test
export let calls; // [command, ...args] for every element / browser call
/** Replace the recorded calls (a test that starts counting afresh). */
export const setCalls = (value) => {
  calls = value;
};
/** Replace the recording Allure runtime (a test that installs its own). */
export const setAllure = (value) => {
  allure = value;
};

/** Step names started so far. */
export const steps = () =>
  allure
    .messages()
    .filter((m) => m.type === "step_start")
    .map((m) => m.data.name);
/** Attachments so far: name → decoded content (images as their byte length). */
export const attachments = () =>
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
export const recorder =
  (name, result) =>
  async (...args) => {
    calls.push([name, ...args]);
    if (result instanceof Error) throw result;
    return typeof result === "function" ? result(...args) : result;
  };

/** A fake element; `state` holds what it reports and can change between calls. */
export const element = (selector, state = {}, fail = []) => {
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
export function session({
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

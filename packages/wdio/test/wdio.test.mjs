// Runs the built helpers against a fake WebdriverIO browser (no device, no Appium): the platform
// switch, every resetApp path, and the Allure screenshot attachment.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { test } from "node:test";

import { _setGlobal } from "@wdio/globals";

import { getPlatform, resetApp, ScreenshotManager } from "../dist/index.js";

/** A fake browser that records every call; `fail` names commands that throw. */
const fakeBrowser = (platformName, extraCaps = {}, fail = []) => {
  const calls = [];
  const record =
    (name) =>
    async (...args) => {
      calls.push([name, ...args]);
      if (fail.includes(name)) throw new Error(`${name} failed`);
    };
  const browser = {
    capabilities: { platformName, ...extraCaps },
    pause: record("pause"),
    execute: record("execute"),
    terminateApp: record("terminateApp"),
    activateApp: record("activateApp"),
  };
  _setGlobal("browser", browser);
  return calls;
};
const names = (calls) =>
  calls.filter(([n]) => n !== "pause").map(([n, a]) => (n === "execute" ? a : n));

test("getPlatform: iOS in any casing, everything else is android", () => {
  fakeBrowser("iOS");
  assert.equal(getPlatform(), "ios");
  fakeBrowser("Android");
  assert.equal(getPlatform(), "android");
  fakeBrowser(undefined);
  assert.equal(getPlatform(), "android");
});

test("resetApp android: clearApp, then activateApp", async () => {
  const calls = fakeBrowser("Android");
  await resetApp("com.example.app");
  assert.deepEqual(names(calls), ["mobile: clearApp", "activateApp"]);
  assert.deepEqual(calls[0], ["execute", "mobile: clearApp", { appId: "com.example.app" }]);
});

test("resetApp iOS cloud: terminate (ignored if not running), then activate", async () => {
  const calls = fakeBrowser("iOS", {}, ["terminateApp"]);
  await resetApp("com.example.app", { cloud: true });
  assert.deepEqual(names(calls), ["terminateApp", "activateApp"]);
});

test("resetApp iOS local: needs iosAppPath, and fails before touching the device", async () => {
  const calls = fakeBrowser("iOS");
  await assert.rejects(resetApp("com.example.app"), /iosAppPath is required/);
  assert.deepEqual(calls, []);
});

test("ScreenshotManager: attaches without a reporter running", () => {
  assert.doesNotThrow(() =>
    ScreenshotManager.attachFailureScreenshot(Buffer.from("png").toString("base64"), "t"),
  );
});

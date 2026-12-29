// Runs the built helpers against a fake WebdriverIO browser (no device, no Appium): the platform
// switch, every resetApp path, and the Allure screenshot attachment.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { test } from "node:test";

import { _setGlobal } from "@wdio/globals";

import { APP_STATE, getPlatform, resetApp, ScreenshotManager } from "../dist/index.js";

/**
 * A fake browser that records every call; `fail` names commands that throw. It keeps the app's
 * state as Appium reports it (`queryAppState`): each command moves it, and `lag` reads still
 * return the old state after a move (a slow device). `noState`: the driver cannot report it.
 */
const fakeBrowser = (
  platformName,
  extraCaps = {},
  fail = [],
  { lag = 0, noState = false, stuck = null } = {},
) => {
  const calls = [];
  let state = 4; // running in the foreground
  let shown = state;
  let behind = 0;
  const move = (to) => {
    state = to;
    behind = lag;
  };
  const effect = { "mobile: clearApp": 1, "mobile: removeApp": 0, "mobile: launchApp": 4 };
  const browser = {
    capabilities: { platformName, ...extraCaps },
    pause: async (...a) => calls.push(["pause", ...a]),
    execute: async (script, ...a) => {
      calls.push(["execute", script, ...a]);
      if (fail.includes(script)) throw new Error(`${script} failed`);
      if (script in effect) move(effect[script]);
    },
    terminateApp: async (...a) => {
      calls.push(["terminateApp", ...a]);
      if (fail.includes("terminateApp")) throw new Error("terminateApp failed");
      move(1);
    },
    activateApp: async (...a) => {
      calls.push(["activateApp", ...a]);
      move(stuck ?? 4);
    },
    queryAppState: async (...a) => {
      calls.push(["queryAppState", ...a]);
      if (noState) throw new Error("unknown command queryAppState");
      if (behind > 0) behind--;
      else shown = state;
      return shown;
    },
    // As WebdriverIO's: polls until true, else throws timeoutMsg (here: after 50 reads).
    waitUntil: async (condition, { timeoutMsg } = {}) => {
      for (let i = 0; i < 50; i++) if (await condition()) return true;
      throw new Error(timeoutMsg ?? "waitUntil timed out");
    },
  };
  _setGlobal("browser", browser);
  return calls;
};
const names = (calls) =>
  calls
    .filter(([n]) => n !== "pause" && n !== "queryAppState")
    .map(([n, a]) => (n === "execute" ? a : n));
const reads = (calls) => calls.filter(([n]) => n === "queryAppState").length;
const pauses = (calls) => calls.filter(([n]) => n === "pause").length;

test("getPlatform: iOS in any casing, everything else is android", () => {
  fakeBrowser("iOS");
  assert.equal(getPlatform(), "ios");
  fakeBrowser("Android");
  assert.equal(getPlatform(), "android");
  fakeBrowser(undefined);
  assert.equal(getPlatform(), "android");
});

test("resetApp android: clearApp, then activateApp; waits on the app state, never a fixed pause", async () => {
  const calls = fakeBrowser("Android");
  await resetApp("com.example.app");
  assert.deepEqual(names(calls), ["mobile: clearApp", "activateApp"]);
  assert.deepEqual(calls[0], ["execute", "mobile: clearApp", { appId: "com.example.app" }]);
  assert.equal(pauses(calls), 0);
  assert.ok(reads(calls) >= 2, "read the state after clearApp and after activateApp");
  assert.ok(
    calls.some(
      ([n, a, b]) => n === "queryAppState" && a === "com.example.app" && b === "com.example.app",
    ),
    "queryAppState gets the id as appId (Android) and bundleId (iOS)",
  );
});

test("resetApp iOS cloud: terminate (ignored if not running), then activate", async () => {
  const calls = fakeBrowser("iOS", {}, ["terminateApp"]);
  await resetApp("com.example.app", { cloud: true });
  assert.deepEqual(names(calls), ["terminateApp", "activateApp"]);
  assert.equal(pauses(calls), 0);
});

test("resetApp waits for a slow device: it keeps reading until the state arrives", async () => {
  const calls = fakeBrowser("iOS", {}, [], { lag: 3 });
  await resetApp("com.example.app", { cloud: true });
  assert.deepEqual(names(calls), ["terminateApp", "activateApp"]);
  assert.ok(reads(calls) >= 8, `read the state until it moved (${reads(calls)} reads)`);
});

test("resetApp: the app's ready signal runs after it is in the foreground", async () => {
  const calls = fakeBrowser("Android");
  const order = [];
  await resetApp("com.example.app", {
    ready: async () => {
      order.push(names(calls).at(-1));
    },
  });
  assert.deepEqual(order, ["activateApp"]);
  await assert.rejects(
    resetApp("com.example.app", {
      ready: async () => {
        throw new Error("sign-in screen not shown");
      },
    }),
    /sign-in screen not shown/,
  );
});

test("resetApp: an app that never reaches the foreground fails with a clear message", async () => {
  fakeBrowser("Android", {}, [], { stuck: 3 });
  await assert.rejects(resetApp("com.example.app"), /com\.example\.app was not in the foreground/);
});

test("resetApp: a driver that cannot report the app state does not fail the reset", async () => {
  const calls = fakeBrowser("Android", {}, [], { noState: true });
  await resetApp("com.example.app");
  assert.deepEqual(names(calls), ["mobile: clearApp", "activateApp"]);
  assert.equal(pauses(calls), 0);
});

test("resetApp iOS local: needs iosAppPath, and fails before touching the device", async () => {
  const calls = fakeBrowser("iOS");
  await assert.rejects(resetApp("com.example.app"), /iosAppPath is required/);
  assert.deepEqual(calls, []);
});

test("APP_STATE names Appium's states", () => {
  assert.deepEqual(APP_STATE, {
    NOT_INSTALLED: 0,
    NOT_RUNNING: 1,
    BACKGROUND_SUSPENDED: 2,
    BACKGROUND: 3,
    FOREGROUND: 4,
  });
});

test("ScreenshotManager: attaches without a reporter running", () => {
  assert.doesNotThrow(() =>
    ScreenshotManager.attachFailureScreenshot(Buffer.from("png").toString("base64"), "t"),
  );
});

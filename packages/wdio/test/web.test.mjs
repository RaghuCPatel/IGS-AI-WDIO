// Web (desktop browser) support: the page commands, the device-only guard, isWebSession, and
// createWebWdioConfig. A fake browser and fake elements, no real browser.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";

import { _setGlobal } from "@wdio/globals";
import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";

import {
  browserCapabilities,
  createWebWdioConfig,
  isWebSession,
  parseBrowsers,
  parseHeadless,
  UICommands,
} from "../dist/index.js";

let allure;
let calls;

const steps = () =>
  allure
    .messages()
    .filter((m) => m.type === "step_start")
    .map((m) => m.data.name);

const recorder =
  (name, result) =>
  async (...args) => {
    calls.push([name, ...args]);
    return typeof result === "function" ? result(...args) : result;
  };

const element = (selector, attrs = {}) => ({
  selector,
  elementId: `id-${selector}`,
  setValue: recorder(`${selector}.setValue`),
  selectByVisibleText: recorder(`${selector}.selectByVisibleText`),
  dragAndDrop: recorder(`${selector}.dragAndDrop`),
  longPress: recorder(`${selector}.longPress`),
  waitForExist: async () => {},
  getAttribute: recorder(`${selector}.getAttribute`, (name) => attrs[name] ?? null),
});

/** A desktop browser session: `windows` are [handle, title, url]; the first is current. */
function desktop({ windows = [["w1", "Home", "https://app.test/home"]] } = {}) {
  let current = windows[0];
  _setGlobal("browser", {
    isMobile: false,
    isNativeContext: false,
    capabilities: { browserName: "chrome", platformName: "windows" },
    url: recorder("url"),
    refresh: recorder("refresh"),
    getUrl: async () => current[2],
    getTitle: async () => current[1],
    getWindowHandles: async () => windows.map((w) => w[0]),
    switchToWindow: async (handle) => {
      calls.push(["switchToWindow", handle]);
      current = windows.find((w) => w[0] === handle);
    },
    switchFrame: recorder("switchFrame"),
    swipe: recorder("swipe"),
    isKeyboardShown: recorder("isKeyboardShown", false),
    takeScreenshot: async () => Buffer.from("png").toString("base64"),
    async waitUntil(condition, { timeoutMsg } = {}) {
      for (let i = 0; i < 3; i++) if (await condition()) return true;
      throw new Error(timeoutMsg);
    },
  });
}

beforeEach(() => {
  calls = [];
  allure = new MessageHolderTestRuntime();
  setGlobalTestRuntime(allure);
  desktop();
});

test("isWebSession is true in a desktop browser, false on a device", () => {
  assert.equal(isWebSession(), true);
  _setGlobal("browser", { isMobile: true, capabilities: { platformName: "Android" } });
  assert.equal(isWebSession(), false);
});

test("open URL, refresh, read URL and title, each in a named step", async () => {
  await UICommands.genericOpenUrl("/login", "Open the login page");
  await UICommands.genericRefresh("Reload");
  assert.equal(await UICommands.genericGetUrl("Read URL"), "https://app.test/home");
  assert.equal(await UICommands.genericGetTitle(), "Home");
  assert.deepEqual(calls, [["url", "/login"], ["refresh"]]);
  assert.deepEqual(steps(), [
    "Open URL - Open the login page | Input: /login",
    "Refresh - Reload",
    "Get URL - Read URL",
    "Get Title",
  ]);
});

test("attribute, select by visible text, drag and drop", async () => {
  const link = element("a.help", { href: "/help" });
  assert.equal(await UICommands.genericGetAttribute(link, "href"), "/help");
  assert.equal(await UICommands.genericGetAttribute(link, "target"), null);
  const select = element("#country");
  await UICommands.genericSelectByVisibleText(select, "India", "Pick country");
  const card = element("#card");
  const lane = element("#done");
  await UICommands.genericDragAndDrop(card, lane, "Move card");
  assert.deepEqual(calls, [
    ["a.help.getAttribute", "href"],
    ["a.help.getAttribute", "target"],
    ["#country.selectByVisibleText", "India"],
    ["#card.dragAndDrop", lane],
  ]);
  assert.ok(steps().includes("Drag And Drop - Move card (#card) | Input: #done"));
});

test("upload sets the absolute path; a missing file throws before the browser is touched", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "upload-"));
  const file = path.join(dir, "report.pdf");
  fs.writeFileSync(file, "x");
  const input = element("input[type=file]");
  await UICommands.genericUploadFile(input, file, "Attach report");
  assert.deepEqual(calls, [["input[type=file].setValue", path.resolve(file)]]);
  calls = [];
  await assert.rejects(
    UICommands.genericUploadFile(input, path.join(dir, "missing.pdf")),
    /genericUploadFile: no file at/,
  );
  assert.deepEqual(calls, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("switch to window by title or URL; no match throws; neither given throws", async () => {
  desktop({
    windows: [
      ["w1", "Home", "https://app.test/home"],
      ["w2", "Help Centre", "https://help.test/start"],
    ],
  });
  await UICommands.genericSwitchToWindow({ title: "Help Centre" });
  assert.equal(await UICommands.genericGetUrl(), "https://help.test/start");
  await UICommands.genericSwitchToWindow({ url: /app\.test/ });
  assert.equal(await UICommands.genericGetTitle(), "Home");
  await assert.rejects(
    UICommands.genericSwitchToWindow({ title: "Nope", timeout: 50 }),
    /No window matching title Nope/,
  );
  await assert.rejects(UICommands.genericSwitchToWindow({}), /give a title or a url/);
});

test("frames: into the iframe element, back to the main document", async () => {
  const frame = element("#editor-frame");
  await UICommands.genericSwitchToFrame(frame, "Into editor");
  await UICommands.genericSwitchToMainDocument();
  assert.deepEqual(calls, [
    ["switchFrame", frame],
    ["switchFrame", null],
  ]);
});

test("device-only commands throw a clear error in a desktop browser", async () => {
  const el = element("#x");
  for (const run of [
    () => UICommands.genericHideKeyboard(),
    () => UICommands.genericSwipe("up"),
    () => UICommands.genericLongPress(el),
    () => UICommands.genericSetOrientation("LANDSCAPE"),
    () => UICommands.genericBackgroundApp(3),
    () => UICommands.genericSwitchToWebView(),
    () => UICommands.genericSwitchToNative(),
  ]) {
    await assert.rejects(run(), /needs a mobile device session \(Appium\)/);
  }
  assert.deepEqual(calls, []);
});

// ─── createWebWdioConfig ─────────────────────────────────────────────────────

function repo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "web-config-"));
  for (const name of ["a", "b"]) {
    const file = path.join(root, "apps", "W", "test", "specs", `${name}.spec.ts`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `it("[T1] x", async () => {});\n`);
  }
  return root;
}

const options = (rootDir) => ({
  rootDir,
  specs: "apps/**/test/specs/**/*.spec.ts",
  baseUrl: "https://app.test",
  timeouts: { test: 60000, waitfor: 10000, pageLoad: 30000 },
  window: { width: 1440, height: 900 },
});

test("web config: defaults to one headed Chrome, the base URL and every spec", () => {
  const root = repo();
  const cfg = createWebWdioConfig(options(root), { env: {}, argv: [], cwd: root });
  assert.equal(cfg.baseUrl, "https://app.test");
  assert.equal(cfg.capabilities.length, 1);
  assert.equal(cfg.capabilities[0].browserName, "chrome");
  assert.deepEqual(cfg.capabilities[0]["goog:chromeOptions"].args, ["--window-size=1440,900"]);
  assert.equal(cfg.maxInstances, 1);
  assert.equal(cfg.specs.length, 2);
  assert.equal(cfg.waitforTimeout, 10000);
  assert.deepEqual(cfg.capabilities[0].timeouts, { pageLoad: 30000 });
  assert.equal(cfg.mochaOpts.grep, undefined);
  assert.equal(cfg.hostname, undefined); // no Appium server
  fs.rmSync(root, { recursive: true, force: true });
});

test("web config: BROWSER list, HEADLESS, WORKERS, TC_SPEC, TC_GREP, Zephyr", () => {
  const root = repo();
  const cfg = createWebWdioConfig(options(root), {
    env: {
      BROWSER: "chrome, firefox",
      HEADLESS: "true",
      WORKERS: "2",
      TC_SPEC: "apps/W/test/specs/a.spec.ts",
      TC_GREP: "[T1]",
      ZEPHYR_ENABLED: "true",
    },
    argv: [],
    cwd: root,
  });
  assert.deepEqual(
    cfg.capabilities.map((c) => c.browserName),
    ["chrome", "firefox"],
  );
  assert.deepEqual(cfg.capabilities[0]["goog:chromeOptions"].args, [
    "--headless=new",
    "--window-size=1440,900",
  ]);
  assert.deepEqual(cfg.capabilities[1]["moz:firefoxOptions"].args, [
    "-headless",
    "-width=1440",
    "-height=900",
  ]);
  assert.equal(cfg.capabilities[0]["wdio:maxInstances"], 2);
  assert.equal(cfg.maxInstances, 4);
  assert.deepEqual(cfg.specs, [path.resolve(root, "apps/W/test/specs/a.spec.ts")]);
  assert.equal(cfg.mochaOpts.grep, "\\[T1\\]");
  assert.equal(cfg.reporters.length, 3);
  fs.rmSync(root, { recursive: true, force: true });
});

test("web config: required options, bad URL, cloud and bad switches throw", () => {
  const root = repo();
  const ctx = { env: {}, argv: [], cwd: root };
  assert.throws(
    () => createWebWdioConfig({ ...options(root), baseUrl: "" }, ctx),
    /baseUrl required/,
  );
  assert.throws(
    () => createWebWdioConfig({ ...options(root), baseUrl: "app.test" }, ctx),
    /absolute http\(s\) URL/,
  );
  assert.throws(
    () => createWebWdioConfig(options(root), { ...ctx, env: { EXECUTION_ENV: "cloud" } }),
    /not supported for web runs yet/,
  );
  assert.throws(() => parseBrowsers("chrome,safari"), /BROWSER must be chrome, edge or firefox/);
  assert.throws(() => parseHeadless({ HEADLESS: "yes" }), /HEADLESS must be true or false/);
  assert.throws(
    () => createWebWdioConfig(options(root), { ...ctx, env: { WORKERS: "0" } }),
    /WORKERS must be/,
  );
  fs.rmSync(root, { recursive: true, force: true });
});

test("headless defaults to CI; edge uses ms:edgeOptions; extras merge over the defaults", () => {
  assert.equal(parseHeadless({ CI: "true" }), true);
  assert.equal(parseHeadless({}), false);
  assert.equal(parseHeadless({ CI: "true", HEADLESS: "false" }), false);
  const edge = browserCapabilities(
    "edge",
    false,
    { width: 800, height: 600 },
    {
      acceptInsecureCerts: true,
    },
  );
  assert.equal(edge.browserName, "MicrosoftEdge");
  assert.deepEqual(edge["ms:edgeOptions"].args, ["--window-size=800,600"]);
  assert.equal(edge.acceptInsecureCerts, true);
});

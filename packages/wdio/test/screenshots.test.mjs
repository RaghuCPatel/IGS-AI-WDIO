// Screenshot settings (wdio 0.10.0) against a fake browser and a recording Allure runtime: the
// date-time strip on every attached / saved screenshot, the global switch (setting and the
// UI_SCREENSHOTS override), and that failure screenshots are still taken when it is off.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";

import { _setGlobal } from "@wdio/globals";
import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";

import {
  assertVisible,
  configureScreenshots,
  ScreenshotManager,
  screenshotsEnabled,
  UICommands,
} from "../dist/index.js";
import { setOptions } from "expect-webdriverio";

setOptions({ wait: 200, interval: 20 });

const SETTINGS_KEY = Symbol.for("@igs/mobile-wdio/screenshotSettings");
const PNG = fs.readFileSync(
  new URL("../../core/test/fixtures/chrome-rgb-1000x600.png", import.meta.url),
);

let allure;
/** Attached images: [name, PNG height]. */
const images = () =>
  allure
    .messages()
    .filter((m) => m.type === "attachment_content" && m.data.contentType === "image/png")
    .map((m) => [m.data.name, Buffer.from(m.data.content, "base64").readUInt32BE(20)]);

beforeEach(() => {
  allure = new MessageHolderTestRuntime();
  setGlobalTestRuntime(allure);
  _setGlobal("browser", {
    isMobile: true,
    isNativeContext: true,
    capabilities: { platformName: "Android" },
    takeScreenshot: async () => PNG.toString("base64"),
  });
});
afterEach(() => {
  delete globalThis[SETTINGS_KEY];
  delete process.env.UI_SCREENSHOTS;
});

const visible = {
  selector: "~shown",
  parent: {},
  elementId: "e1",
  getElement() {
    return this;
  },
  isDisplayed: async () => true,
  waitForDisplayed: async () => true,
};
const hidden = { ...visible, selector: "~gone", isDisplayed: async () => false };
hidden.getElement = function () {
  return this;
};

test("screenshots carry the date-time strip below the screen by default", async () => {
  await UICommands.genericScreenshot("Home");
  const [[name, height]] = images();
  assert.match(name, /^Test Screenshot - Home/);
  assert.ok(height > 600, `height ${height}`);
});

test("screenshotTimestamp: false keeps the screenshot as taken", async () => {
  configureScreenshots({ screenshotTimestamp: false });
  ScreenshotManager.attachSuccessScreenshot(PNG.toString("base64"), "t");
  assert.equal(images()[0][1], 600);
});

test("switch off: success screenshots are skipped, a failure screenshot is still taken", async () => {
  configureScreenshots({ screenshots: false });
  assert.equal(screenshotsEnabled(), false);
  await UICommands.genericScreenshot("Home");
  assert.equal(await UICommands.captureGenericScreenshot("Home"), "");
  await assertVisible(visible, "Shown", true);
  ScreenshotManager.attachSuccessScreenshot(PNG.toString("base64"), "t");
  assert.deepEqual(images(), []);
  await assert.rejects(assertVisible(hidden, "Gone"));
  const shots = images();
  assert.equal(shots.length, 1);
  assert.match(shots[0][0], /^Failure Screenshot/);
  assert.ok(shots[0][1] > 600, "failure shot is stamped too");
});

test("UI_SCREENSHOTS overrides the setting", () => {
  configureScreenshots({ screenshots: false });
  process.env.UI_SCREENSHOTS = "true";
  assert.equal(screenshotsEnabled(), true);
  configureScreenshots({ screenshots: true });
  process.env.UI_SCREENSHOTS = "off";
  assert.equal(screenshotsEnabled(), false);
});

test("configureScreenshots rejects a non-boolean or unknown setting", () => {
  assert.throws(() => configureScreenshots({ screenshots: "yes" }), /must be true or false/);
  assert.throws(() => configureScreenshots({ desktop: true }), /unknown setting "desktop"/);
});

const cwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "screenshots-"));
after(() => {
  process.chdir(cwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("captureGenericScreenshot saves the stamped image", async () => {
  process.chdir(tmp);
  const file = await UICommands.captureGenericScreenshot("Saved");
  assert.ok(fs.readFileSync(file).readUInt32BE(20) > 600);
});

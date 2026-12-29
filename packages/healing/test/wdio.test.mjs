// Self-healing on mobile, against the built package and a fake session (no device, no Appium, no
// AI): the page-source reader and what it leaves out, ranking, the selectors a proposal builds,
// verification (exactly one displayed element), and UICommands healing — off by default, `suggest`
// records and still fails, `heal` retries with the verified replacement (never in CI), only a
// "not found" error heals, waits never heal, web views are skipped.
// Run: npm test -w @igs/mobile-healing
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { _setGlobal } from "@wdio/globals";
import { MessageHolderTestRuntime, setGlobalTestRuntime } from "allure-js-commons/sdk/runtime";

import {
  buildHealedSelector,
  collectHealingEvidence,
  configureSelfHealing,
  isMissingElementError,
  MAX_HEAL_CANDIDATES,
  parsePageSource,
  rankCandidates,
  resetSelfHealing,
  toCandidate,
  verifyHealedSelector,
} from "../dist/wdio/index.mjs";
import { UICommands } from "@igs/mobile-wdio";

const ANDROID_SOURCE = `<?xml version="1.0" encoding="UTF-8"?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <!-- a comment -->
  <android.widget.FrameLayout index="0" package="com.igs.capture" class="android.widget.FrameLayout" text="" resource-id="" content-desc="" clickable="false" enabled="true" displayed="true" bounds="[0,0][1080,2400]">
    <android.widget.TextView index="0" class="android.widget.TextView" text="Sites &amp; Studies 12345" resource-id="com.igs.capture:id/title" content-desc="" clickable="false" enabled="true" displayed="true" bounds="[40,100][600,160]" />
    <android.widget.EditText index="1" class="android.widget.EditText" text="jane@example.test" hint="Enter site name" resource-id="com.igs.capture:id/site_name" content-desc="" clickable="true" enabled="true" displayed="true" password="false" bounds="[40,200][1040,300]" />
    <android.widget.EditText index="2" class="android.widget.EditText" text="hunter2" hint="Password" resource-id="com.igs.capture:id/pw" content-desc="" clickable="true" enabled="true" displayed="true" password="true" bounds="[40,320][1040,420]" />
    <android.widget.Button index="3" class="android.widget.Button" text="Save" resource-id="com.igs.capture:id/save_btn" content-desc="Save site" clickable="true" enabled="true" displayed="true" checkable="false" bounds="[40,900][340,996]" />
    <android.widget.Button index="4" class="android.widget.Button" text="Hidden" resource-id="com.igs.capture:id/hidden" content-desc="" clickable="true" enabled="true" displayed="false" bounds="[0,0][1,1]" />
    <android.widget.CheckBox index="5" class="android.widget.CheckBox" text="Remember me" resource-id="" content-desc="" clickable="true" checkable="true" checked="true" enabled="true" displayed="true" bounds="[40,500][500,560]" />
  </android.widget.FrameLayout>
</hierarchy>`;

const IOS_SOURCE = `<?xml version="1.0" encoding="UTF-8"?>
<AppiumAUT>
  <XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Capture" label="Capture" enabled="true" visible="true" x="0" y="0" width="390" height="844">
    <XCUIElementTypeNavigationBar type="XCUIElementTypeNavigationBar" name="Study 12345" enabled="true" visible="true" x="0" y="47" width="390" height="44" />
    <XCUIElementTypeTextField type="XCUIElementTypeTextField" name="site_name_field" label="Site name" value="Alpha Clinic" placeholderValue="Enter site name" enabled="true" visible="true" x="20" y="120" width="350" height="44" />
    <XCUIElementTypeSecureTextField type="XCUIElementTypeSecureTextField" name="pw_field" label="Password" value="hunter2" enabled="true" visible="true" x="20" y="180" width="350" height="44" />
    <XCUIElementTypeButton type="XCUIElementTypeButton" name="save_button" label="Save" enabled="true" visible="true" x="20" y="700" width="350" height="48" />
    <XCUIElementTypeButton type="XCUIElementTypeButton" name="off_screen" label="Off" enabled="true" visible="false" x="0" y="0" width="1" height="1" />
    <XCUIElementTypeOther type="XCUIElementTypeOther" enabled="true" visible="true" x="0" y="0" width="390" height="844" />
  </XCUIElementTypeApplication>
</AppiumAUT>`;

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-heal-wdio-"));
const jsonLines = (file) =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];

let allure;
let calls; // [what, ...args]
let dir;
let backendCalls;
let screen; // what the fake session shows: { platform, native, source, elements }

/** A fake element. `missing` makes every command throw WebdriverIO's "not found" error. */
function element(selector, { missing = false, displayed = true, text = "", fail } = {}) {
  const wasntFound = () =>
    new Error(
      `Can't call click on element with selector "${selector}" because element wasn't found`,
    );
  const run =
    (name, result) =>
    async (...args) => {
      calls.push([`${selector}.${name}`, ...args]);
      if (missing) throw wasntFound();
      if (fail === name) throw new Error("element not interactable");
      return typeof result === "function" ? result(...args) : result;
    };
  return {
    selector,
    elementId: `id-${selector}`,
    click: run("click"),
    setValue: run("setValue"),
    getText: run("getText", () => text),
    getValue: run("getValue", () => ""),
    waitForDisplayed: async () => {
      calls.push([`${selector}.waitForDisplayed`]);
      if (!displayed) throw new Error("not displayed");
    },
    saveScreenshot: async (file) => fs.writeFileSync(file, "png"),
  };
}

/** The fake session: `elements` maps a selector to the elements `$$` finds for it. */
function session({
  platform = "Android",
  native = true,
  source = ANDROID_SOURCE,
  elements = {},
} = {}) {
  screen = { platform, native, source, elements };
  _setGlobal("browser", {
    capabilities: { platformName: platform },
    isMobile: true,
    isNativeContext: native,
    getPageSource: async () => {
      calls.push(["getPageSource"]);
      return screen.source;
    },
    getCurrentPackage: async () => "com.igs.capture",
    getCurrentActivity: async () => ".StudyListActivity",
    execute: async () => ({ bundleId: "com.igs.capture" }),
    $$: async (selector) => {
      calls.push(["$$", selector]);
      return screen.elements[selector] ?? [];
    },
    takeScreenshot: async () => Buffer.from("png").toString("base64"),
  });
}

/** A fake AI: replies in order; every request is kept. */
function backend(...replies) {
  return {
    name: "fake",
    model: "fake-model",
    async complete(request) {
      backendCalls.push(request);
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return { text: JSON.stringify(next), usage: { input_units: 100, output_units: 20 } };
    },
  };
}

const configure = (mode, ...replies) =>
  configureSelfHealing({
    mode,
    backend: backend(...replies),
    dir,
    usageLogFile: path.join(dir, "usage.jsonl"),
  });

const labels = () =>
  allure
    .messages()
    .filter((m) => m.type === "metadata")
    .flatMap((m) => m.data.labels ?? [])
    .map((l) => `${l.name}:${l.value}`);
const attachmentNames = () =>
  allure
    .messages()
    .filter((m) => m.type === "attachment_content")
    .map((m) => m.data.name);
const events = () => jsonLines(path.join(dir, "heal-log.jsonl"));

const SAVE_REPLY = { strategy: "accessibilityId", value: "Save site", reasoning: "same button" };
const SAVE_SELECTOR = "~Save site";

beforeEach(() => {
  calls = [];
  backendCalls = [];
  dir = tmp();
  allure = new MessageHolderTestRuntime();
  setGlobalTestRuntime(allure);
  session();
});
afterEach(() => {
  resetSelfHealing();
  delete process.env.CI;
  delete process.env.CODEBUILD_BUILD_ID;
  delete process.env.IGS_SELF_HEALING_MODE;
});

// ── The page source and what is taken from it ─────────────────────────────────────────────────

test("parsePageSource reads tags, attributes, entities, parents; ignores comments", () => {
  const nodes = parsePageSource(ANDROID_SOURCE);
  assert.equal(nodes.length, 8);
  const title = nodes.find((n) => n.attrs["resource-id"] === "com.igs.capture:id/title");
  assert.equal(title.attrs.text, "Sites & Studies 12345"); // &amp; decoded
  assert.equal(title.parent.tag, "android.widget.FrameLayout");
  assert.equal(nodes[0].tag, "hierarchy");
  assert.equal(nodes[1].parent.tag, "hierarchy");
  assert.deepEqual(parsePageSource("not xml"), []);
  assert.equal(parsePageSource('<a x="1"><b y="&#65;&#x42;"/></a>')[1].attrs.y, "AB");
  assert.equal(parsePageSource("<a><b>").length, 2); // truncated source: what was read
});

test("android candidates: typed text and passwords are never taken; hidden and bare containers skipped", () => {
  const candidates = parsePageSource(ANDROID_SOURCE)
    .map((n) => toCandidate(n, "android"))
    .filter(Boolean);
  const byId = (id) => candidates.find((c) => c.resourceId === `com.igs.capture:id/${id}`);
  assert.equal(byId("site_name").text, undefined, "an EditText's text is what a person typed");
  assert.equal(byId("site_name").hint, "Enter site name");
  assert.equal(byId("pw").text, undefined);
  assert.equal(byId("pw").hint, "Password");
  assert.equal(byId("hidden"), undefined, "displayed=false is skipped");
  assert.deepEqual(byId("save_btn"), {
    type: "android.widget.Button",
    resourceId: "com.igs.capture:id/save_btn",
    accessibilityId: "Save site",
    text: "Save",
    clickable: true,
    enabled: true,
    parent: "android.widget.FrameLayout",
    box: { x: 40, y: 900, width: 300, height: 96 },
  });
  assert.equal(candidates.find((c) => c.text === "Remember me").checked, true);
  assert.ok(!JSON.stringify(candidates).includes("hunter2"));
  assert.ok(!JSON.stringify(candidates).includes("jane@example.test"));
  // The layout containers carry nothing to identify them by.
  assert.ok(!candidates.some((c) => c.type === "android.widget.FrameLayout"));
});

test("ios candidates: a secure field's label and every value are left out; off-screen skipped", () => {
  const nodes = parsePageSource(IOS_SOURCE);
  const candidates = nodes.map((n) => toCandidate(n, "ios")).filter(Boolean);
  const save = candidates.find((c) => c.accessibilityId === "save_button");
  assert.deepEqual(save, {
    type: "XCUIElementTypeButton",
    accessibilityId: "save_button",
    text: "Save",
    clickable: true,
    enabled: true,
    parent: "XCUIElementTypeApplication",
    box: { x: 20, y: 700, width: 350, height: 48 },
  });
  const pw = candidates.find((c) => c.accessibilityId === "pw_field");
  assert.equal(pw.text, undefined);
  assert.equal(
    candidates.find((c) => c.accessibilityId === "off_screen"),
    undefined,
  );
  assert.equal(
    candidates.find((c) => c.accessibilityId === "site_name_field").hint,
    "Enter site name",
  );
  const sent = JSON.stringify(candidates);
  assert.ok(!sent.includes("hunter2") && !sent.includes("Alpha Clinic"), "values are never read");
  assert.ok(!candidates.some((c) => c.type === "XCUIElementTypeOther"), "an unnamed container");
});

test("rankCandidates puts the step's words first and caps the list", () => {
  const filler = Array.from({ length: 80 }, (_, i) => ({ type: "t", text: `Row ${i}` }));
  const wanted = { type: "android.widget.Button", resourceId: "x:id/save_btn", text: "Save" };
  const ranked = rankCandidates([...filler, wanted], "Click - Save button", '//*[@text="Save"]');
  assert.equal(ranked.length, MAX_HEAL_CANDIDATES);
  assert.equal(ranked[0], wanted);
  const same = rankCandidates(filler.slice(0, 5), "x", "y");
  assert.deepEqual(
    same.map((c) => c.text),
    filler.slice(0, 5).map((c) => c.text),
    "ties keep order",
  );
});

test("collectHealingEvidence: platform, screen, ranked candidates", async () => {
  const ev = await collectHealingEvidence("Click - Save", "~save");
  assert.equal(ev.platform, "android");
  assert.equal(ev.screen, "com.igs.capture/.StudyListActivity");
  assert.equal(ev.candidates[0].resourceId, "com.igs.capture:id/save_btn");
  session({ platform: "iOS", source: IOS_SOURCE });
  const ios = await collectHealingEvidence("Click - Save", "~save");
  assert.equal(ios.platform, "ios");
  assert.equal(ios.screen, "com.igs.capture (Study 12345)");
});

// ── Selectors and verification ────────────────────────────────────────────────────────────────

test("buildHealedSelector: one WebdriverIO selector per strategy, platform-aware, quoted", () => {
  const s = (platform, strategy, value) =>
    buildHealedSelector(platform, { strategy, value, reasoning: "" });
  assert.equal(s("android", "accessibilityId", "Save site"), "~Save site");
  assert.equal(
    s("android", "resourceId", "x:id/save"),
    'android=new UiSelector().resourceId("x:id/save")',
  );
  assert.equal(s("android", "text", 'Say "hi"'), 'android=new UiSelector().text("Say \\"hi\\"")');
  assert.equal(s("ios", "text", "Save"), '-ios predicate string:label == "Save"');
  assert.equal(s("ios", "predicate", 'name == "x"'), '-ios predicate string:name == "x"');
  assert.equal(
    s("ios", "classChain", "**/XCUIElementTypeButton"),
    "-ios class chain:**/XCUIElementTypeButton",
  );
  assert.equal(
    s("android", "uiSelector", 'new UiSelector().text("a")'),
    'android=new UiSelector().text("a")',
  );
  assert.equal(s("android", "xpath", "//a"), "//a");
});

test("verifyHealedSelector: exactly one match, displayed — otherwise it throws", async () => {
  session({
    elements: {
      "~one": [element("~one")],
      "~two": [element("a"), element("b")],
      "~hidden": [element("~hidden", { displayed: false })],
    },
  });
  assert.equal((await verifyHealedSelector("~one")).selector, "~one");
  await assert.rejects(verifyHealedSelector("~two"), /matches 2 elements, expected exactly 1/);
  await assert.rejects(verifyHealedSelector("~none"), /matches 0 elements/);
  await assert.rejects(verifyHealedSelector("~hidden"), /not displayed/);
});

test("isMissingElementError: only a locator that found nothing", () => {
  assert.equal(
    isMissingElementError(
      new Error(`Can't call click on element with selector "~x" because element wasn't found`),
    ),
    true,
  );
  assert.equal(isMissingElementError(new Error("no such element: Unable to locate")), true);
  assert.equal(isMissingElementError(new Error("element not interactable")), false);
  assert.equal(isMissingElementError(new Error("session lost")), false);
});

// ── UICommands ────────────────────────────────────────────────────────────────────────────────

test("off (the default): a missing element fails as before and nothing is read or sent", async () => {
  const el = element("~save", { missing: true });
  await assert.rejects(UICommands.genericClick(el, "Click save"), /wasn't found/);
  assert.ok(!calls.some((c) => c[0] === "getPageSource"));
  assert.equal(backendCalls.length, 0);
  assert.equal(events().length, 0);
});

test("suggest: the proposal is verified, recorded and attached, and the step still fails", async () => {
  configure("suggest", SAVE_REPLY);
  const healed = element(SAVE_SELECTOR);
  session({ elements: { [SAVE_SELECTOR]: [healed] } });
  const el = element("~save", { missing: true });
  await assert.rejects(UICommands.genericClick(el, "Click save"), /because element wasn't found/);
  assert.ok(!calls.some((c) => c[0] === `${SAVE_SELECTOR}.click`), "the replacement is not used");
  assert.equal(backendCalls.length, 1);
  const sent = JSON.parse(backendCalls[0].user);
  assert.equal(sent.platform, "android");
  assert.equal(sent.failedLocator, "~save");
  assert.equal(sent.failedDescription, "Click - Click save");
  assert.ok(!backendCalls[0].user.includes("12345") && !backendCalls[0].user.includes("jane@"));
  assert.ok(!backendCalls[0].user.includes("hunter2"));
  const [event] = events();
  assert.equal(event.outcome, "suggested");
  assert.equal(event.mode, "suggest");
  assert.equal(event.platform, "android");
  assert.equal(event.value, "Save site");
  assert.ok(event.screenshot && fs.existsSync(event.screenshot));
  assert.ok(labels().includes("tag:self-healing-suggestion"));
  assert.ok(attachmentNames().includes("[self-healing] suggestion — Click - Click save"));
  const [usage] = jsonLines(path.join(dir, "usage.jsonl"));
  assert.equal(usage.operation, "heal-locator");
});

test("heal: the verified replacement is used for this one retry, flagged self-healed", async () => {
  configure("heal", SAVE_REPLY);
  const healed = element(SAVE_SELECTOR);
  session({ elements: { [SAVE_SELECTOR]: [healed] } });
  await UICommands.genericClick(element("~save", { missing: true }), "Click save");
  assert.ok(
    calls.some((c) => c[0] === `${SAVE_SELECTOR}.click`),
    "the retry clicked the replacement",
  );
  const [event] = events();
  assert.equal(event.outcome, "healed");
  assert.ok(labels().includes("tag:self-healed"));
  assert.ok(attachmentNames().some((n) => n.startsWith("[self-healing] HEALED")));
});

test("heal in CI runs as suggest: the step fails and the replacement is not used", async () => {
  configure("heal", SAVE_REPLY);
  process.env.CODEBUILD_BUILD_ID = "build:1";
  session({ elements: { [SAVE_SELECTOR]: [element(SAVE_SELECTOR)] } });
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click save"),
    /wasn't found/,
  );
  assert.equal(events()[0].outcome, "suggested");
  assert.ok(!calls.some((c) => c[0] === `${SAVE_SELECTOR}.click`));
});

test("IGS_SELF_HEALING_MODE turns a configured `off` repo on for one run", async () => {
  configureSelfHealing({
    mode: "off",
    backend: backend(SAVE_REPLY),
    dir,
    usageLogFile: path.join(dir, "usage.jsonl"),
  });
  process.env.IGS_SELF_HEALING_MODE = "suggest";
  session({ elements: { [SAVE_SELECTOR]: [element(SAVE_SELECTOR)] } });
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click"),
    /wasn't found/,
  );
  assert.equal(events()[0].outcome, "suggested");
});

test("only a missing element heals: a found element that can't be used fails untouched", async () => {
  configure("heal", SAVE_REPLY);
  await assert.rejects(
    UICommands.genericClick(element("~save", { fail: "click" }), "Click save"),
    /not interactable/,
  );
  assert.equal(backendCalls.length, 0);
  assert.ok(!calls.some((c) => c[0] === "getPageSource"));
});

test("waits and state checks never heal; web views are skipped", async () => {
  configure("heal", SAVE_REPLY);
  const missingWait = element("~save", { displayed: false });
  await assert.rejects(
    UICommands.genericWaitForDisplayed(missingWait, 10, "Wait"),
    /not displayed/,
  );
  assert.equal(
    await UICommands.genericIsDisplayed(
      { ...element("~x"), isDisplayed: async () => false },
      "Is shown",
    ),
    false,
  );
  assert.equal(backendCalls.length, 0);
  session({ native: false, elements: { [SAVE_SELECTOR]: [element(SAVE_SELECTOR)] } });
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click"),
    /wasn't found/,
  );
  assert.equal(backendCalls.length, 0, "a web view's DOM is not what the healer reads");
});

test("a proposal that matches two elements, or is invented, is never used", async () => {
  configure("heal", SAVE_REPLY, { strategy: "accessibilityId", value: "Made up", reasoning: "x" });
  session({ elements: { [SAVE_SELECTOR]: [element("a"), element("b")] } });
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click save"),
    /wasn't found/,
  );
  assert.equal(events()[0].outcome, "unverified");
  assert.match(events()[0].error, /matches 2 elements/);
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click again"),
    /wasn't found/,
  );
  assert.equal(events()[1].outcome, "ungrounded");
});

test("healer failures never change the outcome: the original error is rethrown", async () => {
  configure("heal", new Error("429 rate limited"));
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click save"),
    /wasn't found/,
  );
  assert.equal(events()[0].outcome, "healer_error");
  session({ source: "<<<garbage" });
  configure("heal", SAVE_REPLY);
  await assert.rejects(
    UICommands.genericClick(element("~save", { missing: true }), "Click save"),
    /wasn't found/,
  );
});

test("a verified heal is cached: the same failing step costs one AI call", async () => {
  configure("heal", SAVE_REPLY);
  session({ elements: { [SAVE_SELECTOR]: [element(SAVE_SELECTOR)] } });
  await UICommands.genericClick(element("~save", { missing: true }), "Click save");
  await UICommands.genericClick(element("~save", { missing: true }), "Click save");
  assert.equal(backendCalls.length, 1);
  assert.deepEqual(
    events().map((e) => e.source),
    ["ai", "cache"],
  );
});

test("reads and actions on an element heal: getText and setValue", async () => {
  configure("heal", SAVE_REPLY, SAVE_REPLY);
  const healed = element(SAVE_SELECTOR, { text: "Save" });
  session({ elements: { [SAVE_SELECTOR]: [healed] } });
  const gone = () => element("~save", { missing: true });
  assert.equal(await UICommands.genericGetText(gone(), "Read label"), "Save");
  await UICommands.genericSetValue(gone(), "value", "Fill");
  assert.ok(calls.some((c) => c[0] === `${SAVE_SELECTOR}.getText`));
  assert.ok(calls.some((c) => c[0] === `${SAVE_SELECTOR}.setValue` && c[1] === "value"));
});

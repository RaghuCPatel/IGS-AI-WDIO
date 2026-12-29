// The run analyzer on a REAL Appium run: the fixture app in device/android-settings drives Android
// Settings on an emulator or device (UiAutomator2), then `igs-analyze-run` reads the results.
// Proves what the headless-Chrome run (../run-analysis.test.mjs) cannot: native selectors
// (`~accessibility-id`, `android=new UiSelector()…`), Appium's own error messages, and the
// Android password-field check (`password="true"`) that masks a typed PIN.
//
// Opt-in, not in `npm test` (CI has no device): `npm run test:device -w @igs/mobile-wdio`.
// Needs Appium on APPIUM_HOST:APPIUM_PORT (default 127.0.0.1:4723) started with
// `--relaxed-security`, the UiAutomator2 driver, and a booted device ANDROID_UDID (default
// emulator-5554). It types into the "set a screen lock" PIN field and confirms nothing.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, "android-settings");
const analyzer = path.join(here, "..", "..", "..", "tooling", "scripts", "analyze-run.mjs");
const wdioCli = (() => {
  let dir = path.dirname(createRequire(import.meta.url).resolve("@wdio/cli"));
  while (!fs.existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir);
  return path.join(dir, "bin", "wdio.js");
})();
const APPIUM = `http://${process.env.APPIUM_HOST ?? "127.0.0.1"}:${process.env.APPIUM_PORT ?? 4723}`;
const PIN = "482913";

let out;
let results;
let digest;

before(
  async () => {
    // Opt-in means the operator set it up: a missing Appium is a loud failure, never a skip.
    const status = await fetch(`${APPIUM}/status`).then(
      (r) => r.json(),
      (e) =>
        assert.fail(`no Appium at ${APPIUM} (${e.message}) — start it with --relaxed-security`),
    );
    assert.equal(status.value?.ready, true, `Appium at ${APPIUM} is not ready`);
    // DEVICE_RUN_OUT keeps the results (Device Farm collects them as artifacts).
    out = process.env.DEVICE_RUN_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), "device-run-"));
    fs.mkdirSync(out, { recursive: true });
    results = path.join(out, "allure-results");
    const run = spawnSync(process.execPath, [wdioCli, "run", path.join(fixture, "wdio.conf.mjs")], {
      cwd: out,
      env: { ...process.env, RUN_ANALYSIS_OUT: out },
      encoding: "utf8",
    });
    assert.ok(fs.existsSync(results), `device run wrote no results:\n${run.stdout}\n${run.stderr}`);
    const r = spawnSync(
      process.execPath,
      [analyzer, "--results", results, "--app", "S", "--out", path.join(out, "reports"), "--json"],
      { cwd: fixture, encoding: "utf8" },
    );
    assert.equal(r.status, 1, r.stderr);
    digest = JSON.parse(r.stdout);
  },
  { timeout: 600_000 },
);
after(() => out && !process.env.DEVICE_RUN_OUT && fs.rmSync(out, { recursive: true, force: true }));

const failure = (id) => {
  const f = digest.failures.find((x) => x.id === id);
  assert.ok(f, `${id} in the digest`);
  return f;
};

test("counts: 2 passed (the title read, the PIN typed), 2 planted failures", () => {
  assert.equal(digest.summary.total, 4);
  assert.equal(digest.summary.passed, 2);
  assert.equal(digest.summary.failed + digest.summary.broken, 2);
});

test("native element not found: Appium's message, step, Business Function, Page Object, locator", () => {
  const f = failure("ST-9-TC02");
  assert.equal(f.category, "SELECTOR");
  assert.match(f.message, /because element wasn't found/);
  assert.equal(f.where.manualStep, "Step 1 — Open the missing screen");
  assert.equal(f.where.surfacedIn, "Page Object");
  assert.equal(f.where.pageObject?.fn, "SettingsPage.clickMissing");
  assert.equal(f.where.pageObject?.file, "apps/S/pageObjects/SettingsPage.ts");
  assert.equal(f.where.businessFunction?.fn, "executeSOpenMissingScreen");
  assert.equal(f.where.locator, "~settings_launch_missing");
  assert.deepEqual(f.gaps, []);
});

test("assertion on a value read from the native screen: traced to the Business Function field", () => {
  const f = failure("ST-9-TC03");
  assert.equal(f.category, "ASSERTION");
  assert.equal(f.where.check, "Dashboard title");
  assert.equal(f.received, '"Settings"', "the title the device showed");
  assert.equal(f.where.valueFrom?.businessFunction, "executeSOpenSettings");
  assert.equal(f.where.valueFrom?.field, "title");
});

test('the PIN typed into a native password field (password="true") is masked everywhere', () => {
  const pinTest = fs
    .readdirSync(results)
    .filter((f) => f.endsWith("-result.json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(results, f), "utf8")))
    .find((r) => String(r.name).includes("ST-9-TC04"));
  assert.equal(pinTest.status, "passed");
  const all = (steps = []) => steps.flatMap((s) => [s, ...all(s.steps)]);
  const typed = all(pinTest.steps).find((s) => s.name.startsWith("Set Value - Field 2"));
  assert.match(
    typed.name,
    /\| Input: \*{6}$/,
    "no secret word in the name: the field type masked it",
  );
  const leaking = fs
    .readdirSync(results)
    .filter((f) => fs.readFileSync(path.join(results, f), "utf8").includes(PIN));
  assert.deepEqual(leaking, [], "the PIN is in a result or attachment file");
});

test("native selectors are named in steps, never [object Promise]", () => {
  const leaking = fs
    .readdirSync(results)
    .filter((f) => fs.readFileSync(path.join(results, f), "utf8").includes("[object Promise]"));
  assert.deepEqual(leaking, []);
});

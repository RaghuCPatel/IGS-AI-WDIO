// igs-impact-map --check-conventions: code the map cannot place is reported. A test title
// without a test case ID is an error (exit 1); a locator's ID is `Page.key`, so a missing
// `// EI#` is not reported (tooling 0.6.0). Different tags on a locator's platforms, two Page
// Objects of one name, an inline selector, a free-text "Needed by" and story notes left in
// app-knowledge.md §1 are warnings (exit 0), so existing code and knowledge files don't fail on
// upgrade.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { testIdOf } from "../scripts/impact-map/ids.mjs";
import { isFreeText } from "../scripts/impact-map/knowledge.mjs";
import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "..", "scripts", "impact-map.mjs");
let dir;
let app;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-"));
  app = path.join(dir, "app");
  writeSmallApp(app);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const check = () =>
  spawnSync(process.execPath, [cli, "--app", app, "--check-conventions"], {
    cwd: dir,
    encoding: "utf8",
  });

test("flags an untitled test (exit 1); a locator without // EI# is not reported; warns on the rest", () => {
  const r = check();
  assert.equal(r.status, 1, r.stderr);
  assert.match(
    r.stderr,
    /app\/apps\/X\/test\/specs\/login\/login\.spec\.ts:17 \[test-mtc-id\] test title has no test case ID \(\[ST-1-TC01\], \[TC001\] or T2113:\): "a test with no test case ID"/,
  );
  // AdminPage's badge has no // EI#: its ID is AdminPage.badge, nothing to report.
  assert.doesNotMatch(r.stderr, /badge/);
  assert.doesNotMatch(r.stderr, /\[locator-ei\]/);
  assert.match(
    r.stderr,
    /AdminPage\.ts:11 \[locator-ei-mismatch\] locator AdminPage\.toast has different \/\/ EI# tags on its platforms \(EI6, EI7\)/,
  );
  assert.match(
    r.stderr,
    /AdminPage\.ts:37 \[locator-inline\] clickInline builds a literal selector inline, so the map can't show it/,
  );
  assert.match(r.stderr, /conventions: 1 error\(s\), 4 warning\(s\)/);
  // A dynamic locator (a template with a substitution) is the master prompt's allowed exception.
  assert.doesNotMatch(r.stderr, /clickNamed/);
});

test("a platform-keyed map with no // EI# at all is still read: its locators are Page.key", () => {
  const bare = path.join(dir, "untagged");
  writeSmallApp(bare);
  const po = path.join(bare, "apps", "X", "pageObjects", "login", "LoginPage.ts");
  fs.writeFileSync(po, fs.readFileSync(po, "utf8").replace(/ \/\/ EI\d+/g, ""));
  const r = spawnSync(process.execPath, [cli, "--app", bare, "--json"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const labels = JSON.parse(r.stdout)
    .nodes.filter((n) => n.kind === "loc" && n.owners?.[0] === "LoginPage")
    .map((n) => n.label)
    .sort();
  assert.deepEqual(labels, ["LoginPage.email", "LoginPage.password", "LoginPage.submit"]);
});

test("a flat map named …LOCATORS needs no // EI#; a flat map of messages is not read", () => {
  const bare = path.join(dir, "flat");
  writeSmallApp(bare);
  const po = path.join(bare, "apps", "X", "pageObjects", "admin", "AdminPage.ts");
  fs.writeFileSync(
    po,
    fs
      .readFileSync(po, "utf8")
      .replace('  banner: ".banner", // EI5', '  banner: ".banner",')
      .replace(
        "const MIXED = {",
        'const MESSAGES = {\n  saved: "Saved",\n};\nvoid MESSAGES;\n\nconst MIXED = {',
      ),
  );
  const r = spawnSync(process.execPath, [cli, "--app", bare, "--json"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const labels = JSON.parse(r.stdout)
    .nodes.filter((n) => n.kind === "loc")
    .map((n) => n.label);
  assert.ok(labels.includes("AdminPage.banner"), labels.join(", "));
  assert.ok(!labels.some((l) => l.endsWith(".saved")), "MESSAGES is not a locator table");
});

test("two Page Objects of one name are a warning: Page.member would name both", () => {
  const twin = path.join(dir, "twin");
  writeSmallApp(twin);
  const copy = path.join(twin, "apps", "X", "pageObjects", "other", "LoginPage.ts");
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.writeFileSync(copy, "export class LoginPage {\n  async noop(): Promise<void> {}\n}\n");
  const r = spawnSync(process.execPath, [cli, "--app", twin, "--check-conventions"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.match(
    r.stderr,
    /pageObjects\/other\/LoginPage\.ts:1 \[page-object-name\] Page Object name LoginPage is also used by .*pageObjects\/login\/LoginPage\.ts:\d+/,
  );
  assert.equal(r.status, 1, "still exit 1 only for the untitled test, not for the name");
});

test('a free-text "Needed by" is a warning naming the recipe', () => {
  const r = check();
  assert.match(
    r.stderr,
    /⚠️ +app\/apps\/X\/app-knowledge\.md \[needed-by-ids\] PRE-01 "Needed by" is free text/,
  );
  assert.doesNotMatch(r.stderr, /PRE-02 "Needed by"/, "PRE-02 lists exact IDs (a bare T2113 too)");
});

test("story notes still in app-knowledge.md §1 are a warning naming the story and its new home", () => {
  assert.match(
    check().stderr,
    /⚠️ +app\/apps\/X\/app-knowledge\.md:\d+ \[story-notes-location\] ST-1 story notes are in app-knowledge\.md — move them to test-artifacts\/ST-1\/story-notes\.md/,
  );
});

test("a reused test case ID is an error", () => {
  const spec = path.join(app, "apps", "X", "test", "specs", "login", "again.spec.ts");
  fs.writeFileSync(spec, 'it("[ST-1-TC01]: Again.", async () => {});\n');
  try {
    // Files are read in name order, so the test in again.spec.ts claims the ID first.
    assert.match(
      check().stderr,
      /login\.spec\.ts:6 \[test-mtc-id\] test case ID ST-1-TC01 is also the title of the test at app\/apps\/X\/test\/specs\/login\/again\.spec\.ts:1/,
    );
  } finally {
    fs.rmSync(spec);
  }
});

test("the three title forms are all accepted; clean code passes (exit 0) with only warnings", () => {
  const clean = path.join(dir, "clean");
  writeSmallApp(clean);
  const spec = path.join(clean, "apps", "X", "test", "specs", "login", "login.spec.ts");
  fs.writeFileSync(
    spec,
    fs
      .readFileSync(spec, "utf8")
      .replace("a test with no test case ID", "[ST-1-TC03]: Now automated."),
  );
  const po = path.join(clean, "apps", "X", "pageObjects", "admin", "AdminPage.ts");
  fs.writeFileSync(
    po,
    fs
      .readFileSync(po, "utf8")
      .replace('badge: ".badge",', 'badge: ".badge", // EI8')
      .replace('".toast-ios", // EI7', '".toast-ios", // EI6')
      .replace('await $(".x").click();', "await $(ADMIN_LOCATORS.banner).click();"),
  );
  const r = spawnSync(process.execPath, [cli, "--app", clean, "--check-conventions"], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /conventions: 0 error\(s\), 2 warning\(s\)/);
});

test("testIdOf: the accepted title forms", () => {
  assert.deepEqual(testIdOf("[ST-1-TC01]: Logs in"), { id: "ST-1-TC01", description: "Logs in" });
  assert.deepEqual(testIdOf("[TC001] Opens the app"), {
    id: "TC001",
    description: "Opens the app",
  });
  assert.deepEqual(testIdOf("[T2113]: Fills it"), { id: "T2113", description: "Fills it" });
  // The case's Zephyr key first (kit 0.20.0): the ID is still the MTC-ID.
  assert.deepEqual(testIdOf("[T1234] [ST-1-TC01]: Logs in @X"), {
    id: "ST-1-TC01",
    description: "Logs in @X",
  });
  // A key with its project prefix is not the kit's form: not an MTC-ID title.
  assert.equal(testIdOf("[ST-T1234] [ST-1-TC01]: Logs in"), null);
  assert.deepEqual(testIdOf("T2113: Create contact list @SampleApp"), {
    id: "T2113",
    description: "Create contact list @SampleApp",
  });
  for (const bad of [
    "Logs in",
    "T2113 without a colon",
    "[login] x",
    "ST-1-TC01: no brackets",
    "",
  ]) {
    assert.equal(testIdOf(bad), null, bad);
  }
});
test("isFreeText: IDs only are not free text", () => {
  assert.equal(isFreeText("ST-8 TC01/TC03, ST-9"), false);
  assert.equal(isFreeText("ST-1 TC02 and ST-2 TC01"), false);
  assert.equal(isFreeText("ST-1 TC02, T2113"), false);
  assert.equal(isFreeText("—"), false);
  assert.equal(isFreeText(""), false);
  assert.equal(isFreeText("every test that logs in (ST-1)"), true);
  assert.equal(isFreeText("all"), false);
  assert.equal(isFreeText("`all`"), false);
  assert.equal(isFreeText("all tests"), true);
});

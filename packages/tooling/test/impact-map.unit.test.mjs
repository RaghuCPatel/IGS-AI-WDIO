// igs-impact-map on a small mobile app (test/fixtures/impact-map/small-app.mjs): one test per
// rule the map must get right, plus the CLI contract — the shared packages read from
// node_modules under any package scope, --affected JSON with file:line, exit codes, and the page
// payload.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { LINE_SEPARATOR, writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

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

const run = (...args) =>
  spawnSync(process.execPath, [cli, "--app", app, ...args], { cwd: dir, encoding: "utf8" });

/** --affected <item> --json → { tests: test case IDs, answer } */
function affected(item) {
  const r = run("--affected", item, "--json");
  assert.equal(r.status, 0, r.stderr);
  const answer = JSON.parse(r.stdout);
  return { tests: answer.tests.map((t) => t.id), answer };
}

test("a static method of a plain class is an item (UI.genericClick)", () => {
  assert.deepEqual(affected("genericClick").tests, ["ST-1-TC01", "ST-1-TC05"]);
  assert.deepEqual(affected("genericSetValue").tests, [
    "ST-1-TC02",
    "ST-1-TC04",
    "ST-3-TC07",
    "T2113",
    "TC001",
  ]);
});

test("a module-level call in a shim, through a cross-package re-export, affects everything importing the shim", () => {
  assert.deepEqual(affected("configureX").tests, [
    "ST-1-TC01",
    "ST-1-TC02",
    "ST-1-TC04",
    "ST-1-TC05",
    "ST-1-TC06",
    "ST-3-TC07",
    "T2113",
    "TC001",
  ]);
});

test("a bare import with no `paths` entry resolves from baseUrl (utilities/ui)", () => {
  // If `utilities/ui` did not resolve, the Page Objects would not reach UI.genericClick at all.
  assert.ok(affected("genericClick").tests.length > 0);
  assert.ok(affected("getCred").tests.length > 0);
});

test("a factory does not use the closures it returns: each affects only the tests importing that name", () => {
  assert.deepEqual(affected("getCred").tests, ["ST-1-TC01"]);
  assert.deepEqual(affected("getPass").tests, ["ST-1-TC02"]);
  assert.deepEqual(affected("helper").tests, ["ST-1-TC01"]);
  assert.deepEqual(affected("createResolver").tests, ["ST-1-TC01", "ST-1-TC02"]);
});

test("shared-package internals: calls, a closure its function calls, overloads, a private constant", () => {
  // assertB calls assertA; assertC calls its inner h(), which calls assertA; ov (overloaded)
  // calls assertA.
  assert.deepEqual(affected("assertA").tests, ["ST-1-TC01", "ST-1-TC04", "ST-1-TC05"]);
  assert.deepEqual(affected("ov").tests, ["ST-1-TC05"]);
  // const CFG = assertD() at the top level, used by assertE.
  assert.deepEqual(affected("assertD").tests, ["ST-1-TC05"]);
});

test("code outside any unit: a beforeEach hook and a local helper are followed", () => {
  // hooks.spec.ts: beforeEach → executeViaHelper → doIt() (not an execute… BF) → fillEmail
  assert.deepEqual(affected("executeViaHelper").tests, ["ST-1-TC04"]);
  assert.deepEqual(affected("fillEmail").tests, ["ST-1-TC02", "ST-1-TC04", "T2113", "TC001"]);
});

test("a closure passed as a callback, and one destructured from a factory in a BF, are uses", () => {
  // passesClosure(): const m = () => leafCb(); return [1].map(m);
  assert.deepEqual(affected("leafCb").tests, ["ST-1-TC06"]);
  // executeChecks(): const { check } = makeChecks(); check();
  assert.deepEqual(affected("leafLocal").tests, ["ST-1-TC06"]);
});

test("a side-effect import of a hook file and a barrel pass on top-level code", () => {
  // extra.spec.ts: import "../../../support/setup" (a beforeEach using UI.genericSelectCheckbox)
  assert.deepEqual(affected("genericSelectCheckbox").tests, ["ST-1-TC06"]);
  // extra.spec.ts imports DEFAULT_MOVE from support (index.ts: export * from "./hover")
  assert.deepEqual(affected("genericMoveTo").tests, ["ST-1-TC06"]);
});

test("a pass-through `export { x }` passes on the declaring file's top-level code", () => {
  // more.spec.ts imports bx from pass/a.ts, which only re-exports pass/b.ts's bx; b.ts calls
  // passLeaf() at its top level.
  assert.deepEqual(affected("passLeaf").tests, ["ST-2-TC01"]);
});

test("a dynamic import is credited to the test that runs it", () => {
  assert.deepEqual(affected("dynLeaf").tests, ["ST-2-TC06"]);
});

test("a factory's closure is followed renamed, returned, or read off the result", () => {
  // return { gg: inner }; const { gg } = mkRen(); gg()
  assert.deepEqual(affected("inner").tests, ["ST-2-TC02"]);
  // const mRet = …; return mRet; const f = mkM(); f()
  assert.deepEqual(affected("mRet").tests, ["ST-2-TC03"]);
  // mk().aa() and const api = mk(); api.bb(): each closure only where it is used
  assert.deepEqual(affected("aa").tests, ["ST-2-TC04"]);
  assert.deepEqual(affected("bb").tests, ["ST-2-TC05"]);
  assert.deepEqual(affected("mk").tests, ["ST-2-TC04", "ST-2-TC05"]);
});

test("file:line on code outside any unit names the file's top-level code", () => {
  // hooks.spec.ts line 6 is inside the beforeEach hook.
  const { answer, tests } = affected("apps/X/test/specs/login/hooks.spec.ts:6");
  assert.deepEqual(
    answer.matched.map((m) => [m.label, m.about]),
    [["hooks.spec.ts", "code outside a test / method / BF (hooks, helpers)"]],
  );
  assert.deepEqual(tests, ["ST-1-TC04"]);
  const text = run("--affected", "apps/X/test/specs/login/hooks.spec.ts:6");
  assert.match(
    text.stdout,
    /hooks\.spec\.ts \(code outside a test \/ method \/ BF \(hooks, helpers\)/,
  );
});

test("a PO method called by another PO method reaches that method's tests; a singleton's methods are found", () => {
  // LoginPage is `export default new LoginPage()`; the BFs call LoginPage.submitAll().
  assert.deepEqual(affected("clickSubmit").tests, ["ST-1-TC01"]);
  assert.deepEqual(affected("LoginPage.submitAll").tests, ["ST-1-TC01"]);
});

test("a platform lookup in a field initializer is code outside any unit: it feeds every method of the class and its subclasses", () => {
  // private L = LOCATORS[getPlatform()] runs in every instance, so getPlatform reaches every
  // test that goes through LoginPage or AdminPage.
  assert.deepEqual(affected("getPlatform").tests, [
    "ST-1-TC01",
    "ST-1-TC02",
    "ST-1-TC04",
    "ST-1-TC05",
    "ST-3-TC07",
    "T2113",
    "TC001",
  ]);
});

test("locators: a platform-keyed LOCATORS map read through a getter, a constructor field, directly, and from a base class", () => {
  // email (EI1): the getter `email` is used by LoginPage.fillEmail and, as a base-class getter,
  // by AdminPage.readBanner.
  assert.deepEqual(affected("EI1").tests, [
    "ST-1-TC02",
    "ST-1-TC04",
    "ST-1-TC05",
    "T2113",
    "TC001",
  ]);
  // submit (EI2): `this.L.submit` inside clickSubmit, no getter.
  assert.deepEqual(affected("EI2").tests, ["ST-1-TC01"]);
  // password (EI3): this.pw = this.L.password in the constructor; fillPassword uses this.pw.
  assert.deepEqual(affected("EI3").tests, ["ST-3-TC07"]);
  // banner (EI5): a flat map beside the class, read through a getter.
  assert.deepEqual(affected("EI5").tests, ["ST-1-TC05"]);
  // The locator's field name works as well as its tag.
  assert.deepEqual(affected("submit").tests, ["ST-1-TC01"]);
});

test("one locator per name: both platforms are one item, its ID Page.key, an EI# tag optional", () => {
  const graph = JSON.parse(run("--json").stdout);
  const locs = graph.nodes.filter((n) => n.kind === "loc");
  assert.deepEqual(
    locs.map((n) => n.label).sort(),
    [
      "LoginPage.email · EI1",
      "LoginPage.submit · EI2",
      "LoginPage.password · EI3",
      "AdminPage.banner · EI5",
      "AdminPage.toast · EI6",
      "AdminPage.badge",
    ].sort(),
  );
  const email = locs.find((n) => n.name === "email");
  assert.match(email.sub, /android: .*content-desc.* · ios: "~login_email"/);
  // A locator of LoginPage also answers to AdminPage, which extends it.
  assert.deepEqual(email.owners, ["LoginPage", "AdminPage"]);
});

test("--affected takes Page.key: the declaring class, a subclass, the file name, or the tag", () => {
  const expected = ["ST-1-TC02", "ST-1-TC04", "ST-1-TC05", "T2113", "TC001"];
  for (const q of ["LoginPage.email", "AdminPage.email", "EI1", "email"]) {
    assert.deepEqual(affected(q).tests, expected, q);
  }
  // An untagged locator is named by Page.key alone.
  assert.deepEqual(
    affected("AdminPage.badge").answer.matched.map((m) => m.label),
    ["AdminPage.badge"],
  );
  // A Page Object method answers to Page.member the same way.
  assert.deepEqual(
    affected("AdminPage.clickSubmit").tests,
    affected("LoginPage.clickSubmit").tests,
  );
});

test("utilities/ shims are wiring; other files only for code outside a unit; BFs are execute… functions", () => {
  const graph = JSON.parse(run("--json").stdout);
  const kinds = (k) =>
    graph.nodes
      .filter((n) => n.kind === k)
      .map((n) => n.label)
      .sort();
  // utilities: data.ts, ui/index.ts; outside a unit: LoginPage.ts (field initializer) and
  // AdminPage.ts (extends it), helper.ts (doIt), hooks.spec.ts (hook), setup.ts (hook), hover.ts
  // (constant), support/index.ts (barrel of hover.ts), extra.spec.ts (side-effect import of
  // setup.ts), pass/b.ts and pass/dyn.ts (top-level calls).
  assert.deepEqual(kinds("mod"), [
    "AdminPage.ts",
    "LoginPage.ts",
    "b.ts",
    "data.ts",
    "dyn.ts",
    "extra.spec.ts",
    "helper.ts",
    "hooks.spec.ts",
    "hover.ts",
    "index.ts",
    "index.ts",
    "setup.ts",
  ]);
  assert.deepEqual(kinds("bf"), [
    "executeAdmin()",
    "executeChecks()",
    "executeFill()",
    "executeLogin()",
    "executePassword()",
    "executeViaHelper()",
  ]);
  assert.deepEqual(kinds("sym"), ["getCred", "getPass"]);
});

test("test titles: [ST-1-TC01]:, [TC001] and T2113: all map to a manual test case; it.skip counts", () => {
  const graph = JSON.parse(run("--json").stdout);
  const tests = graph.nodes
    .filter((n) => n.kind === "test")
    .map((n) => n.name)
    .sort();
  assert.deepEqual(tests, [
    "ST-1-TC01",
    "ST-1-TC02",
    "ST-1-TC04",
    "ST-1-TC05",
    "ST-1-TC06",
    "ST-2-TC01",
    "ST-2-TC02",
    "ST-2-TC03",
    "ST-2-TC04",
    "ST-2-TC05",
    "ST-2-TC06",
    "ST-3-TC07",
    "T2113",
    "TC001",
  ]);
  // Manual test cases are the files named by an ID: not ST-1.md (the story mirror), test-plan.md
  // or T2113-notes.md.
  const tcs = graph.nodes
    .filter((n) => n.kind === "tc")
    .map((n) => n.name)
    .sort();
  assert.deepEqual(tcs, [
    "ST-1-TC01",
    "ST-1-TC02",
    "ST-1-TC03",
    "ST-1-TC04",
    "ST-1-TC05",
    "ST-1-TC06",
    "T2113",
    "TC001",
  ]);
  assert.deepEqual(affected("ST-3").tests, ["T2113", "TC001"]);
});

test("--affected answers carry file:line, a wdio command, manual TCs and setup", () => {
  const { answer } = affected("genericSetValue");
  assert.deepEqual(answer.tests[0], {
    id: "ST-1-TC02",
    title: "Fills the email.",
    file: "app/apps/X/test/specs/login/login.spec.ts",
    line: 12,
    notReady: ["PRE-02"],
    conflicts: [],
  });
  assert.deepEqual(answer.specs, [
    "apps/X/test/specs/forms/forms.spec.ts",
    "apps/X/test/specs/login/hooks.spec.ts",
    "apps/X/test/specs/login/login.spec.ts",
  ]);
  assert.deepEqual(answer.manualTestCases, ["ST-1-TC02", "ST-1-TC04", "T2113", "TC001"]);
  assert.deepEqual(answer.setupNeeded, { "PRE-02": 2 });
  assert.match(answer.note, /verify/);
  const text = run("--affected", "genericSetValue").stdout;
  assert.match(
    text,
    /npx wdio run \.\/config\/wdio\.conf\.ts --spec apps\/X\/test\/specs\/forms\/forms\.spec\.ts --spec /,
  );
  assert.doesNotMatch(text, /playwright/);
  assert.deepEqual(affected("ST-1").tests, [
    "ST-1-TC01",
    "ST-1-TC02",
    "ST-1-TC04",
    "ST-1-TC05",
    "ST-1-TC06",
  ]);
});

test("file:line inside a body resolves to the innermost item around it", () => {
  // LoginPage.ts line 30 is inside fillEmail().
  const { answer, tests } = affected("apps/X/pageObjects/login/LoginPage.ts:30");
  assert.deepEqual(
    answer.matched.map((m) => m.label),
    [".fillEmail()"],
  );
  assert.deepEqual(tests, ["ST-1-TC02", "ST-1-TC04", "T2113", "TC001"]);
});

test("a shared-package function nothing uses: no tests (exit 0); an unknown name: exit 2", () => {
  assert.deepEqual(affected("genericSelectByValue").tests, []);
  const r = run("--affected", "genericSelectDropdown");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /nothing matches/);
});

test("file:line in a file the map read, on code it does not track: exit 2, not a typo", () => {
  // executeHelpers.ts line 2 is inside buildInput(): not a BF, and it uses nothing shared.
  const r = run("--affected", "apps/X/businessFunction/loginBusinessFunction/executeHelpers.ts:2");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /executeHelpers\.ts line 2 is in code the map does not track/);
  assert.doesNotMatch(r.stderr, /nothing matches/);
  assert.match(run("--affected", "apps/X/nope.ts:2").stderr, /nothing matches/);
});

test("knowledge: conflict with the expected data, not-ready tests (T-IDs count), manual-only TC", () => {
  const graph = JSON.parse(run("--json").stdout);
  const node = (id) => graph.nodes.find((n) => n.id === id);
  assert.deepEqual(node("small-app:test:ST-1-TC01").conflicts, [
    'app-knowledge says "Hello there, user"; login.json expects "Welcome back" (message)',
  ]);
  assert.deepEqual(node("small-app:test:ST-1-TC02").notready, ["PRE-02"]);
  // "Needed by: ST-1 TC02, T2113": a bare Zephyr-style ID is an exact ID, not free text.
  assert.deepEqual(node("small-app:test:T2113").notready, ["PRE-02"]);
  assert.deepEqual(node("small-app:test:ST-1-TC01").broad, ["PRE-01"]);
  assert.equal(node("small-app:tc:ST-1-TC03").flag, "manual only (Automation Candidate: N/A)");
  assert.equal(node("small-app:know:story:ST-1").flag, "1 open question(s)");
});

test("knowledge: manual cases are read from test-cases/ and from the flat story folder", () => {
  const graph = JSON.parse(run("--json").stdout);
  const tcs = graph.nodes.filter((n) => n.kind === "tc").map((n) => [n.name, n.file]);
  assert.deepEqual(tcs.map(([name]) => name).sort(), [
    "ST-1-TC01",
    "ST-1-TC02",
    "ST-1-TC03",
    "ST-1-TC04",
    "ST-1-TC05",
    "ST-1-TC06",
    "T2113",
    "TC001",
  ]);
  const where = Object.fromEntries(tcs.map(([n, f]) => [n, path.basename(path.dirname(f))]));
  assert.equal(where["ST-1-TC01"], "test-cases");
  assert.equal(where["ST-1-TC06"], "ST-1");
  // Zephyr-style names are found in either place too.
  assert.equal(where["TC001"], "test-cases");
  assert.equal(where["T2113"], "ST-3");
});

test("the shared packages are found by repository, not scope; other packages are not read", () => {
  const graph = JSON.parse(run("--json").stdout);
  const files = new Set(graph.nodes.filter((n) => n.kind === "wc").map((n) => n.file));
  assert.ok(
    [...files].every(
      (f) =>
        f.startsWith("app/node_modules/@other/core/src/") ||
        f.startsWith("app/node_modules/@other/wdio/src/"),
    ),
    [...files].join("\n"),
  );
  const only = run("--packages", "@other/wdio", "--affected", "genericClick", "--json");
  assert.equal(only.status, 0, only.stderr);
  const none = run("--packages", "@other/wdio", "--affected", "helper", "--json");
  assert.equal(
    none.status,
    2,
    "core is not read with --packages @other/wdio, so its function is unknown",
  );
});
test("a shared package installed without src/ is a setup error, not a silent gap", () => {
  const bare = path.join(dir, "bare");
  writeSmallApp(bare, { coreWithoutSrc: true });
  const r = spawnSync(process.execPath, [cli, "--app", bare, "--json"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /@other\/core@1\.0\.0 ship no src\//);
});

test("usage errors exit 2", () => {
  assert.equal(spawnSync(process.execPath, [cli, "--json"], { encoding: "utf8" }).status, 2);
  assert.equal(run().status, 2, "nothing to do");
  assert.equal(run("--bogus").status, 2);
  assert.equal(spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" }).status, 0);
});

test("the page embeds the payload safely and the reuse catalog counts direct users", () => {
  const out = path.join(dir, "page", "map.html");
  const r = run("--out", out);
  assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(out, "utf8");
  const blob = /const DATA = (\{.*?\});\n/s.exec(html)[1];
  // The fixture plants "</script>", "é" and U+2028 in an app-knowledge fact: all escaped.
  assert.ok(!blob.includes("<"), "no raw < in the embedded JSON");
  assert.ok(/^[\x20-\x7e]*$/.test(blob), "only printable ASCII in the embedded JSON");
  const data = JSON.parse(blob);
  const fact = data.nodes.find((n) => n.kind === "fact" && n.sub.startsWith("Shows"));
  assert.equal(fact.sub, `Shows "</script><b>café</b>" then${LINE_SEPARATOR}a line separator`);
  assert.ok(data.kinds.includes("link") && data.kinds.includes("know-text"));
  const ui = data.reuse.find((x) => x.pkg === "@other/wdio" && x.sub === "ui");
  assert.equal(ui.names.genericClick, 4); // clickSubmit, readBanner, readToast, clickBadge
  assert.equal(ui.names.genericSelectByValue, 0);
  assert.ok(!data.reuse.some((x) => x.sub === ""), "the root entry is skipped");
  assert.ok(data.nodes.every((n) => !("file" in n) && Number.isInteger(n.i)));
  // The page tells the reader how to run the affected specs on mobile, not with Playwright.
  assert.ok(html.includes("npx wdio run ./config/wdio.conf.ts"));
  assert.ok(!html.includes("playwright test"));
});

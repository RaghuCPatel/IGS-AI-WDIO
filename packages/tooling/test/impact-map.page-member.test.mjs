// Page.member names (tooling 0.6.0, decision 2026-10-16): the cases the M6 review (pr-review,
// 2026-10-16) found untested — an override two levels down, a method named by a string literal,
// two locator tables in one file, a file whose name is not its class's, index.ts, a locator and
// a method of one name, two locators with one Page.key, a half-tagged locator, Page Object names
// used three times. Each probe Page Object is added to the small fixture app.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "..", "scripts", "impact-map.mjs");
const lines = (...l) => `${l.join("\n")}\n`;
let dir;
let app;
let graph;
let conventions;

const PROBES = {
  // A → Mid (overrides tap and, by a string-literal name, other) → Leaf (inherits Mid's).
  "deep/Deep.ts": lines(
    'import { UI } from "utilities/ui";',
    "",
    'const DEEP_LOCATORS = { btn: "~deep_btn" };',
    "",
    "export class PageA {",
    "  async tap(): Promise<void> {",
    "    await UI.genericClick($(DEEP_LOCATORS.btn));",
    "  }",
    "  async other(): Promise<void> {",
    "    await UI.genericClick($(DEEP_LOCATORS.btn));",
    "  }",
    "}",
    "export class Mid extends PageA {",
    "  async tap(): Promise<void> {",
    "    await UI.genericClick($(DEEP_LOCATORS.btn));",
    "  }",
    '  async "other"(): Promise<void> {}',
    "}",
    "export class Leaf extends Mid {}",
  ),
  // Two tables in one file, each read by its own class: two IDs, PageC.email and PageD.email.
  "multi/Multi.ts": lines(
    'import { UI } from "utilities/ui";',
    "",
    'const C_LOCATORS = { email: "~c_email" };',
    'const D_LOCATORS = { email: "~d_email" };',
    "",
    "export class PageC {",
    "  get email() {",
    "    return $(C_LOCATORS.email);",
    "  }",
    "  async fillC(): Promise<void> {",
    '    await UI.genericSetValue(this.email, "x");',
    "  }",
    "}",
    "export class PageD {",
    "  async fillD(): Promise<void> {",
    '    await UI.genericSetValue($(D_LOCATORS.email), "y");',
    "  }",
    "}",
  ),
  // A file whose name is not its class's.
  "screen/screen.ts": lines(
    'import { UI } from "utilities/ui";',
    "",
    'const SCREEN_LOCATORS = { title: "~screen_title" };',
    "",
    "export class ScreenPage {",
    "  async readTitle(): Promise<void> {",
    "    await UI.genericClick($(SCREEN_LOCATORS.title));",
    "  }",
    "}",
  ),
  // A barrel-style index.ts: its name is no owner.
  "home/index.ts": lines(
    'import { UI } from "utilities/ui";',
    "",
    'const HOME_LOCATORS = { banner: "~home_banner" };',
    "",
    "export class HomePage {",
    "  async readBanner(): Promise<void> {",
    "    await UI.genericClick($(HOME_LOCATORS.banner));",
    "  }",
    "}",
  ),
  // A locator and a method of one name.
  "clash/ClashPage.ts": lines(
    'import { UI } from "utilities/ui";',
    "",
    'const CLASH_LOCATORS = { login: "~clash_login" };',
    "",
    "export class ClashPage {",
    "  async login(): Promise<void> {",
    "    await UI.genericClick($(CLASH_LOCATORS.login));",
    "  }",
    "}",
  ),
  // Two locators one class reads under one key: one Page.key for two elements.
  "twice/PageE.ts": lines(
    'import { UI } from "utilities/ui";',
    "",
    'const E1_LOCATORS = { x: "~e1_x" };',
    'const E2_LOCATORS = { x: "~e2_x" };',
    "",
    "export class PageE {",
    "  async a(): Promise<void> {",
    "    await UI.genericClick($(E1_LOCATORS.x));",
    "  }",
    "  async b(): Promise<void> {",
    "    await UI.genericClick($(E2_LOCATORS.x));",
    "  }",
    "}",
  ),
  // Tagged on Android only.
  "partial/PartialPage.ts": lines(
    'import { UI } from "utilities/ui";',
    'import { getPlatform } from "utilities/platform";',
    "",
    "const P_LOCATORS = {",
    "  android: {",
    '    go: "~p_go_android", // EI9',
    "  },",
    "  ios: {",
    '    go: "~p_go_ios",',
    "  },",
    "};",
    "",
    "export class PartialPage {",
    "  private L = P_LOCATORS[getPlatform()];",
    "  async go(): Promise<void> {",
    "    await UI.genericClick($(this.L.go));",
    "  }",
    "}",
  ),
  // Page Object names: a file named after another class (PageC), and one class name three times.
  "names/PageC.ts": lines("export class Other {", "  async noop(): Promise<void> {}", "}"),
  "names/one/Triple.ts": lines("export class Triple {", "  async t1(): Promise<void> {}", "}"),
  "names/two/Triple.ts": lines("export class Triple {", "  async t2(): Promise<void> {}", "}"),
  "names/three/Triple.ts": lines("export class Triple {", "  async t3(): Promise<void> {}", "}"),
};

const run = (...args) =>
  spawnSync(process.execPath, [cli, "--app", app, ...args], { cwd: dir, encoding: "utf8" });

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-member-"));
  app = path.join(dir, "app");
  writeSmallApp(app);
  for (const [rel, text] of Object.entries(PROBES)) {
    const file = path.join(app, "apps", "X", "pageObjects", "probe", rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const r = run("--json");
  assert.equal(r.status, 0, r.stderr);
  graph = JSON.parse(r.stdout);
  conventions = run("--check-conventions").stderr;
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const po = (cls, name) =>
  graph.nodes.find((n) => n.kind === "po" && n.name === name && n.owners?.[0] === cls);
const loc = (label) => graph.nodes.find((n) => n.kind === "loc" && n.label === label);
const matched = (q) => {
  const r = run("--affected", q, "--json");
  assert.equal(r.status, 0, r.stderr);
  const answer = JSON.parse(r.stdout);
  return { labels: answer.matched.map((m) => m.label).sort(), ambiguous: answer.ambiguous };
};

test("an override stops ownership along the whole chain, not one level down", () => {
  // PageA.tap is overridden by Mid, so neither Mid nor Leaf (which inherits Mid's) owns it.
  assert.deepEqual(po("PageA", "tap").owners, ["PageA", "Deep"]);
  assert.deepEqual(po("Mid", "tap").owners, ["Mid", "Leaf", "Deep"]);
  const leaf = matched("Leaf.tap");
  assert.equal(leaf.labels.length, 1, "Leaf.tap names Mid's tap only");
  assert.equal(leaf.ambiguous, undefined);
});

test('a method overridden by a string-literal name ("other") is not owned past the override', () => {
  assert.deepEqual(po("PageA", "other").owners, ["PageA", "Deep"]);
});

test("two tables in one file keep two IDs: owners are the classes that read each table", () => {
  assert.ok(loc("PageC.email"), "C_LOCATORS.email is PageC.email");
  assert.ok(loc("PageD.email"), "D_LOCATORS.email is PageD.email");
  assert.equal(matched("PageD.email").labels.length, 1);
  assert.equal(matched("PageC.email").labels.length, 1);
});

test("the file-name form names the file's items; a name shared by two is flagged ambiguous", () => {
  const multi = matched("Multi.email");
  assert.deepEqual(multi.labels, ["PageC.email", "PageD.email"]);
  assert.match(multi.ambiguous, /names 2 items/);
  const deep = matched("Deep.tap");
  assert.equal(deep.labels.length, 2);
  assert.ok(deep.ambiguous);
});

test("a file named unlike its class: both names own its items; index.ts is no owner", () => {
  assert.deepEqual(loc("ScreenPage.title").owners, ["ScreenPage", "screen"]);
  assert.deepEqual(matched("screen.title").labels, ["ScreenPage.title"]);
  assert.deepEqual(loc("HomePage.banner").owners, ["HomePage"]);
  const r = run("--affected", "index.banner", "--json");
  assert.equal(r.status, 2, "index is not a Page Object name");
});

test("a locator and a method of one name: an ambiguous answer, and a page-member-clash warning", () => {
  const clash = matched("ClashPage.login");
  assert.equal(clash.labels.length, 2);
  assert.match(
    clash.ambiguous,
    /loc ClashPage\.login.*po \.login\(\)|po \.login\(\).*loc ClashPage\.login/,
  );
  assert.match(
    conventions,
    /ClashPage\.ts:3 \[page-member-clash\] ClashPage\.login names both this locator and the method at .*ClashPage\.ts:6/,
  );
});

test("two locators with one Page.key: a locator-id warning at the second", () => {
  assert.match(
    conventions,
    /PageE\.ts:4 \[locator-id\] locator ID PageE\.x also names the locator at .*PageE\.ts:3/,
  );
});

test("a locator tagged on one platform only: a locator-ei-partial warning naming the other", () => {
  assert.match(
    conventions,
    /PartialPage\.ts:9 \[locator-ei-partial\] locator PartialPage\.go is tagged EI9 on one platform but not on ios/,
  );
});

test("Page Object names: a file named after another class, and a class name used three times", () => {
  const nameWarnings = conventions.split(/\r?\n/).filter((l) => l.includes("[page-object-name]"));
  // PageC: class PageC (Multi.ts) and file PageC.ts — once. Triple: three classes — the later
  // two, once each.
  assert.equal(nameWarnings.filter((l) => /Page Object name PageC /.test(l)).length, 1);
  const triple = nameWarnings.filter((l) => /Page Object name Triple /.test(l));
  assert.equal(triple.length, 2, triple.join("\n"));
  assert.equal(new Set(triple).size, 2, "each reported once");
});

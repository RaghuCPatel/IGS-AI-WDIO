// igs-test-suites: a suite list (JSON, one row per Zephyr test-case key) in place of a tag on
// every test. Sync and check against the `it(…)` specs, nested suites, the TC_GREP value, the
// Excel round trip, and `run` starting WebdriverIO with TC_GREP set.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import ExcelJS from "exceljs";

const root = path.join(import.meta.dirname, "..");
const cli = path.join(root, "scripts", "test-suites.mjs");

/**
 * The wdio config's TC_GREP handling: the real `userGrep` from @igs/mobile-wdio's build when
 * it is there, else the same rule (packages/wdio/src/config/testSplit.ts: escape every "[" and
 * "]", the rest is a regular expression).
 */
const wdioDist = path.join(root, "..", "wdio", "dist", "index.js");
const userGrep = fs.existsSync(wdioDist)
  ? (await import(pathToFileURL(wdioDist).href)).userGrep
  : (raw) => raw.replace(/[[\]]/g, "\\$&");

// Three tests pushed to Zephyr (key in the title), one not pushed yet, one with another ID form,
// one with no ID. Priority comes from an @P word in the title or a { tag } argument.
const SPEC = [
  'describe("X", () => {',
  '  it("[T101] [ST-1-TC01]: first   test @P0", async () => {});',
  '  it("[T123] [ST-1-TC02] second", async () => {});',
  '  it.skip("[T201] [ST-2-TC01]: third", { tag: ["@P2"] }, async () => {});',
  '  it("[ST-3-TC09]: not pushed yet", async () => {});',
  '  it("[TC001] legacy id form", async () => {});',
  '  it("no id here", async () => {});',
  "});",
  "",
].join("\n");

/** A temp app repo: framework.config.json, one spec, a package.json, a wdio config. */
const repo = (spec = SPEC) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "suites-"));
  fs.writeFileSync(
    path.join(dir, "framework.config.json"),
    JSON.stringify({ utilitiesDir: "utilities", apps: [{ name: "X" }] }),
  );
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "app" }));
  fs.mkdirSync(path.join(dir, "config"));
  fs.writeFileSync(path.join(dir, "config", "wdio.conf.ts"), "export const config = {};\n");
  writeSpec(dir, spec);
  return dir;
};
const writeSpec = (dir, text, name = "a.spec.ts") => {
  fs.mkdirSync(path.join(dir, "apps", "X", "tests"), { recursive: true });
  fs.writeFileSync(path.join(dir, "apps", "X", "tests", name), text);
};
const run = (dir, ...args) => spawnSync("node", [cli, ...args], { cwd: dir, encoding: "utf8" });
const listOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, "test-suites.json"), "utf8"));
const setSuites = (dir, bySuite) => {
  const l = listOf(dir);
  for (const t of l.tests) if (bySuite[t.id]) t.suite = bySuite[t.id];
  fs.writeFileSync(path.join(dir, "test-suites.json"), JSON.stringify(l, null, 2));
};
const ids = (dir, suite) => run(dir, "list", suite).stdout.trim().split("\n").filter(Boolean);

test("sync lists every it() pushed to Zephyr, keyed PROJECT-T<n>, in the default suite", () => {
  const dir = repo();
  const r = run(dir, "sync");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /3 added \(suite Regression\)/);
  assert.match(r.stdout, /1 test\(s\) not in Zephyr yet, so in no suite: ST-3 \(1\)/);
  assert.match(r.stdout, /1 test\(s\) with an ID but no MTC-ID/);
  assert.match(r.stdout, /1 test\(s\) without an ID in the title/);
  const l = listOf(dir);
  assert.deepEqual(l.suites, ["Smoke", "Sanity", "Regression"]);
  assert.match(l.$schema, /@igs\/mobile-tooling\/schemas\/test-suites\.schema\.json$/);
  assert.deepEqual(
    l.tests.map((t) => [t.id, t.caseId, t.description, t.priority, t.suite]),
    [
      ["ST-T101", "ST-1-TC01", "first test", "P0", "Regression"],
      ["ST-T123", "ST-1-TC02", "second", "", "Regression"],
      ["ST-T201", "ST-2-TC01", "third", "P2", "Regression"],
    ],
  );
  const check = run(dir, "check", "--strict");
  assert.equal(check.status, 0, "untitled / not-in-Zephyr tests are information, not problems");
  assert.match(check.stdout, /✅ .*3 tests listed — Smoke 0 · Sanity 0 · Regression 3/);
});

test("suites nest: Smoke ⊂ Sanity ⊂ Regression; None is in no suite", () => {
  const dir = repo();
  run(dir, "sync");
  setSuites(dir, { "ST-T101": "Smoke", "ST-T123": "Sanity", "ST-T201": "None" });
  assert.deepEqual(ids(dir, "smoke"), ["ST-T101"]);
  assert.deepEqual(ids(dir, "Sanity"), ["ST-T101", "ST-T123"]);
  assert.deepEqual(ids(dir, "REGRESSION"), ["ST-T101", "ST-T123"]);
});

test("grep gives a TC_GREP value: through the wdio config it matches exactly the suite's keys", () => {
  const dir = repo();
  run(dir, "sync");
  setSuites(dir, { "ST-T101": "Smoke", "ST-T123": "Sanity", "ST-T201": "None" });
  const value = run(dir, "grep", "sanity").stdout.trim();
  assert.equal(value, "[(?:T101] [ST|T123] [ST)-", "raw brackets: userGrep escapes them");
  const re = new RegExp(userGrep(value));
  assert.ok(re.test("X [T101] [ST-1-TC01]: first test @P0"));
  assert.ok(re.test("X [T123] [ST-1-TC02] second"));
  assert.ok(!re.test("X [T201] [ST-2-TC01]: third"), "a None test");
  assert.ok(!re.test("X [T1011] [ST-1-TC05]: a longer key"));
  assert.ok(!re.test("X [T101] [OTHER-4-TC01]: same number, other project"));
  assert.ok(!re.test("X [ST-1-TC01]: no key"));
});

test("an unknown suite or an empty suite exits 2 (a run of no tests must not pass)", () => {
  const dir = repo();
  run(dir, "sync");
  const unknown = run(dir, "grep", "nightly");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /no suite "nightly".*Smoke, Sanity, Regression/);
  const empty = run(dir, "list", "smoke");
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /suite Smoke has no tests/);
});

test("check warns (exit 0) on drift, fails only with --strict; sync keeps the suite choices", () => {
  const dir = repo();
  run(dir, "sync");
  setSuites(dir, { "ST-T101": "Smoke" });
  writeSpec(
    dir,
    SPEC.replace(
      '  it.skip("[T201] [ST-2-TC01]: third", { tag: ["@P2"] }, async () => {});\n',
      "",
    ).replace("[ST-3-TC09]: not pushed yet", "[T301] [ST-3-TC09]: pushed now"),
  );
  const warn = run(dir, "check");
  assert.equal(warn.status, 0);
  assert.match(warn.stdout, /not in the list: ST-T301/);
  assert.match(warn.stdout, /test gone: ST-T201/);
  assert.equal(run(dir, "check", "--strict").status, 1);

  run(dir, "sync");
  let l = listOf(dir);
  assert.equal(l.tests.find((t) => t.id === "ST-T101").suite, "Smoke", "choice kept");
  assert.equal(l.tests.find((t) => t.id === "ST-T301").suite, "Regression", "new key added");
  assert.ok(
    l.tests.some((t) => t.id === "ST-T201"),
    "a gone test is kept without --prune",
  );
  run(dir, "sync", "--prune");
  l = listOf(dir);
  assert.ok(!l.tests.some((t) => t.id === "ST-T201"));
  assert.equal(run(dir, "check", "--strict").status, 0);
});

test("check reports a suite value that is not a suite", () => {
  const dir = repo();
  run(dir, "sync");
  setSuites(dir, { "ST-T123": "Nightly" });
  const r = run(dir, "check", "--strict");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /bad suite "Nightly" for ST-T123/);
});

test("export writes a Suite drop-down; import reads only Suite back, all or nothing", async () => {
  const dir = repo();
  run(dir, "sync");
  const xlsx = path.join(dir, "suites.xlsx");
  assert.equal(run(dir, "export", "--out", "suites.xlsx").status, 0);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsx);
  const ws = wb.getWorksheet("Test suites");
  assert.deepEqual(ws.getRow(1).values.slice(1), [
    "Zephyr key",
    "Suite",
    "Priority",
    "Description",
    "Case ID",
    "App",
    "Spec",
  ]);
  assert.deepEqual(ws.getCell("B2").dataValidation.formulae, ['"Smoke,Sanity,Regression,None"']);

  ws.getCell("B2").value = "smoke";
  ws.getCell("B4").value = "None";
  ws.getCell("D3").value = "edited description";
  await wb.xlsx.writeFile(xlsx);

  const before = fs.readFileSync(path.join(dir, "test-suites.json"), "utf8");
  const dry = run(dir, "import", "suites.xlsx", "--dry-run");
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /ST-T101: Regression → Smoke/);
  assert.equal(fs.readFileSync(path.join(dir, "test-suites.json"), "utf8"), before);

  assert.equal(run(dir, "import", "suites.xlsx").status, 0);
  const l = listOf(dir);
  const row = (id) => l.tests.find((t) => t.id === id);
  assert.equal(row("ST-T101").suite, "Smoke");
  assert.equal(row("ST-T201").suite, "None");
  assert.equal(row("ST-T123").description, "second");

  ws.getCell("B3").value = "Nightly";
  ws.getCell("A4").value = "ST-T999";
  await wb.xlsx.writeFile(xlsx);
  const after = fs.readFileSync(path.join(dir, "test-suites.json"), "utf8");
  const bad = run(dir, "import", "suites.xlsx");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /ST-T123: "Nightly" is not one of/);
  assert.match(bad.stderr, /ST-T999: not in test-suites\.json/);
  assert.equal(fs.readFileSync(path.join(dir, "test-suites.json"), "utf8"), after);
});

test("an empty list (no specs yet) syncs, checks and exports a valid sheet", async () => {
  const dir = repo("");
  assert.equal(run(dir, "sync").status, 0);
  assert.deepEqual(listOf(dir).tests, []);
  assert.equal(run(dir, "check", "--strict").status, 0);
  assert.equal(run(dir, "export", "--out", "empty.xlsx").status, 0);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(dir, "empty.xlsx"));
  assert.equal(wb.getWorksheet("Test suites").getCell("A1").value, "Zephyr key");
  assert.equal(run(dir, "import", "empty.xlsx").status, 0);
});

test("run starts wdio with TC_GREP set, without a shell, and passes the config and extra args", () => {
  const dir = repo();
  run(dir, "sync");
  setSuites(dir, { "ST-T101": "Smoke", "ST-T123": "Smoke" });
  // A stand-in @wdio/cli whose bin records its arguments and TC_GREP.
  const pkg = path.join(dir, "node_modules", "@wdio", "cli");
  fs.mkdirSync(path.join(pkg, "bin"), { recursive: true });
  fs.writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({
      name: "@wdio/cli",
      bin: { wdio: "./bin/wdio.js" },
      exports: { ".": "./x.js" },
    }),
  );
  fs.writeFileSync(
    path.join(pkg, "bin", "wdio.js"),
    'require("fs").writeFileSync("args.json", JSON.stringify({ argv: process.argv.slice(2), grep: process.env.TC_GREP }));\n',
  );
  const r = run(dir, "run", "smoke", "--", "--spec", "apps/X/tests/a.spec.ts");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /▶ Smoke: 2 tests/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "args.json"), "utf8")), {
    argv: ["run", "config/wdio.conf.ts", "--spec", "apps/X/tests/a.spec.ts"],
    grep: "[(?:T101] [ST|T123] [ST)-",
  });
  const other = run(dir, "run", "smoke", "--config", "config/missing.conf.ts");
  assert.equal(other.status, 2);
  assert.match(other.stderr, /no wdio config at config\/missing\.conf\.ts/);
});

test("sync --story adds and refreshes only that story's tests; other rows stay as they are", () => {
  const dir = repo();
  // The list already holds ST-T201 (story ST-2) with a person's suite and a stale description.
  fs.writeFileSync(
    path.join(dir, "test-suites.json"),
    JSON.stringify({
      suites: ["Smoke", "Sanity", "Regression"],
      defaultSuite: "Regression",
      tests: [
        {
          id: "ST-T201",
          caseId: "ST-2-TC01",
          app: "X",
          description: "old text",
          spec: "apps/X/tests/a.spec.ts",
          priority: "P2",
          suite: "Smoke",
        },
      ],
    }),
  );
  const r = run(dir, "sync", "--story", "st-1");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\(scope: story ST-1\): 3 rows — 2 added/);
  const l = listOf(dir);
  assert.deepEqual(
    l.tests.map((t) => [t.id, t.suite, t.description]),
    [
      ["ST-T101", "Regression", "first test"],
      ["ST-T123", "Regression", "second"],
      ["ST-T201", "Smoke", "old text"],
    ],
    "ST-2's row is out of scope: not refreshed",
  );
  // PROJ-1 never takes in PROJ-10: a story key matches the whole story ID.
  writeSpec(dir, '  test("[T999] [ST-10-TC01]: ten", async () => {});\n', "b.spec.ts");
  const again = run(dir, "sync", "--story", "ST-1");
  assert.match(again.stdout, /0 added/);
  assert.match(again.stdout, /1 other test\(s\) not in the list were left out/);
  assert.ok(!listOf(dir).tests.some((t) => t.id === "ST-T999"));
});

test("sync --keys adds only the named keys; --dry-run writes nothing; a bad key exits 2", () => {
  const dir = repo();
  const dry = run(dir, "sync", "--keys", "ST-T123,ST-T201", "--dry-run");
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /dry run, nothing written.*2 added/);
  assert.ok(!fs.existsSync(path.join(dir, "test-suites.json")));

  const r = run(dir, "sync", "--keys", "ST-T123", "--keys", "ST-T777");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /no test carries ST-T777/);
  assert.deepEqual(
    listOf(dir).tests.map((t) => t.id),
    ["ST-T123"],
  );

  const bad = run(dir, "sync", "--keys", "T123");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /not a Zephyr key: T123/);
  const badStory = run(dir, "sync", "--story", "ST-1-TC01");
  assert.equal(badStory.status, 2);
  assert.match(badStory.stderr, /not a story key/);
});

test("sync --story --prune removes only that story's gone rows", () => {
  const dir = repo();
  run(dir, "sync");
  // Both ST-1 tests and the ST-2 test deleted from the code.
  writeSpec(dir, 'describe("X", () => {});\n');
  const r = run(dir, "sync", "--story", "ST-1", "--prune");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2 removed/);
  assert.deepEqual(
    listOf(dir).tests.map((t) => t.id),
    ["ST-T201"],
  );
});

test("sync --story keeps every existing row in its place (no re-sort); new rows go at the end of an unsorted list", () => {
  const dir = repo();
  const row = (id, caseId, description, suite) => ({
    id,
    caseId,
    app: "X",
    description,
    spec: "apps/X/tests/a.spec.ts",
    priority: "P2",
    suite,
  });
  // Deliberately not in sort order, with a stale ST-1 row in the middle.
  const rows = [
    row("ST-T900", "ST-9-TC01", "zeta", "Smoke"),
    row("ST-T123", "ST-1-TC02", "stale text", "Sanity"),
    row("ST-T201", "ST-2-TC01", "old text", "Smoke"),
  ];
  fs.writeFileSync(
    path.join(dir, "test-suites.json"),
    JSON.stringify({
      suites: ["Smoke", "Sanity", "Regression"],
      defaultSuite: "Regression",
      tests: rows,
    }),
  );
  const r = run(dir, "sync", "--story", "ST-1");
  assert.equal(r.status, 0, r.stderr);
  const l = listOf(dir);
  assert.deepEqual(
    l.tests.map((t) => t.id),
    ["ST-T900", "ST-T123", "ST-T201", "ST-T101"],
    "existing order kept; the new row is appended",
  );
  assert.deepEqual(l.tests[0], rows[0], "an out-of-scope row is untouched");
  assert.deepEqual(l.tests[2], rows[2], "an out-of-scope row is untouched");
  assert.equal(l.tests[1].description, "second", "the story's row is refreshed where it stands");
  assert.equal(l.tests[1].suite, "Sanity", "the suite choice is kept");
});

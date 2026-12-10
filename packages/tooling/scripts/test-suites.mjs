#!/usr/bin/env node
// igs-test-suites — run tests by suite (Smoke, Sanity, Regression, …) from one list file
// instead of a tag on every test. Rows are keyed by the Zephyr test-case key (PROJECT-T1234), so
// only tests whose title carries their key (pushed to Zephyr) can be in a suite. Run from the
// repo root.
//
//   sync [--prune] [--story <KEY,…>] [--keys <KEY,…>] [--dry-run]
//                            add new tests to the list (in its defaultSuite), refresh the
//                            case ID / description / spec / priority columns; --prune drops rows whose
//                            test is gone. --story / --keys limit all of it to the tests of these
//                            stories (case IDs <STORY>-TC<n>) / these Zephyr keys; every other row
//                            stays as it is, in place (no re-sort). --dry-run prints the changes and writes nothing
//   check [--strict]         report tests missing from the list, rows whose test is gone, bad
//                            suite values; exit 0 (warnings) unless --strict
//   list <suite>             the Zephyr keys that run in <suite>, one per line
//   grep <suite>             a TC_GREP value for <suite> (brackets raw: the wdio config escapes them)
//   run <suite> [-- args…]   wdio run <config> [args…] with TC_GREP=<value>; --config <file>
//                            (default config/wdio.conf.ts)
//   export [--out <file>]    the list as an .xlsx with a Suite drop-down (default test-suites.xlsx)
//   import <file> [--dry-run] read the Suite column of an edited .xlsx back into the list
//
// Options: --file <path> (default test-suites.json), --config <file> (run). Exit codes: 0 ok, 1 problems (check
// --strict, invalid import), 2 setup error (bad list, unknown suite, empty suite).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readFrameworkApps } from "./lib/framework-config.mjs";
import {
  DEFAULT_FILE,
  NO_SUITE,
  checkList,
  findTests,
  grepFor,
  idsIn,
  readList,
  scopeFilter,
  suiteName,
  syncList,
  writeList,
} from "./test-suites/list.mjs";

const argv = process.argv.slice(2);
const dashDash = argv.indexOf("--");
const own = dashDash === -1 ? argv : argv.slice(0, dashDash);
const passThrough = dashDash === -1 ? [] : argv.slice(dashDash + 1);
const flag = (name) => own.includes(name);
const option = (name) => {
  const i = own.indexOf(name);
  return i === -1 ? undefined : own[i + 1];
};
const VALUE_OPTIONS = ["--file", "--out", "--config", "--story", "--keys"];
const positional = own.filter((a, i) => !a.startsWith("--") && !VALUE_OPTIONS.includes(own[i - 1]));
/** A comma-separated option's values, upper-cased; repeat the option to add more. */
const listOption = (name) =>
  own
    .flatMap((a, i) => (own[i - 1] === name ? a.split(",") : []))
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
const [command, arg] = positional;
const file = path.resolve(option("--file") ?? DEFAULT_FILE);
const shown = path.relative(process.cwd(), file) || file;

const fail = (code, msg) => {
  console.error(`❌ ${msg}`);
  process.exit(code);
};

const USAGE = `Usage: npx igs-test-suites <sync|check|list|grep|run|export|import> [suite|file] [options]
  sync [--prune] [--story <KEY,…>] [--keys <KEY,…>] [--dry-run] · check [--strict]
  list <suite> · grep <suite> · run <suite> [--config <file>] [-- wdio args]
  export [--out test-suites.xlsx] · import <file.xlsx> [--dry-run] · --file <list> (default ${DEFAULT_FILE})`;

if (!command || flag("--help") || flag("-h")) {
  console.log(USAGE);
  process.exit(command ? 0 : 2);
}

let list;
try {
  list = readList(file);
} catch (e) {
  fail(2, e instanceof Error ? e.message : String(e));
}

/** The list's suite named `name`, or exit 2 listing the suites. */
const needSuite = (name) => {
  if (!name) fail(2, `name a suite: ${list.suites.join(", ")}`);
  const s = suiteName(list, name);
  if (!s) fail(2, `no suite "${name}" in ${shown}; suites: ${list.suites.join(", ")}`);
  return s;
};

/** The IDs in `suite`, or exit 2 when none (a run with no test would pass silently). */
const needIds = (suite) => {
  const ids = idsIn(list, suite);
  if (!ids.length) fail(2, `suite ${suite} has no tests in ${shown}`);
  return ids;
};

const scan = () => findTests(process.cwd(), readFrameworkApps());

/** `@wdio/cli`'s bin (`bin.wdio`), found in node_modules from the repo root up, or null. */
const wdioBin = () => {
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    const pkg = path.join(d, "node_modules", "@wdio", "cli", "package.json");
    if (fs.existsSync(pkg)) {
      const bin = JSON.parse(fs.readFileSync(pkg, "utf8")).bin;
      const rel = typeof bin === "string" ? bin : bin?.wdio;
      return rel ? path.join(path.dirname(pkg), rel) : null;
    }
    if (path.dirname(d) === d) return null;
  }
};

/**
 * Tests not pushed to Zephyr yet have no key, so they cannot be in a suite: say so, per story.
 * Information, not a problem (never fails --strict): the key comes with push-to-zephyr.
 */
const notInZephyrNote = (notInZephyr) => {
  if (!notInZephyr.length) return;
  const byStory = new Map();
  for (const t of notInZephyr) {
    const story = t.caseId.replace(/-TC\d+$/, "");
    byStory.set(story, (byStory.get(story) ?? 0) + 1);
  }
  const stories = [...byStory].map(([s, n]) => `${s} (${n})`).join(", ");
  console.log(
    `ℹ️  ${notInZephyr.length} test(s) not in Zephyr yet, so in no suite: ${stories}. Push the cases (push-to-zephyr) so their titles get the key, then sync.`,
  );
};

switch (command) {
  case "sync": {
    const keys = listOption("--keys");
    const stories = listOption("--story");
    let only;
    try {
      only = scopeFilter({ keys, stories });
    } catch (e) {
      fail(2, e instanceof Error ? e.message : String(e));
    }
    const { tests, untitled, notInZephyr, noProject, duplicates } = scan();
    const r = syncList(list, tests, { prune: flag("--prune"), only });
    const dryRun = flag("--dry-run");
    if (!dryRun) writeList(file, r.list, { sort: !r.inPlace });
    const scope = only
      ? ` (scope: ${[...stories.map((s) => `story ${s}`), ...keys].join(", ")})`
      : "";
    console.log(
      `${dryRun ? "(dry run, nothing written) " : "✅ "}${shown}${scope}: ${r.list.tests.length} rows — ${r.added.length} added (suite ${list.defaultSuite}), ${r.updated.length} refreshed${flag("--prune") ? `, ${r.gone.length} removed` : ""}`,
    );
    if (only) {
      const missing = keys.filter((k) => !tests.some((t) => t.id === k));
      if (missing.length)
        console.log(`⚠️  no test carries ${missing.join(", ")}; nothing added for it`);
      for (const s of stories) {
        if (!tests.some((t) => t.caseId.replace(/-TC\d+$/, "") === s))
          console.log(`⚠️  no test with a Zephyr key for story ${s}; nothing added for it`);
      }
      if (r.skipped.length)
        console.log(
          `ℹ️  ${r.skipped.length} other test(s) not in the list were left out (out of scope)`,
        );
    }
    for (const t of r.added) console.log(`   + ${t.id}  ${t.spec}`);
    if (!flag("--prune") && r.gone.length) {
      console.log(`⚠️  ${r.gone.length} row(s) whose test is gone (kept; --prune removes them):`);
      for (const t of r.gone) console.log(`   - ${t.id}  ${t.spec}`);
    }
    notInZephyrNote(notInZephyr);
    if (noProject.length)
      console.log(
        `ℹ️  ${noProject.length} test(s) with an ID but no MTC-ID ([T2113] / [TC001] / T2113:) are not listed: a Zephyr key needs the story's project, from [STORY-TCnn]`,
      );
    if (untitled.length)
      console.log(`⚠️  ${untitled.length} test(s) without an ID in the title are not listed`);
    for (const d of duplicates)
      console.log(
        `⚠️  Zephyr key ${d.id} on two tests: ${d.spec}:${d.line} not listed (first: ${d.first})`,
      );
    break;
  }
  case "check": {
    const { tests, notInZephyr } = scan();
    const c = checkList(list, tests);
    const lines = [
      ...c.unlisted.map((t) => `not in the list: ${t.id} (${t.spec}:${t.line}) — run sync`),
      ...c.gone.map((t) => `test gone: ${t.id} (${t.spec}) — run sync --prune`),
      ...c.badSuite.map(
        (t) => `bad suite "${t.suite}" for ${t.id} — use ${[...list.suites, NO_SUITE].join(", ")}`,
      ),
      ...c.repeated.map((id) => `listed twice: ${id}`),
      ...(c.stale.length ? [`${c.stale.length} row(s) out of date with the code — run sync`] : []),
      ...(c.badDefault ? [`defaultSuite "${c.badDefault}" is not a suite`] : []),
    ];
    if (!lines.length) {
      const counts = list.suites.map((s) => `${s} ${idsIn(list, s).length}`).join(" · ");
      console.log(`✅ ${shown}: ${list.tests.length} tests listed — ${counts}`);
      notInZephyrNote(notInZephyr);
      break;
    }
    const strict = flag("--strict");
    console.log(`${strict ? "❌" : "⚠️ "} ${shown}: ${lines.length} problem(s)`);
    for (const l of lines) console.log(`   ${l}`);
    notInZephyrNote(notInZephyr);
    if (strict) process.exit(1);
    break;
  }
  case "list": {
    for (const id of needIds(needSuite(arg))) console.log(id);
    break;
  }
  case "grep": {
    console.log(grepFor(needIds(needSuite(arg))));
    break;
  }
  case "run": {
    const suite = needSuite(arg);
    const ids = needIds(suite);
    // WebdriverIO's CLI started with Node, never through a shell: the value holds `|`, which
    // cmd.exe would read as a pipe. @wdio/cli's `exports` hide its bin, so it is found by folder.
    const cli = wdioBin();
    if (!cli) fail(2, "@wdio/cli is not installed in this repo");
    const config = option("--config") ?? "config/wdio.conf.ts";
    if (!fs.existsSync(path.resolve(config))) fail(2, `no wdio config at ${config} (--config)`);
    console.log(`▶ ${suite}: ${ids.length} tests`);
    const r = spawnSync(process.execPath, [cli, "run", config, ...passThrough], {
      stdio: "inherit",
      env: { ...process.env, TC_GREP: grepFor(ids) },
    });
    process.exit(r.status ?? 1);
    break;
  }
  case "export": {
    const { exportExcel } = await import("./test-suites/excel.mjs");
    const out = path.resolve(option("--out") ?? "test-suites.xlsx");
    await exportExcel(list, out);
    console.log(
      `✅ ${path.relative(process.cwd(), out)}: ${list.tests.length} rows — edit Suite, then: npx igs-test-suites import ${path.relative(process.cwd(), out)}`,
    );
    break;
  }
  case "import": {
    if (!arg) fail(2, "name the .xlsx file to import");
    const { readExcelChoices } = await import("./test-suites/excel.mjs");
    let choices;
    try {
      choices = await readExcelChoices(path.resolve(arg));
    } catch (e) {
      fail(2, e instanceof Error ? e.message : String(e));
    }
    const byId = new Map(list.tests.map((t) => [t.id, t]));
    const changes = [];
    const errors = [];
    for (const [id, typed] of choices) {
      const row = byId.get(id);
      if (!row) {
        errors.push(`${id}: not in ${shown} (new tests come from sync, not the sheet)`);
        continue;
      }
      const suite =
        typed.toLowerCase() === NO_SUITE.toLowerCase() ? NO_SUITE : suiteName(list, typed);
      if (!suite) {
        errors.push(`${id}: "${typed}" is not one of ${[...list.suites, NO_SUITE].join(", ")}`);
        continue;
      }
      if (suite !== row.suite) changes.push({ row, from: row.suite, to: suite });
    }
    if (errors.length) {
      console.error(`❌ ${arg}: ${errors.length} problem(s); nothing written`);
      for (const e of errors) console.error(`   ${e}`);
      process.exit(1);
    }
    for (const c of changes) console.log(`   ${c.row.id}: ${c.from} → ${c.to}`);
    if (flag("--dry-run")) {
      console.log(`(dry run) ${changes.length} suite change(s); nothing written`);
      break;
    }
    for (const c of changes) c.row.suite = c.to;
    writeList(file, list);
    console.log(`✅ ${shown}: ${changes.length} suite change(s) from ${arg}`);
    break;
  }
  default:
    fail(2, `unknown command "${command}"\n${USAGE}`);
}

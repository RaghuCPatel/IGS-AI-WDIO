#!/usr/bin/env node
/**
 * Impact map — which code a change affects, which tests to run, what already exists to reuse.
 * Traces mobile-common → app wiring → locator → Page Object method → Business Function → spec
 * test → manual test case → story → app-knowledge, from source (no build, no test run).
 *
 * Usage: npx igs-impact-map --app <repo> [--app <repo> …] [options]
 *   --app <repo>          an app repo (framework.config.json, tsconfig.json, package.json)
 *   --common <repo>       read the shared packages (mobile-common) from this checkout instead of
 *                         the app's node_modules (--web-common is the same option, old name)
 *   --packages <a,b>      the shared package names to read (default: the app's
 *                         dependencies from the same repository as this tool)
 *   --out <file.html>     write the page
 *   --json                print JSON to stdout: the --affected answer, or else the whole graph
 *   --affected <item>     what a change to <item> affects (function, locator Page.key or EI#
 *                         tag, PO method Page.member, BF, MTC-ID, story, PRE-##, file:line) — a
 *                         list to verify, not proof
 *   --changed <ref>       what the branch affects: every item its diff touches since the
 *                         merge base of <ref> and HEAD (working tree included), and the tests
 *                         those items reach — a list to verify, not proof
 *   --overlap <file|dir>  existing coverage: for each scenario of a test-plan.md (or each case
 *                         of a <STORY>-TC##.md file or folder), the existing manual cases of
 *                         other stories that look most like it, with score, shared terms,
 *                         Zephyr key and the automated test — candidates to read, not verdicts
 *   --check-conventions   report code the map can't place (exit 1 on an error); with
 *                         --changed, one ID on two items (an EI# tag, a Page.key, a Page
 *                         Object name) is an error when the diff touches either of them
 * Exit: 0 done · 1 convention errors (--check-conventions) · 2 bad usage, setup error, an
 * --affected item that matches nothing, a --changed ref with no merge base, or an --overlap
 * input with no scenarios.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { gitChanges } from "./impact-map/changes.mjs";
import { conventionFindings } from "./impact-map/conventions.mjs";
import { addKnowledge } from "./impact-map/knowledge.mjs";
import { overlap, readCases, readQueries } from "./impact-map/overlap.mjs";
import { findPackages, readApp, tsFiles } from "./impact-map/sources.mjs";

const fail = (msg) => {
  console.error(`❌ ${msg}`);
  process.exit(2);
};

// TypeScript is an optional peer dependency of the tooling package (only this command uses
// it), so a repo without it gets a clear message here instead of an install error elsewhere.
let ts;
try {
  ts = (await import("typescript")).default;
} catch {
  fail(
    "igs-impact-map needs the typescript package (5.x or 6.x): npm install --save-dev typescript",
  );
}
if (!/^[56]\./.test(ts.version)) {
  console.error(`⚠️  igs-impact-map is tested with TypeScript 5.x and 6.x; found ${ts.version}`);
}
const { buildCodeGraph } = await import("./impact-map/graph.mjs");
const {
  affected,
  affectedFrom,
  changedItems,
  fileLine,
  graphJson,
  pagePayload,
  prune,
  reuseCatalog,
} = await import("./impact-map/payload.mjs");
const { createProgram } = await import("./impact-map/program.mjs");

let opts;
try {
  opts = parseArgs({
    options: {
      app: { type: "string", multiple: true },
      common: { type: "string" },
      "web-common": { type: "string" },
      packages: { type: "string" },
      out: { type: "string" },
      json: { type: "boolean" },
      affected: { type: "string" },
      changed: { type: "string" },
      overlap: { type: "string" },
      "check-conventions": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  }).values;
} catch (e) {
  fail(`${e.message}\n   Run with --help for usage.`);
}
if (opts.help) {
  const src = fs.readFileSync(new URL(import.meta.url), "utf8");
  console.log(
    /\/\*\*([\s\S]*?)\*\//
      .exec(src)[1]
      .replace(/^ \* ?/gm, "")
      .trim(),
  );
  process.exit(0);
}
if (!opts.app?.length) fail("--app <repo> is required (run with --help for usage)");
if (
  !opts.out &&
  !opts.json &&
  !opts.affected &&
  !opts.changed &&
  !opts.overlap &&
  !opts["check-conventions"]
) {
  fail(
    "nothing to do: give --out <file.html>, --json, --affected <item>, --changed <ref>, --overlap <file> or --check-conventions",
  );
}
if (opts.affected && opts.changed) fail("give --affected <item> or --changed <ref>, not both");
if (opts.overlap && (opts.affected || opts.changed))
  fail("give --overlap <file> on its own, not with --affected or --changed");
// Read the scenarios before the (slow) graph build, so a bad input fails fast.
let queries;
if (opts.overlap) {
  try {
    queries = readQueries(opts.overlap);
  } catch (e) {
    fail(e.message);
  }
  if (!queries.scenarios.length) fail(`--overlap: no scenarios in ${opts.overlap}`);
}

const commonDir = opts.common ?? opts["web-common"];
const t0 = Date.now();
const cwd = process.cwd();
let apps;
let packages;
try {
  apps = opts.app.map((a) => readApp(a));
  const choice = {
    webCommon: commonDir && path.resolve(commonDir),
    packages: opts.packages
      ?.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
  // One copy of the shared packages for all apps: each app must install the same versions.
  const perApp = apps.map((a) => findPackages(a.dir, choice));
  packages = perApp[0];
  const versions = (list) => list.map((p) => `${p.name}@${version(p)}`).join(", ");
  for (const [i, list] of perApp.entries()) {
    if (versions(list) !== versions(packages)) {
      throw new Error(
        `${apps[i].dir} installs ${versions(list)}, ${apps[0].dir} ${versions(packages)}; pass --common <checkout>`,
      );
    }
  }
  if (!packages.length)
    throw new Error(
      "no shared packages found in the app's dependencies (use --packages or --common)",
    );
} catch (e) {
  fail(e.message);
}

// Read the diff before the (slow) graph build, so a bad ref fails fast.
let diffs = [];
if (opts.changed) {
  try {
    diffs = apps.map((a) => ({ app: a, ...gitChanges(a.dir, opts.changed) }));
  } catch (e) {
    fail(e.message);
  }
}
/** Whether the --changed diff added or changed this line. */
const touchedLines = new Map();
for (const { changes } of diffs) {
  for (const c of changes) touchedLines.set(path.resolve(c.file).toLowerCase(), new Set(c.lines));
}
const touched = (file, line) => !!touchedLines.get(path.resolve(file).toLowerCase())?.has(line);

const wcFiles = packages.flatMap((p) => tsFiles(p.src));
const { program, checker, resolve } = createProgram(packages, apps, wcFiles);
const code = buildCodeGraph({ program, checker, resolve, packages, apps, wcFiles });
const { graph: g } = code;
const knowledge = code.apps.map(({ app, testsHere }) => addKnowledge(g, app, testsHere));
const pruned = prune(g);

if (opts.out) {
  const reuse = reuseCatalog({ g, checker, program, packages, declId: code.declId });
  const wcLabel = commonDir ? path.basename(path.resolve(commonDir)) : "mobile-common";
  const repos = [wcLabel, ...apps.map((a) => a.name)];
  const commits = {
    [wcLabel]: commonDir
      ? gitHead(path.resolve(commonDir))
      : packages.map((p) => `${p.short} ${version(p)}`).join(", "),
    ...Object.fromEntries(apps.map((a) => [a.name, gitHead(a.dir)])),
  };
  // Safe inside <script>: "<" (so no "</script>") and every non-ASCII character are written
  // as JSON \uXXXX escapes, which also covers the U+2028/2029 line separators.
  const data = JSON.stringify(pagePayload(g, pruned, reuse, repos, commits)).replace(
    /[^\x20-\x3b\x3d-\x7e]/g,
    (c) => `${String.fromCharCode(92)}u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  const template = fs.readFileSync(new URL("./impact-map/page.html", import.meta.url), "utf8");
  // A reformatted page (e.g. "/*__DATA__*/ null") would otherwise be written with no data.
  if (!template.includes("/*__DATA__*/null"))
    fail("page.html has lost its /*__DATA__*/null placeholder");
  const out = path.resolve(opts.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(
    out,
    template.replace("/*__DATA__*/null", () => data),
  );
  const wcKept = pruned.ids.filter((id) => g.nodes.get(id).kind === "wc").length;
  console.error(
    `✅ wrote ${path.relative(cwd, out)}: ${pruned.ids.length} items (${wcKept} mobile-common), ` +
      `${pruned.edges.length} links, ${(fs.statSync(out).size / 1e6).toFixed(2)} MB, built in ${((Date.now() - t0) / 1000).toFixed(1)} s`,
  );
}

let exitCode = 0;
if (opts.affected) {
  // The whole graph, not the page's pruned set: a mobile-common function no app reaches
  // (yet) is a valid item whose answer is "no tests".
  const all = { ids: [...g.nodes.keys()], edges: [...g.edges.values()] };
  const answer = affected(g, all, opts.affected, cwd);
  if (!answer.matched.length) {
    // A line in a file the map read but in code it doesn't track — say so, so it doesn't read
    // as a typo (or as "nothing affected": callers of an untracked helper may still change).
    const fl = fileLine(opts.affected);
    const file = fl && [...wcFiles, ...apps.flatMap((a) => a.files)].find((f) => fl.names(f));
    if (file) {
      fail(
        `--affected: ${path.relative(cwd, file)} line ${fl.line} is in code the map does not track ` +
          "(outside every test, PO method, BF and mobile-common item, and using no mobile-common or " +
          "wiring code) - find its callers by hand",
      );
    }
    fail(`--affected: nothing matches "${opts.affected}"`);
  }
  if (opts.json) console.log(JSON.stringify(answer, null, 2));
  else printAffected(answer);
} else if (opts.changed) {
  const all = { ids: [...g.nodes.keys()], edges: [...g.edges.values()] };
  const ch = changedItems(
    g,
    all,
    diffs.flatMap((d) => d.changes),
    cwd,
    diffs.flatMap((d) => d.deleted),
  );
  const { matched: _starts, ...reach } = affectedFrom(
    g,
    all,
    ch.starts,
    `--changed ${opts.changed}`,
    cwd,
  );
  const answer = {
    ...reach,
    // A changed manual case is itself one to re-check, not only the cases its tests reach.
    manualTestCases: [
      ...new Set([
        ...reach.manualTestCases,
        ...ch.starts
          .filter((id) => g.nodes.get(id).kind === "tc")
          .map((id) => g.nodes.get(id).name),
      ]),
    ].sort(),
    base: diffs.map((d) => ({ app: d.app.name, ref: opts.changed, mergeBase: d.mergeBase })),
    changed: ch.items,
    removedTests: ch.removedTests,
    notTracked: ch.notTracked,
    unread: ch.unread,
    deleted: diffs.flatMap((d) => d.deleted.map((c) => shownPath(c.file))).sort(),
  };
  if (opts.json) console.log(JSON.stringify(answer, null, 2));
  else printChanged(answer);
} else if (opts.overlap) {
  const testOf = new Map(code.apps.flatMap(({ testsHere }) => [...testsHere]));
  const automated = (mtc) => {
    const n = testOf.has(mtc) && g.nodes.get(testOf.get(mtc));
    return n ? { file: shownPath(n.file), line: n.line } : null;
  };
  const cases = apps.flatMap((a) => readCases(a.dir, a.appNames));
  const scenarios = overlap(cases, queries, { automated }).map((s) => ({
    ...s,
    candidates: s.candidates.map((c) => ({ ...c, file: shownPath(c.file) })),
  }));
  const answer = {
    input: shownPath(path.resolve(opts.overlap)),
    story: queries.story,
    note:
      "Candidates to read, not verdicts: open each case before marking a scenario NEW, " +
      "DUPLICATE, EXTENDS, SUPERSEDES or REGRESSION. No candidate does not prove the scenario is new.",
    casesCompared: cases.filter((c) => c.story !== queries.story).length,
    scenarios,
  };
  if (opts.json) console.log(JSON.stringify(answer, null, 2));
  else printOverlap(answer);
} else if (opts.json) {
  console.log(JSON.stringify(graphJson(g, pruned, cwd)));
}

if (opts["check-conventions"]) {
  const findings = conventionFindings(
    code.findings,
    knowledge.flatMap((k) => k.freeTextNeededBy),
    cwd,
    knowledge.flatMap((k) => k.legacyStoryNotes),
    { touched, legacyBehaviour: knowledge.flatMap((k) => k.legacyBehaviour) },
  );
  for (const f of findings) {
    console.error(
      `${f.level === "error" ? "❌" : "⚠️ "} ${f.file}${f.line ? `:${f.line}` : ""} [${f.rule}] ${f.message}`,
    );
  }
  const errors = findings.filter((f) => f.level === "error").length;
  console.error(
    `${errors ? "❌" : "✅"} conventions: ${errors} error(s), ${findings.length - errors} warning(s)`,
  );
  if (errors) exitCode = 1;
}
// exitCode, not process.exit(): a large JSON answer on a pipe must flush before Node exits.
process.exitCode = exitCode;

function version(p) {
  return JSON.parse(fs.readFileSync(path.join(p.dir, "package.json"), "utf8")).version;
}

function gitHead(dir) {
  try {
    return execFileSync("git", ["rev-parse", "--short=8", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "?";
  }
}

function shownPath(f) {
  return path.relative(cwd, f).split(path.sep).join("/");
}

/** The WebdriverIO command that runs these spec files. */
function wdioRun(specs) {
  return `npx wdio run ./config/wdio.conf.ts ${specs.map((s) => `--spec ${s}`).join(" ")}`;
}

function printChanged(a) {
  const loc = (x) => (x.file ? `${x.file}:${x.line}` : x.where);
  console.log(
    `Compared with: ${a.base.map((b) => `${b.app} ${b.ref} (merge base ${b.mergeBase.slice(0, 8)})`).join("; ")}`,
  );
  console.log(`Changed items (${a.changed.length})`);
  for (const c of a.changed) {
    console.log(
      `  ${c.change.padEnd(8)} ${c.kind.padEnd(5)} ${c.label}  ${loc(c)}${c.about ? `  (${c.about})` : ""}`,
    );
  }
  if (a.removedTests.length) {
    console.log(
      `Tests the branch removed (${a.removedTests.length}) — no longer run; confirm each manual case says why:`,
    );
    for (const t of a.removedTests) console.log(`  ${t.id}  ${t.file}`);
  }
  console.log(`Tests to run (${a.tests.length}) — ${a.note}`);
  for (const t of a.tests) {
    const flags = [
      ...t.notReady.map((p) => `not ready: ${p}`),
      ...t.conflicts.map((c) => `conflict: ${c}`),
    ];
    console.log(`  ${t.id}  ${t.file}:${t.line}${flags.length ? `  [${flags.join("; ")}]` : ""}`);
  }
  if (a.specs.length) console.log(`  ${wdioRun(a.specs)}`);
  if (a.manualTestCases.length) console.log(`Manual test cases: ${a.manualTestCases.join(", ")}`);
  if (a.notTracked.length) {
    console.log("Changes in code the map does not track — check them and their callers by hand:");
    for (const u of a.notTracked) {
      const parts = [
        ...(u.lines.length ? [`lines ${ranges(u.lines)}`] : []),
        ...u.removedAfter.map((r) => `removed after line ${r}`),
      ];
      console.log(`  ${u.file}: ${parts.join(", ")}`);
    }
  }
  if (a.deleted.length)
    console.log(
      `Deleted files (code that imported one changed too, or tsc fails; a deleted doc or data file — check by hand): ${a.deleted.join(", ")}`,
    );
  if (a.unread.length)
    console.log(
      `Changed files the map does not read (data, docs, config, binary — check by hand): ${a.unread.join(", ")}`,
    );
}

function printOverlap(a) {
  console.log(
    `Existing coverage for ${a.story} (${a.input}): ${a.scenarios.length} scenario(s) against ${a.casesCompared} case(s) of other stories`,
  );
  console.log(a.note);
  for (const s of a.scenarios) {
    console.log(`\n${s.ref}: ${s.scenario}`);
    if (!s.candidates.length) console.log("  (no similar case)");
    for (const c of s.candidates) {
      const extra = [
        c.status && `status ${c.status}`,
        c.zephyrKey && `Zephyr ${c.zephyrKey}`,
        c.automated ? `test ${c.automated.file}:${c.automated.line}` : "not automated",
        c.changedBy.length && `changed by ${c.changedBy.join(", ")}`,
      ].filter(Boolean);
      console.log(`  ${c.score.toFixed(2)} ${c.strength.padEnd(8)} ${c.mtc}  ${c.title}`);
      console.log(`       ${c.file} · ${extra.join(" · ")}`);
      const why = [
        ...(c.sharedQuotes.length
          ? [`same text: ${c.sharedQuotes.map((q) => `"${q}"`).join(", ")}`]
          : []),
        `shared terms: ${c.sharedTerms.join(", ")}`,
      ];
      console.log(`       ${why.join(" · ")}`);
    }
  }
}

/** [3,4,5,9] → "3-5, 9" */
function ranges(lines) {
  const out = [];
  for (const l of [...lines].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && l === last[1] + 1) last[1] = l;
    else out.push([l, l]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
}

function printAffected(a) {
  const loc = (x) => (x.file ? `${x.file}:${x.line}` : x.where);
  console.log(
    `Item: ${a.matched.map((m) => `${m.label} (${m.about ?? m.kind}, ${loc(m)})`).join("; ")}`,
  );
  if (a.ambiguous) console.log(`⚠️  Ambiguous: ${a.ambiguous}`);
  console.log(`Tests to run (${a.tests.length}) — ${a.note}`);
  for (const t of a.tests) {
    const flags = [
      ...t.notReady.map((p) => `not ready: ${p}`),
      ...t.conflicts.map((c) => `conflict: ${c}`),
    ];
    console.log(`  ${t.id}  ${t.file}:${t.line}${flags.length ? `  [${flags.join("; ")}]` : ""}`);
  }
  if (a.specs.length) console.log(`  ${wdioRun(a.specs)}`);
  console.log(`Affected code (${a.code.length})`);
  for (const c of a.code) {
    console.log(`  ${c.kind.padEnd(4)} ${c.label}  ${loc(c)}${c.about ? `  (${c.about})` : ""}`);
  }
  if (a.manualTestCases.length) console.log(`Manual test cases: ${a.manualTestCases.join(", ")}`);
  const needs = Object.entries(a.setupNeeded);
  if (needs.length)
    console.log(`Setup the tests need: ${needs.map(([p, n]) => `${p} (${n})`).join(", ")}`);
}

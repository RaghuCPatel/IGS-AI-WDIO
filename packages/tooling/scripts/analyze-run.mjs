#!/usr/bin/env node
/**
 * Run analyzer — the deterministic half of `igs-analyze-test-run`.
 *
 * Reads a WebdriverIO run's Allure results (`@wdio/allure-reporter`, mocha) and says, for every
 * test that failed, WHERE it failed — manual step (`step("Step n — …")` from
 * `@wdio/allure-reporter`) → Business Function → Page Object → UI command → locator — and WHAT
 * the error was (category, message, expected/received). Failures with one signature are grouped
 * (one cause may break many tests), flaky and self-healed tests are kept apart from passes, and
 * every failure lists the evidence the run did not record (the logging gaps). It reports facts
 * only: the cause is `igs-diagnose-failure`'s, the fix `igs-heal-test-scripts`'. Same tool as in
 * the web framework, read for WebdriverIO's output and the mobile packages'
 * step names (UICommands ≥ wdio 0.8.0 attach "Locator" and "Called from").
 *
 * A failing test that carries a `known-defect` label (`addLabel("known-defect", "<text>")` from
 * `@wdio/allure-reporter`, called at runtime only when the defect's signature is present; a
 * `known-defect` tag or a step named `known-defect: <text>` counts too) is reported apart, as a
 * known defect, not among the new failures. It still failed, so it still counts as failed and
 * RUN_RESULT.
 *
 * Usage: npx igs-analyze-run [--results <dir>] [--app <App>] [--out <dir>] [--json]
 *          [--history <file>]
 *   --results  Allure results folder (default: allure-results)
 *   --app      only the specs under apps/<App>/
 *   --out      folder for <App|all>-run-analysis.md and .json (default: reports)
 *   --json     print the JSON digest to stdout instead of the summary
 *   --history  a run-history file (JSON): each failure is marked new or failing N runs in a row,
 *              the last run's failures that pass now are listed as fixed, flaky tests show how
 *              often they were flaky lately; this run is appended (last 60 kept). Missing file =
 *              first run; a file that is not a run history = exit 2
 * Exit: 0 every test passed · 1 a test failed or broke · 2 no results, or a bad argument.
 * The last summary line is `RUN_RESULT: PASS` or `RUN_RESULT: FAIL`.
 */
import fs from "node:fs";
import path from "node:path";

import {
  firstLine,
  caseIdOf,
  toPosix,
  repoRel,
  isProblem,
  categorize,
  reportFrame,
  layerOf,
  failingPath,
  isBareTimeout,
  allSteps,
  knownDefectOf,
  codeFrames,
} from "./lib/run-errors.mjs";
import { renderMarkdown, loc, valueText } from "./lib/run-markdown.mjs";
import {
  traceValue,
  assertedExpression,
  checkLabelOf,
  locatorOf,
  expectedReceived,
  signatureOf,
} from "./lib/run-value-trace.mjs";
import { readHistory, compareWithHistory, writeHistory } from "./lib/run-history.mjs";

// ── arguments ──────────────────────────────────────────────────────────────────────────────
const USAGE =
  "Usage: npx igs-analyze-run [--results <dir>] [--app <App>] [--out <dir>] [--json]" +
  " [--history <file>]";
const opts = { results: "allure-results", app: null, out: "reports", json: false, history: null };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const [flag, inline] = argv[i].split(/=(.*)/s);
  const key = flag.replace(/^--/, "");
  if (key === "json") opts.json = true;
  else if (key === "help" || key === "h") {
    console.log(USAGE);
    process.exit(0);
  } else if (["results", "app", "out", "history"].includes(key)) {
    const value = inline ?? argv[++i];
    if (!value || value.startsWith("--")) fail(`--${key} needs a value`);
    opts[key] = value;
  } else fail(`unknown argument "${argv[i]}"`);
}

function fail(msg) {
  console.error(`❌ ${msg}\n${USAGE}`);
  process.exit(2);
}

// ── read results ───────────────────────────────────────────────────────────────────────────
if (!fs.existsSync(opts.results)) fail(`no results folder "${opts.results}" — run the tests first`);
const resultFiles = fs.readdirSync(opts.results).filter((f) => f.endsWith("-result.json"));
const unreadable = [];
let results = resultFiles.flatMap((f) => {
  try {
    return [JSON.parse(fs.readFileSync(path.join(opts.results, f), "utf8"))];
  } catch {
    unreadable.push(f);
    return [];
  }
});
const label = (r, name) => r.labels?.find((l) => l.name === name)?.value ?? null;
const labels = (r, name) => (r.labels ?? []).filter((l) => l.name === name).map((l) => l.value);
/** The spec file of a result: WebdriverIO's fullName is `<spec path>#<describe>.<it title>`. */
const specOf = (r) => String(r.fullName ?? "").split("#")[0];
if (opts.app) {
  // WebdriverIO has no projects: a result belongs to an app by its spec's apps/<App>/ folder.
  results = results.filter((r) => specOf(r).replace(/\\/g, "/").includes(`apps/${opts.app}/`));
}
if (results.length === 0) {
  fail(
    `no test results in "${opts.results}"${opts.app ? ` for apps/${opts.app}/` : ""}` +
      (unreadable.length ? ` (${unreadable.length} unreadable file(s))` : ""),
  );
}

// ── helpers ────────────────────────────────────────────────────────────────────────────────
const readAttachment = (source) => {
  try {
    return fs.readFileSync(path.join(opts.results, source), "utf8");
  } catch {
    return null;
  }
};

// ── group attempts into tests ──────────────────────────────────────────────────────────────
const byTest = new Map();
for (const r of results) {
  const key = r.historyId ?? `${r.testCaseId}:${r.fullName}`;
  if (!byTest.has(key)) byTest.set(key, []);
  byTest.get(key).push(r);
}

// WebdriverIO writes no "never ran" placeholders (Playwright's `--list` does), so every result is
// an attempt. allure-results/ keeps growing across runs unless a run cleans it (createWdioConfig's
// onPrepare does): the newest attempt is the test's status.
const tests = [...byTest.values()].map((all) => {
  all.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  const attempts = all;
  const final = attempts.at(-1);
  const healed =
    labels(final, "tag").includes("self-healed") ||
    allSteps(final.steps).some((s) =>
      (s.attachments ?? []).some((a) => /\[self-healing\] HEALED/.test(a.name)),
    );
  return {
    final,
    attempts,
    status: final.status ?? "unknown",
    flaky: !isProblem(final.status) && attempts.some((a) => isProblem(a.status)),
    healed,
  };
});

// ── each failure: where, what, and the evidence the run did not record ─────────────────────
function analyzeFailure({ final: r, attempts }) {
  const message = r.statusDetails?.message ?? "";
  const trace = r.statusDetails?.trace ?? "";
  const errorLine = firstLine(message);
  const stepPath = failingPath(r.steps, errorLine);
  const failingStep = stepPath.at(-1) ?? null;
  // The test's own error can be a bare "Test timeout …"; the deepest failing step carries the
  // action's error (call log, locator), so it is the detail when there is one. Any other test
  // error wins over a step message that differs from it (a caught error on a step that ran
  // before the real failure).
  const detailStep = [...stepPath].reverse().find((s) => s.statusDetails?.message) ?? null;
  const detailLine = firstLine(detailStep?.statusDetails?.message);
  const fullMessage =
    errorLine && !isBareTimeout(errorLine) && detailLine !== errorLine
      ? message
      : detailStep?.statusDetails?.message || message;
  // UICommands record the attachments below (wdio ≥ 0.8.0): "Locator" before the action,
  // "Called from" (Page Object → Business Function → test) on failure; the asserts "Called
  // from" too. A stack thrown inside an Allure step has lost those frames, so the attachments
  // come first.
  const scope = allSteps(stepPath.length ? [stepPath[0]] : r.steps);
  const ownAttachment = (s, name) =>
    [...(s.attachments ?? []), ...(s.steps ?? []).flatMap((c) => c.attachments ?? [])].find(
      (a) => a.name === name,
    );
  const calledFrom = scope
    .flatMap((s) => s.attachments ?? [])
    .filter((a) => a.name === "Called from")
    .at(-1);
  const callerTrace = calledFrom
    ? (readAttachment(calledFrom.source) ?? "")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => `    at ${l}`)
        .join("\n")
    : "";
  const frames = [
    ...codeFrames(callerTrace),
    ...codeFrames(trace),
    ...codeFrames(detailStep?.statusDetails?.trace ?? ""),
  ];
  const first = (layer) => frames.find((f) => layerOf(f.file) === layer) ?? null;
  const at = {
    test: first("test"),
    bf: first("bf"),
    po: first("po"),
    util: first("util"),
    helper: first("helper"),
  };
  const surfaced = frames.find((f) => layerOf(f.file)) ?? null;
  const surfacedIn = surfaced
    ? {
        bf: "Business Function",
        po: "Page Object",
        test: "Test",
        util: "Utilities",
        helper: "Test helper",
      }[layerOf(surfaced.file)]
    : "Framework / outside the repo";
  // "Step 3 — …", or "Steps 1–2 — …" when one Business Function call covers several manual steps.
  const manualStep = stepPath.find((s) => /^Steps?\s*\d+/i.test(s.name ?? ""))?.name ?? null;
  const locatorAttachment = [...stepPath]
    .reverse()
    .map((s) => ownAttachment(s, "Locator"))
    .find(Boolean);
  const locator =
    (locatorAttachment && readAttachment(locatorAttachment.source)?.trim()) ||
    locatorOf(failingStep?.name, fullMessage);
  const { expected, received } = expectedReceived(fullMessage);
  // An assertion: the check's label, and the Business Function whose value it asserted.
  const check = checkLabelOf([...stepPath].reverse().map((s) => s.name));
  const testFrames = frames.filter((f) => ["test", "helper"].includes(layerOf(f.file)));
  const valueFrom =
    categorize(fullMessage) === "ASSERTION" && testFrames.length && !at.po
      ? traceValue(assertedExpression(testFrames[0]), testFrames, 0)
      : null;
  const spec = repoRel(specOf(r));
  // A failed mocha hook ("before all" / "before each"): the tests it guards did not run.
  const isSetup = /^"(?:before|after) (?:all|each)" hook/.test(r.name ?? "");

  const attachmentsAll = [
    ...(r.attachments ?? []),
    ...allSteps(r.steps).flatMap((s) => s.attachments ?? []),
  ];
  const evidence = attachmentsAll
    .filter(
      (a) =>
        /screenshot|trace|video|error[- ]context/i.test(a.name) ||
        /^image\/|zip|video/.test(a.type ?? ""),
    )
    .map((a) => ({ name: a.name, file: path.join(opts.results, a.source) }));
  // createWdioConfig's afterTest attaches the test's console output as "Console Log".
  const logAtt = attachmentsAll.filter((a) => a.name === "Console Log").at(-1);
  const logText = logAtt ? readAttachment(logAtt.source) : null;
  const logTail = logText ? logText.trimEnd().split(/\r?\n/).slice(-8) : [];
  const healing = attachmentsAll
    .filter((a) => /^\[self-healing\]/.test(a.name))
    .map((a) => ({ name: a.name, detail: (readAttachment(a.source) ?? "").trim().slice(0, 400) }));

  const gaps = [];
  if (!isSetup && !caseIdOf(r.name)) gaps.push("NO_MTC_ID");
  if (!isSetup && !manualStep) gaps.push("NO_MANUAL_STEP");
  if (!at.bf && !valueFrom?.businessFunction && !isSetup && (surfacedIn === "Test" || !surfaced))
    gaps.push("NO_BF_CONTEXT");
  if (!locator && ["TIMEOUT", "SELECTOR"].includes(categorize(fullMessage)))
    gaps.push("NO_LOCATOR");
  if (!evidence.some((e) => /screenshot/i.test(e.name))) gaps.push("NO_SCREENSHOT");
  // No log output is not a gap: the failure is located without logs (Locator, Called from,
  // source tracing). Log lines are shown when a test wrote some.

  return {
    id: caseIdOf(r.name),
    name: r.name,
    // The app (apps/<App>/) and the mocha describe the test is in.
    app: /(?:^|\/)apps\/([^/]+)\//.exec(spec)?.[1] ?? null,
    suite: label(r, "parentSuite"),
    spec,
    status: r.status,
    attempts: attempts.length,
    setup: isSetup,
    category: categorize(fullMessage),
    knownDefect: knownDefectOf(r),
    message: firstLine(fullMessage),
    expected,
    received,
    where: {
      manualStep,
      stepPath: stepPath.map((s) => s.name),
      failingStep: failingStep?.name ?? null,
      check,
      valueFrom,
      locator,
      surfacedIn,
      test: reportFrame(at.test),
      businessFunction: reportFrame(at.bf),
      pageObject: reportFrame(at.po),
      utility: reportFrame(at.util ?? at.helper),
    },
    // An assertion's message is the same for every toBe failure, so assertions group by what
    // was checked: the label, the Business Function field and the expected value.
    signature:
      categorize(fullMessage) === "ASSERTION"
        ? `ASSERTION · ${check ?? signatureOf(fullMessage)} · ${valueFrom?.businessFunction ? `${valueFrom.businessFunction}.${valueFrom.field ?? "?"}` : (valueFrom?.expression ?? "?")} · expected ${expected ?? "?"}`
        : `${categorize(fullMessage)} · ${signatureOf(fullMessage)}${at.po ? ` · ${at.po.file}:${at.po.line}` : ""}`,
    evidence,
    logTail,
    healing,
    gaps,
  };
}

const failures = tests.filter((t) => isProblem(t.status)).map(analyzeFailure);

// ── systemic groups and priority ───────────────────────────────────────────────────────────
// A known defect is not a new failure: it is left out of the groups and the P1/P2 ranking, and
// listed after them with priority "KD".
const newFailures = failures.filter((f) => !f.knownDefect);
const knownDefects = failures.filter((f) => f.knownDefect);
const groups = new Map();
for (const f of newFailures) {
  if (!groups.has(f.signature)) groups.set(f.signature, []);
  groups.get(f.signature).push(f);
}
for (const f of knownDefects) {
  f.priority = "KD";
  f.reason = `known defect: ${f.knownDefect}`;
}
for (const f of newFailures) {
  const shared = groups.get(f.signature).length;
  f.priority = f.setup || shared > 1 ? "P1" : "P2";
  f.reason = f.setup
    ? "a mocha hook failed — the tests it guards did not run"
    : shared > 1
      ? `same signature as ${shared - 1} other failure(s)`
      : "single failure";
}
failures.sort(
  (a, b) =>
    Number(!!a.knownDefect) - Number(!!b.knownDefect) ||
    a.priority.localeCompare(b.priority) ||
    a.signature.localeCompare(b.signature),
);

// ── summary ────────────────────────────────────────────────────────────────────────────────
const count = (pred) => tests.filter(pred).length;
const durations = tests.map((t) => (t.final.stop ?? 0) - (t.final.start ?? 0)).filter((d) => d > 0);
const summary = {
  total: tests.length,
  passed: count((t) => t.status === "passed" && !t.flaky && !t.healed),
  failed: count((t) => t.status === "failed"),
  broken: count((t) => t.status === "broken"),
  skipped: count((t) => t.status === "skipped"),
  flaky: count((t) => t.flaky),
  healed: count((t) => t.healed),
  durationMs: durations.reduce((a, b) => a + b, 0),
  unreadableFiles: unreadable.length,
};
const byCategory = {};
for (const f of newFailures) byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
const bySpec = {};
for (const f of newFailures)
  bySpec[f.spec.replace(/:\d+$/, "")] = (bySpec[f.spec.replace(/:\d+$/, "")] ?? 0) + 1;
const byTag = {};
for (const t of tests.filter((x) => isProblem(x.status) && !knownDefectOf(x.final)))
  for (const tag of labels(t.final, "tag")) byTag[tag] = (byTag[tag] ?? 0) + 1;

const GAP_ADVICE = {
  NO_MTC_ID:
    "Test title has no test case ID ([ST-1-TC01]:, [TC001] or T2113:) — the failure cannot be traced to its manual case.",
  NO_MANUAL_STEP:
    'The failure is outside any step("Step n — …") (from @wdio/allure-reporter) — wrap each manual step (C10.2) so the report names it.',
  NO_BF_CONTEXT:
    "The failure is in the test and the asserted value could not be traced to a Business Function — assign the BF's result to a variable (`const out = await executeX(…)`) and assert its field, so the report names the BF.",
  NO_LOCATOR:
    "No locator was recorded for the failed action — UICommands attach the Locator before the action from @igs/mobile-wdio 0.8.0; an older package, or an action outside UICommands, does not.",
  NO_SCREENSHOT: "No failure screenshot was recorded.",
};
const gapCounts = {};
for (const f of failures) for (const g of f.gaps) gapCounts[g] = (gapCounts[g] ?? 0) + 1;

const digest = {
  generatedAt: new Date().toISOString(),
  results: opts.results,
  app: opts.app,
  summary,
  byCategory,
  bySpec,
  byTag,
  groups: [...groups.entries()]
    .filter(([, fs_]) => fs_.length > 1)
    .map(([signature, fs_]) => ({ signature, tests: fs_.map((f) => f.id ?? f.name) })),
  failures,
  knownDefects: knownDefects.map((f) => ({ id: f.id, name: f.name, note: f.knownDefect })),
  flaky: tests
    .filter((t) => t.flaky)
    .map((t) => ({ name: t.final.name, spec: t.final.fullName, attempts: t.attempts.length })),
  healed: tests
    .filter((t) => t.healed)
    .map((t) => ({ name: t.final.name, spec: t.final.fullName })),
  loggingGaps: Object.entries(gapCounts).map(([gap, n]) => ({
    gap,
    failures: n,
    advice: GAP_ADVICE[gap],
  })),
};

// ── run history (--history) ────────────────────────────────────────────────────────────────
let history = null;
if (opts.history) {
  let previous;
  try {
    previous = readHistory(opts.history);
  } catch (e) {
    fail(e.message);
  }
  history = compareWithHistory({
    file: opts.history,
    previous,
    failures,
    tests,
    results,
    summary,
  });
  const { runs: _runs, ...forDigest } = history;
  digest.history = forDigest;
}

// ── markdown ──────────────────────────────────────────────────────────────────────────────
const { md, title } = renderMarkdown({
  opts,
  failures,
  newFailures,
  knownDefects,
  summary,
  byCategory,
  bySpec,
  byTag,
  digest,
});

fs.mkdirSync(opts.out, { recursive: true });
const base = path.join(opts.out, `${title}-run-analysis`);
fs.writeFileSync(`${base}.md`, md.join("\n"));
fs.writeFileSync(`${base}.json`, JSON.stringify(digest, null, 2));
if (history) writeHistory(history);

const verdict = summary.failed + summary.broken > 0 ? "FAIL" : "PASS";
if (opts.json) {
  console.log(JSON.stringify(digest, null, 2));
} else {
  console.log(
    `Tests ${summary.total} · passed ${summary.passed} · failed ${summary.failed} · broken ${summary.broken} · skipped ${summary.skipped} · flaky ${summary.flaky} · self-healed ${summary.healed}${knownDefects.length ? ` · known defect ${knownDefects.length}` : ""}`,
  );
  for (const f of failures) {
    const where = [
      f.where.manualStep,
      f.where.check && `"${f.where.check}"`,
      loc(f.where.businessFunction) ?? valueText(f.where.valueFrom),
      loc(f.where.pageObject),
      f.where.locator,
    ]
      .filter(Boolean)
      .join(" → ");
    console.log(`  ${f.priority} ${f.id ?? f.name} [${f.category}] ${where || f.spec}`);
    console.log(`     ${f.message}`);
  }
  console.log(`Digest: ${toPosix(base)}.md (+ .json)`);
  console.log(`RUN_RESULT: ${verdict}`);
}
process.exit(verdict === "FAIL" ? 1 : 0);

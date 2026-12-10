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
 *   --results  Allure results folder (default: allure-results)
 *   --app      only the specs under apps/<App>/
 *   --out      folder for <App|all>-run-analysis.md and .json (default: reports)
 *   --json     print the JSON digest to stdout instead of the summary
 * Exit: 0 every test passed · 1 a test failed or broke · 2 no results, or a bad argument.
 * The last summary line is `RUN_RESULT: PASS` or `RUN_RESULT: FAIL`.
 */
import fs from "node:fs";
import path from "node:path";

import { testIdOf } from "./impact-map/ids.mjs";

// ── arguments ──────────────────────────────────────────────────────────────────────────────
const USAGE = "Usage: npx igs-analyze-run [--results <dir>] [--app <App>] [--out <dir>] [--json]";
const opts = { results: "allure-results", app: null, out: "reports", json: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const [flag, inline] = argv[i].split(/=(.*)/s);
  const key = flag.replace(/^--/, "");
  if (key === "json") opts.json = true;
  else if (key === "help" || key === "h") {
    console.log(USAGE);
    process.exit(0);
  } else if (["results", "app", "out"].includes(key)) {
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
const stripAnsi = (s) => String(s ?? "").replace(/\u001b\[[0-9;]*m/g, "");
const firstLine = (s) =>
  stripAnsi(s)
    .split(/\r?\n/)
    .find((l) => l.trim()) ?? "";
/** The test case ID of a test title — `[ST-1-TC01]: …`, `[TC001] …` or `T2113: …` — or null. */
const caseIdOf = (title) => testIdOf(String(title ?? ""))?.id ?? null;
const toPosix = (p) => p.replace(/\\/g, "/");
/** Repo-relative from the first "apps/" or "utilities/" segment; else the path unchanged. */
const repoRel = (p) => {
  const m = /(?:^|\/)((?:apps|utilities)\/.*)$/.exec(toPosix(p));
  return m ? m[1] : toPosix(p);
};
const readAttachment = (source) => {
  try {
    return fs.readFileSync(path.join(opts.results, source), "utf8");
  } catch {
    return null;
  }
};
const isProblem = (s) => s === "failed" || s === "broken";
const isErrorEcho = (step) => /^❌ .* - ERROR$/.test(step.name ?? "");

/** Error category from the message — a fact about the text, not a diagnosis. */
function categorize(message) {
  const m = stripAnsi(message);
  // The session itself: Appium / the driver did not start, or the session died mid-run.
  if (
    /session not created|invalid session id|A session is either terminated or not started|Failed to create session|Unable to connect to "?https?:|Could not find a connected (?:Android device|iOS device)|Appium .*not running|ENOENT/i.test(
      m,
    )
  )
    return "INFRA";
  if (
    /net::ERR_|ECONNREFUSED|ENOTFOUND|ECONNRESET|socket hang up|status(?: code)? (?:4|5)\d\d/i.test(
      m,
    )
  )
    return "NETWORK";
  if (
    /wasn't found|still not existing|no such element|stale element reference|element is detached|not attached to the (?:DOM|page document)/i.test(
      m,
    )
  )
    return "SELECTOR";
  if (
    /\bexpect\(|AssertionError|\bExpect \$|\bExpected\b[^\n]*:\s|toBe|toEqual|toHave|toContain|toMatch/.test(
      m,
    )
  )
    return "ASSERTION";
  if (
    /timeout (?:of )?\d+ms exceeded|timed out|TimeoutError|still not (?:displayed|enabled|clickable)|still (?:displayed|showing)|waitUntil condition/i.test(
      m,
    )
  )
    return "TIMEOUT";
  return "OTHER";
}

/** Code frames from a stack trace, innermost first, outside node_modules. */
function codeFrames(trace) {
  const frames = [];
  for (const line of stripAnsi(trace).split(/\r?\n/)) {
    const m = /^\s*at (?:async )?(?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    if (!m || /node_modules|node:internal|^internal\//.test(m[2])) continue;
    frames.push({
      fn: m[1] ?? null,
      file: repoRel(m[2]),
      line: Number(m[3]),
      col: Number(m[4]),
      abs: m[2],
    });
  }
  return frames;
}

/** A frame as the report shows it: no machine-specific absolute path, no column. */
const reportFrame = (f) => (f ? { fn: f.fn, file: f.file, line: f.line } : null);

// Mobile layout: specs in apps/<App>/test/specs/, helpers elsewhere under apps/<App>/test/.
const layerOf = (file) =>
  /\/businessFunction\//.test(file)
    ? "bf"
    : /\/pageObjects\//.test(file)
      ? "po"
      : /\.spec\.ts$/.test(file)
        ? "test"
        : /^utilities\//.test(file)
          ? "util"
          : /\/tests?\//.test(file)
            ? "helper"
            : null;

/** True when the step or a step under it failed with this first message line. */
const carries = (step, line) =>
  firstLine(step.statusDetails?.message) === line ||
  (step.steps ?? []).some((s) => carries(s, line));

/**
 * Path of steps from the test down to the deepest non-passed step (error echoes skipped). At each
 * level it takes the step that carries the test's own error (`errorLine`), else the LAST
 * non-passed one. A UICommand step whose error a Page Object or Business Function caught (a
 * `try { wait } catch { … }`) still shows failed, and it comes before the failure that ended the
 * test. Taking the first one reported the caught error.
 */
function failingPath(steps, errorLine) {
  const problems = (steps ?? []).filter((s) => !isErrorEcho(s) && isProblem(s.status));
  if (!problems.length) return [];
  const step = (errorLine && problems.findLast((s) => carries(s, errorLine))) ?? problems.at(-1);
  return [step, ...failingPath(step.steps, errorLine)];
}

/** A bare test timeout (mocha or Playwright) says nothing about the action; the step's error does. */
const isBareTimeout = (line) => /^(Error: )?(Test timeout|Timeout) of \d+ms exceeded/.test(line);
const allSteps = (steps) => (steps ?? []).flatMap((s) => [s, ...allSteps(s.steps)]);
/**
 * The text of a result's `known-defect` label, or null when it has none. A test writes it at
 * runtime with `addLabel("known-defect", "<text>")` from `@wdio/allure-reporter`; a `known-defect`
 * tag or a step named `known-defect: <text>` counts too.
 */
function knownDefectOf(r) {
  const label = (r.labels ?? []).find((l) => l.name === "known-defect");
  if (label) return String(label.value ?? "").trim() || "known-defect";
  const step = allSteps(r.steps).find((s) => /^known-defect(:|$)/.test(s.name ?? ""));
  if (step) return step.name.replace(/^known-defect:?\s*/, "").trim() || "known-defect";
  const tagged = (r.labels ?? []).some((l) => l.name === "tag" && l.value === "known-defect");
  return tagged ? "known-defect" : null;
}

// ── value tracing: which Business Function produced an asserted value ──────────────────────
// Reads the test source at the failing assertion's line (from its "Called from" attachment):
// the asserted expression (`out.pathAfterBack`) → the nearest `const out = await executeX(…)`
// above it, following a helper's parameter out to the line that called the helper. It never
// crosses a test(…) or function boundary upward, so a same-named variable elsewhere can't match.
const sourceCache = new Map();
function sourceLines(frame) {
  for (const file of [frame.abs, path.resolve(frame.file)]) {
    if (!file) continue;
    if (!sourceCache.has(file)) {
      try {
        sourceCache.set(file, fs.readFileSync(file, "utf8").split(/\r?\n/));
      } catch {
        sourceCache.set(file, null);
      }
    }
    if (sourceCache.get(file)) return sourceCache.get(file);
  }
  return null;
}

/** Split argument or parameter text at top-level commas. */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (const ch of text) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** The call at a stack frame: its callee and argument texts (the call may span lines). */
function callAt(frame) {
  const lines = sourceLines(frame);
  if (!lines || !lines[frame.line - 1]) return null;
  const text = lines.slice(frame.line - 1, frame.line + 30).join("\n");
  const start = Math.max(0, (frame.col || 1) - 1);
  const open = text.indexOf("(", start);
  if (open < 0) return null;
  const callee = /([A-Za-z_$][\w$.]*)\s*$/.exec(text.slice(0, open))?.[1] ?? null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) {
      return { callee, args: splitTopLevel(text.slice(open + 1, i)) };
    }
  }
  return null;
}

const paramNames = (paramText) =>
  splitTopLevel(paramText).map((p) => /^\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(p)?.[1] ?? null);

/**
 * A manual-step call: `step(` from `@wdio/allure-reporter` (also `allureReporter.step(` or
 * Playwright's `test.step(`), not a name that merely ends in "step" (`assertStep(`).
 */
const STEP_CALL = /(?<![\w$])(?:[A-Za-z_$][\w$]*\.)?step\(/;

/**
 * The last `return <expr>` inside the step call that starts on line `n` (1-based), with its line
 * — or null. The call's end is found by matching parentheses, outside string literals.
 */
function stepReturn(lines, n) {
  let depth = 0;
  let quote = null;
  let started = false;
  let found = null;
  for (let k = n; k <= lines.length; k++) {
    const line = lines[k - 1];
    const call = k === n ? STEP_CALL.exec(line) : null;
    const from = call ? call.index + call[0].length - 1 : 0;
    const ret = /\breturn\s+(.+?);?\s*$/.exec(line);
    if (started && ret) found = { expr: ret[1].trim(), line: k };
    for (let c = from; c < line.length; c++) {
      const ch = line[c];
      if (quote) {
        if (ch === quote && line[c - 1] !== "\\") quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") (depth++, (started = true));
      else if (ch === ")" && --depth === 0 && started) return found;
    }
  }
  return null;
}

/**
 * Where `expr`, used at `frames[i]`, came from. Returns the Business Function and field when a
 * `const x = await execute…(…)` (or a destructured one) produced it, else just the expression.
 */
function traceValue(expr, frames, i, via = []) {
  const frame = frames[i];
  const lines = frame && sourceLines(frame);
  const root = /^(?:await\s+)?([A-Za-z_$][\w$]*)/.exec(expr ?? "")?.[1];
  const result = {
    expression: expr ?? null,
    businessFunction: null,
    field: null,
    assignedAt: null,
    via,
  };
  if (!lines || !root || via.length > 3) return result;
  const rest = expr.slice(expr.indexOf(root) + root.length);
  const field = /^\??\.([A-Za-z_$][\w$]*)/.exec(rest)?.[1] ?? null;
  const at = (n) => `${frame.file}:${n}`;
  for (let n = frame.line - 1; n >= 1; n--) {
    const raw = lines[n - 1];
    // Prettier breaks a long assignment after `=` (`const result =` / `await step(…`), so a
    // declaration that ends with `=` is read together with the next line.
    const line = /=\s*$/.test(raw) && lines[n] !== undefined ? `${raw} ${lines[n].trim()}` : raw;
    // `const x = await step("Steps 1–2 — …", async () => { …; return out; })`: follow the step's
    // last `return` and trace that value from its line.
    if (
      new RegExp(`\\b(?:const|let|var)\\s+${root}\\b[^=]*=\\s*await\\s+${STEP_CALL.source}`).test(
        line,
      )
    ) {
      const ret = stepReturn(lines, STEP_CALL.test(raw) ? n : n + 1);
      if (!ret) return result;
      const stepVia = [...via, `step (${at(n)})`];
      // `return await executeX(…)`: the step's value is the Business Function's result itself.
      const direct = /^await\s+(execute[\w$]*)\s*\(/.exec(ret.expr);
      if (direct) {
        return {
          ...result,
          businessFunction: direct[1],
          field,
          assignedAt: at(ret.line),
          via: stepVia,
        };
      }
      const inner = [...frames];
      inner[i] = { ...frame, line: ret.line + 1 };
      return traceValue(`${ret.expr}${rest}`, inner, i, stepVia);
    }
    const assigned = new RegExp(
      `\\b(?:const|let|var)\\s+${root}\\b[^=]*=\\s*await\\s+(execute[\\w$]*)\\s*\\(`,
    ).exec(line);
    if (assigned) return { ...result, businessFunction: assigned[1], field, assignedAt: at(n) };
    const destructured =
      /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*await\s+(execute[\w$]*)\s*\(/.exec(line);
    if (destructured) {
      for (const part of splitTopLevel(destructured[1])) {
        const [key, alias] = part.split(":").map((s) => s.trim());
        if ((alias ?? key) === root) {
          return { ...result, businessFunction: destructured[2], field: key, assignedAt: at(n) };
        }
      }
    }
    // A function header: if the value is one of its parameters, follow it to the caller's line.
    const header =
      /\bfunction\s*[\w$]*\s*\(([^)]*)\)/.exec(line) ??
      /(?:^|[=(,:]\s*)(?:async\s*)?\(([^()]*)\)\s*(?::[^=]+)?=>/.exec(line);
    if (header) {
      const k = paramNames(header[1]).indexOf(root);
      if (k >= 0) {
        const outer = callAt(frames[i + 1] ?? {});
        if (!outer || outer.args[k] === undefined) return result;
        const name = /function\s+([\w$]+)/.exec(line)?.[1] ?? frame.fn ?? "helper";
        return traceValue(`${outer.args[k]}${rest}`, frames, i + 1, [...via, `${name} (${at(n)})`]);
      }
    }
    // Leaving a named function or a test (mocha `it(…)`) without finding it: stop. A step(…) is
    // not a boundary: a value read before a step is asserted inside it.
    if (
      /^\s*(?:export\s+)?(?:async\s+)?function\b/.test(line) ||
      /\b(?:it|test)(?!\.step\b)(?:\.\w+)?\s*\(/.test(line)
    ) {
      return result;
    }
  }
  return result;
}

/** The asserted expression at the assertion's own line: expect(x) → x; assertX(page, x, …) → x. */
function assertedExpression(frame) {
  const call = callAt(frame);
  if (!call || !call.args.length) return null;
  if (/(?:^|\.)expect(?:\.soft)?$/.test(call.callee ?? "")) return call.args[0];
  return /^[\w$]*page$/i.test(call.args[0]) && call.args.length > 1 ? call.args[1] : call.args[0];
}

/**
 * An assertion step of the mobile asserts: `Assert To Be | <label> | Expected: …` (a value) or
 * `Assert Text Equals | <label> (<selector>) | Expected: …` / `Assert Visible | <label> (<selector>)`
 * (an element); `Soft Assert …` the same. Returns the label and the element's selector, or null.
 */
function assertStepParts(name) {
  const m = /^(?:Soft )?Assert [A-Za-z ()]+? \| (.+?)(?: \| Expected: [\s\S]*)?$/.exec(name ?? "");
  if (!m) return null;
  const el = /^(.*) \(([^()]+)\)$/.exec(m[1].trim());
  return el ? { label: el[1], selector: el[2] } : { label: m[1].trim(), selector: null };
}

function checkLabelOf(stepNames) {
  for (const name of stepNames) {
    const parts = assertStepParts(name);
    if (parts) return parts.label;
  }
  return null;
}

/**
 * The locator the failing action used: the selector in a UICommands step name (`Click - … (~x)`)
 * or an element assertion's, else WebdriverIO's message (`with selector "~x"`, `element ("~x")`).
 * The "Locator" attachment (wdio ≥ 0.8.0) is read before this, by the caller.
 */
function locatorOf(stepName, message) {
  const asserted = assertStepParts(stepName);
  if (asserted) {
    if (asserted.selector) return asserted.selector;
  } else {
    const fromStep =
      /^[A-Z][A-Za-z ]+(?:\([^)]*\))?(?: - .*?)? \(([^()]+)\)(?: \| Input: .*)?$/.exec(
        stepName ?? "",
      );
    if (fromStep) return fromStep[1];
  }
  const m = stripAnsi(message);
  const fromMessage =
    /with selector "(.+?)"/.exec(m) ??
    /element \("(.+?)"\)/.exec(m) ??
    /Expect \$\(`(.+?)`\)/.exec(m);
  return fromMessage ? fromMessage[1] : null;
}

const expectedReceived = (message) => {
  const m = stripAnsi(message);
  const pick = (re) => re.exec(m)?.[1]?.trim() ?? null;
  return {
    expected: pick(/^\s*Expected(?: string| value| pattern)?:\s*(.+)$/m),
    received: pick(/^\s*Received(?: string| value)?:\s*(.+)$/m),
  };
};

/** Normalised message: digits, quoted text and locator arguments removed — the group key. */
const signatureOf = (message) =>
  firstLine(message)
    .replace(/(["'`]).*?\1/g, "…")
    .replace(/\d+/g, "#")
    .slice(0, 160);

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

// ── markdown ───────────────────────────────────────────────────────────────────────────────
const code = (s) => (s == null || s === "" ? "—" : `\`${String(s).replace(/`/g, "'")}\``);
/** `code` for a table cell, where a "|" would end the cell. */
const cell = (s) => code(s).replace(/\|/g, "\\|");
const loc = (f) => (f ? `${f.fn ? `${f.fn} — ` : ""}${f.file}:${f.line}` : null);
const valueText = (v) =>
  v?.businessFunction ? `${v.businessFunction} → ${v.field ?? v.expression}` : null;
const md = [];
const title = opts.app ?? "all";
md.push(`# Run analysis — ${title}`, "");
md.push(
  `_Generated ${digest.generatedAt} by \`igs-analyze-run\` from \`${opts.results}\`. Facts only — each P1/P2 goes to \`igs-diagnose-failure\` for the cause._`,
  "",
);
md.push("## Summary", "");
md.push("| Total | Passed | Failed | Broken | Skipped | Flaky | Self-healed | Duration |");
md.push("| ----- | ------ | ------ | ------ | ------- | ----- | ----------- | -------- |");
md.push(
  `| ${summary.total} | ${summary.passed} | ${summary.failed} | ${summary.broken} | ${summary.skipped} | ${summary.flaky} | ${summary.healed} | ${(summary.durationMs / 1000).toFixed(1)} s |`,
  "",
);
if (summary.unreadableFiles)
  md.push(`> ${summary.unreadableFiles} result file(s) could not be parsed and were skipped.`, "");
if (summary.flaky || summary.healed)
  md.push(
    "> Flaky and self-healed tests are **not** counted as passed: a pass on retry or on a healed locator is a signal, not a green.",
    "",
  );

if (knownDefects.length)
  md.push(
    `> ${knownDefects.length} failed test(s) carry a \`known-defect\` label: they are listed under "Known defects", apart from the new failures, and still count as failed.`,
    "",
  );

if (failures.length) {
  if (newFailures.length)
    md.push(
      "## Where the failures concentrate",
      "",
      `- **Category:** ${Object.entries(byCategory)
        .map(([k, v]) => `${k} ${v}`)
        .join(" · ")}`,
      `- **Spec file:** ${Object.entries(bySpec)
        .map(([k, v]) => `${code(k)} ${v}`)
        .join(" · ")}`,
    );
  if (Object.keys(byTag).length)
    md.push(
      `- **Tag:** ${Object.entries(byTag)
        .map(([k, v]) => `@${k} ${v}`)
        .join(" · ")}`,
    );
  md.push("");
  if (digest.groups.length) {
    md.push("## Shared signatures (P1 systemic candidates)", "");
    for (const g of digest.groups)
      md.push(`- ${code(g.signature)} — ${g.tests.length} tests: ${g.tests.join(", ")}`);
    md.push("");
  }
  const header = [
    "| P | Test | Category | Manual step | Failed in | Business Function | Page Object | Locator |",
    "| - | ---- | -------- | ----------- | --------- | ----------------- | ----------- | ------- |",
  ];
  const row = (f) =>
    `| ${f.priority} | ${cell(f.id ?? f.name)} | ${f.category} | ${cell(f.where.manualStep)} | ${f.where.surfacedIn} | ${cell(loc(f.where.businessFunction) ?? valueText(f.where.valueFrom))} | ${cell(loc(f.where.pageObject))} | ${cell(f.where.locator)} |`;
  if (newFailures.length) md.push("## Failures", "", ...header, ...newFailures.map(row), "");
  if (knownDefects.length)
    md.push(
      "## Known defects (failed, labelled `known-defect` — not new failures)",
      "",
      ...header,
      ...knownDefects.map(row),
      "",
      ...knownDefects.map((f) => `- ${code(f.id ?? f.name)} — ${f.knownDefect}`),
      "",
    );
  for (const f of failures) {
    md.push(`### ${f.priority} · ${f.id ?? "(no test case ID)"} · ${f.name}`, "");
    md.push(
      `- **Spec:** ${code(f.spec)} · app ${code(f.app)} · status \`${f.status}\` · ${f.attempts} attempt(s) · ${f.reason}`,
    );
    md.push(`- **Error (${f.category}):** ${code(f.message)}`);
    if (f.where.check) md.push(`- **Check:** ${f.where.check}`);
    if (f.expected || f.received)
      md.push(`- **Expected:** ${code(f.expected)} · **Received:** ${code(f.received)}`);
    const v = f.where.valueFrom;
    if (v?.businessFunction) {
      md.push(
        `- **Value came from:** ${code(valueText(v))} — assigned at ${code(v.assignedAt)}${v.via.length ? `, through ${v.via.map(code).join(" → ")}` : ""}`,
      );
    } else if (v?.expression) {
      md.push(`- **Value asserted:** ${code(v.expression)} — not traced to a Business Function`);
    }
    md.push(
      `- **Step path:** ${f.where.stepPath.length ? f.where.stepPath.map(code).join(" → ") : "—"}`,
    );
    md.push(
      `- **Code path (innermost first):** ${
        [
          ["PO", f.where.pageObject],
          ["BF", f.where.businessFunction],
          ["test", f.where.test],
          ["util", f.where.utility],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => `${k} ${code(loc(v))}`)
          .join(" ← ") || "—"
      }`,
    );
    if (f.evidence.length)
      md.push(
        `- **Evidence:** ${f.evidence.map((e) => `${e.name} ${code(toPosix(e.file))}`).join(" · ")}`,
      );
    if (f.healing.length)
      md.push(`- **Self-healing:** ${f.healing.map((h) => code(h.name)).join(" · ")}`);
    if (f.logTail.length)
      md.push("- **Last log lines:**", "", "  ```text", ...f.logTail.map((l) => `  ${l}`), "  ```");
    if (f.gaps.length) md.push(`- **Not recorded:** ${f.gaps.join(", ")}`);
    md.push("");
  }
}
if (digest.flaky.length) {
  md.push("## Flaky (failed, then passed on retry)", "");
  for (const t of digest.flaky)
    md.push(`- ${code(t.name)} — ${code(t.spec)} · ${t.attempts} attempts`);
  md.push("");
}
if (digest.healed.length) {
  md.push("## Self-healed (passed on a locator the Page Object does not have — not a pass)", "");
  for (const t of digest.healed) md.push(`- ${code(t.name)} — ${code(t.spec)}`);
  md.push("");
}
if (digest.loggingGaps.length) {
  md.push("## Logging gaps — evidence this run did not record", "");
  for (const g of digest.loggingGaps)
    md.push(`- **${g.gap}** (${g.failures} failure(s)) — ${g.advice}`);
  md.push("");
}

fs.mkdirSync(opts.out, { recursive: true });
const base = path.join(opts.out, `${title}-run-analysis`);
fs.writeFileSync(`${base}.md`, md.join("\n"));
fs.writeFileSync(`${base}.json`, JSON.stringify(digest, null, 2));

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

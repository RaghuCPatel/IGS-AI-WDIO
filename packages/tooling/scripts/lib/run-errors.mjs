// Run analyzer helpers: text, error categories, stack frames, the failing step path, known defects.
// Part of igs-analyze-run (scripts/analyze-run.mjs); moved out of it for its size (IGS
// review AR-165, AR165-029), the code unchanged.
import { testIdOf } from "../impact-map/ids.mjs";

export const stripAnsi = (s) => String(s ?? "").replace(/\u001b\[[0-9;]*m/g, ""); // eslint-disable-line no-control-regex -- ESC of a colour code
export const firstLine = (s) =>
  stripAnsi(s)
    .split(/\r?\n/)
    .find((l) => l.trim()) ?? "";
/** The test case ID of a test title — `[ST-1-TC01]: …`, `[TC001] …` or `T2113: …` — or null. */
export const caseIdOf = (title) => testIdOf(String(title ?? ""))?.id ?? null;
export const toPosix = (p) => p.replace(/\\/g, "/");
/** Repo-relative from the first "apps/" or "utilities/" segment; else the path unchanged. */
export const repoRel = (p) => {
  const m = /(?:^|\/)((?:apps|utilities)\/.*)$/.exec(toPosix(p));
  return m ? m[1] : toPosix(p);
};
export const isProblem = (s) => s === "failed" || s === "broken";
export const isErrorEcho = (step) => /^❌ .* - ERROR$/.test(step.name ?? "");

/** Error category from the message — a fact about the text, not a diagnosis. */
export function categorize(message) {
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
export function codeFrames(trace) {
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
export const reportFrame = (f) => (f ? { fn: f.fn, file: f.file, line: f.line } : null);

// Mobile layout: specs in apps/<App>/test/specs/, helpers elsewhere under apps/<App>/test/.
export const layerOf = (file) =>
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
export const carries = (step, line) =>
  firstLine(step.statusDetails?.message) === line ||
  (step.steps ?? []).some((s) => carries(s, line));

/**
 * Path of steps from the test down to the deepest non-passed step (error echoes skipped). At each
 * level it takes the step that carries the test's own error (`errorLine`), else the LAST
 * non-passed one. A UICommand step whose error a Page Object or Business Function caught (a
 * `try { wait } catch { … }`) still shows failed, and it comes before the failure that ended the
 * test. Taking the first one reported the caught error (web-common B54).
 */
export function failingPath(steps, errorLine) {
  const problems = (steps ?? []).filter((s) => !isErrorEcho(s) && isProblem(s.status));
  if (!problems.length) return [];
  const step = (errorLine && problems.findLast((s) => carries(s, errorLine))) ?? problems.at(-1);
  return [step, ...failingPath(step.steps, errorLine)];
}

/** A bare test timeout (mocha or Playwright) says nothing about the action; the step's error does. */
export const isBareTimeout = (line) =>
  /^(Error: )?(Test timeout|Timeout) of \d+ms exceeded/.test(line);
export const allSteps = (steps) => (steps ?? []).flatMap((s) => [s, ...allSteps(s.steps)]);
/**
 * The text of a result's `known-defect` label, or null when it has none. A test writes it at
 * runtime with `addLabel("known-defect", "<text>")` from `@wdio/allure-reporter`; a `known-defect`
 * tag or a step named `known-defect: <text>` counts too.
 */
export function knownDefectOf(r) {
  const label = (r.labels ?? []).find((l) => l.name === "known-defect");
  if (label) return String(label.value ?? "").trim() || "known-defect";
  const step = allSteps(r.steps).find((s) => /^known-defect(:|$)/.test(s.name ?? ""));
  if (step) return step.name.replace(/^known-defect:?\s*/, "").trim() || "known-defect";
  const tagged = (r.labels ?? []).some((l) => l.name === "tag" && l.value === "known-defect");
  return tagged ? "known-defect" : null;
}

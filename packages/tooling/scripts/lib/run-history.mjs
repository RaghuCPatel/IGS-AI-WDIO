// Run analyzer: the run history (--history). Part of igs-analyze-run (scripts/analyze-run.mjs).
// Same behaviour as web-common's analyze-run --history (B67, CW-022 B), for IGS review AR-165
// (AR165-034): the analyzer read one run only, so nobody could tell a new failure from one failing
// for a week.
//
// The file is a small JSON document of earlier runs ({ version, keep, runs: [...] }, the last
// HISTORY_KEEP runs). Each failure is marked new or failing N runs in a row, the failures of the
// last run that no longer fail are listed as fixed, and each flaky test shows how often it was
// flaky lately. This run's record is appended when the digest is written.
import fs from "node:fs";
import path from "node:path";

import { caseIdOf } from "./run-errors.mjs";

export const HISTORY_KEEP = 60;

/**
 * The earlier runs in a history file. A missing file is a first run (no runs).
 * @param {string} file - the run-history file
 * @returns {object[]} the runs, oldest first
 * @throws {Error} when the file is not a run history (the caller makes it a usage error)
 */
export function readHistory(file) {
  if (!fs.existsSync(file)) return [];
  try {
    const h = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(h.runs) ? h.runs.filter((r) => Array.isArray(r?.failed)) : [];
  } catch (e) {
    throw new Error(`--history ${file}: not a run-history file (${e.message})`, { cause: e });
  }
}

/**
 * This run compared with the earlier ones; sets `runsFailing` on each test failure.
 * A test is keyed by its test case ID, else its title. A failed mocha hook is not a test and is
 * left out (as web-common leaves out its setup projects).
 * @param {object} ctx - `file`, `previous` (readHistory), and the analyzer's `failures`, `tests`,
 *   `results` and `summary`
 * @returns {object} the comparison, this run's `record`, and the earlier `runs`
 */
export function compareWithHistory({ file, previous, failures, tests, results, summary }) {
  const testFailed = failures.filter((f) => !f.setup);
  const keyOf = (f) => f.id ?? f.name;
  const failedKeys = [...new Set(testFailed.map(keyOf))];
  const flakyKeys = [
    ...new Set(tests.filter((t) => t.flaky).map((t) => caseIdOf(t.final.name) ?? t.final.name)),
  ];
  // Runs in a row before this one in which the test failed.
  const streak = (key) => {
    let n = 0;
    for (let i = previous.length - 1; i >= 0 && previous[i].failed.includes(key); i--) n++;
    return n;
  };
  const last = previous.at(-1) ?? null;
  for (const f of testFailed) f.runsFailing = streak(keyOf(f)) + 1;
  const starts = results.map((r) => r.start).filter(Number.isFinite);
  const stops = results.map((r) => r.stop).filter(Number.isFinite);
  return {
    file,
    previousRuns: previous.length,
    newFailures: failedKeys.filter((k) => streak(k) === 0),
    stillFailing: failedKeys
      .filter((k) => streak(k) > 0)
      .map((key) => ({ key, runs: streak(key) + 1 }))
      .sort((a, b) => b.runs - a.runs),
    fixed: last ? last.failed.filter((k) => !failedKeys.includes(k)) : [],
    flaky: flakyKeys.map((key) => ({
      key,
      inLast10: previous.slice(-9).filter((r) => (r.flaky ?? []).includes(key)).length + 1,
    })),
    record: {
      at: new Date(starts.length ? Math.min(...starts) : Date.now()).toISOString(),
      run: process.env.GITHUB_RUN_NUMBER ?? null,
      total: summary.total,
      passed: summary.passed,
      failedCount: summary.failed,
      broken: summary.broken,
      skipped: summary.skipped,
      flakyCount: summary.flaky,
      wallMs: starts.length && stops.length ? Math.max(...stops) - Math.min(...starts) : null,
      failed: failedKeys,
      flaky: flakyKeys,
    },
    runs: [...previous],
  };
}

/**
 * Appends this run to the history file (the last HISTORY_KEEP runs kept).
 * @param {object} history - compareWithHistory's result
 */
export function writeHistory(history) {
  const dir = path.dirname(history.file);
  if (dir && dir !== ".") fs.mkdirSync(dir, { recursive: true });
  const runs = [...history.runs, history.record].slice(-HISTORY_KEEP);
  fs.writeFileSync(history.file, JSON.stringify({ version: 1, keep: HISTORY_KEEP, runs }, null, 2));
}

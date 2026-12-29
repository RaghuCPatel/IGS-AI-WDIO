// Fixtures for the snapshot tests (usageSnapshot.test.mjs, usageSnapshot.cli.test.mjs): the built
// package (CJS and ESM), the CLI, a usage log and a repo to slice. Moved out of
// usageSnapshot.test.mjs for its size (IGS review AR-165, AR165-029), unchanged.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const require = createRequire(import.meta.url);
export const cjs = require(path.join(ROOT, "dist", "index.js"));
export const esm = await import(pathToFileURL(path.join(ROOT, "dist", "index.mjs")).href);
export const BIN = path.join(ROOT, "bin", "igs-usage.mjs");
export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-snap-"));

/** A log with raw records: two people on story P-1, one on P-10, one on a plain branch. */
export function makeLog() {
  const base = {
    model: "model-a",
    phase: "claude-code",
    input_units: 100,
    output_units: 10,
    cost: 1.5,
    cache_hit: false,
    duration_ms: 0,
    error: null,
    active_ms: 60000,
  };
  const rows = [
    {
      operation: "plan-manual-tests",
      branch: "story/P-1-a",
      user: "ann@x.com",
      ts: "2026-10-01T10:00:00.000Z",
    },
    {
      operation: "(no skill)",
      branch: "story/P-1-b",
      user: "ann@x.com",
      ts: "2026-10-02T10:00:00.000Z",
      cost: 0.5,
    },
    {
      operation: "plan-manual-tests",
      branch: "story/P-1-a",
      user: "Bob@X.com",
      ts: "2026-10-03T10:00:00.000Z",
      cost: 2,
    },
    {
      operation: "close-story",
      branch: "story/P-10-a",
      user: "ann@x.com",
      ts: "2026-10-04T10:00:00.000Z",
    },
    { operation: "(no skill)", branch: "main", user: "ann@x.com", ts: "2026-10-05T10:00:00.000Z" },
  ];
  const log = path.join(tmpDir(), "u.jsonl");
  fs.writeFileSync(log, rows.map((r) => JSON.stringify({ ...base, ...r })).join("\n") + "\n");
  return log;
}

export const baseRecord = {
  model: "model-a",
  phase: "claude-code",
  input_units: 100,
  output_units: 10,
  cost: 1,
  cache_hit: false,
  duration_ms: 0,
  error: null,
  active_ms: 60000,
  user: "ann@x.com",
};

/**
 * Sessions for slices: s1 on the story's capture/P-1-x branch, s2 run from another folder (on
 * main) once inside and once outside the 2026-11-17 window, s3 another session on main.
 */
export function sliceLog() {
  const rows = [
    { operation: "o", run_id: "s1/o", branch: "capture/P-1-x", ts: "2026-11-17T09:00:00.000Z" },
    { operation: "o", run_id: "s2/o", branch: "main", ts: "2026-11-17T10:00:00.000Z", cost: 2 },
    { operation: "o", run_id: "s2/o", branch: "main", ts: "2026-11-20T10:00:00.000Z", cost: 4 },
    { operation: "o", run_id: "s3/o", branch: "main", ts: "2026-11-17T11:00:00.000Z", cost: 8 },
  ];
  const log = path.join(tmpDir(), "u.jsonl");
  fs.writeFileSync(log, rows.map((r) => JSON.stringify({ ...baseRecord, ...r })).join("\n") + "\n");
  return log;
}

export const cli = (args, cwd, env = {}) =>
  spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

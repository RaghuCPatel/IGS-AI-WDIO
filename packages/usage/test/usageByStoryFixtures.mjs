// Fixtures for the usage-by-story tests (usageByStory.test.mjs, usageByStory.cli.test.mjs): the
// built package (CJS and ESM), the CLI, rates, a raw log and transcript builders. Moved out of
// usageByStory.test.mjs for its size (IGS review AR-165, AR165-029), unchanged.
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
export const RATES = { "model-a": { input_rate_per_unit: 1, output_rate_per_unit: 1 } };
export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-story-"));
export const jsonl = (entries) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
export const MIN = 60 * 1000;

/** Writes raw records (so ts / duration / user / branch can be anything) and returns the log. */
export function rawLog(records) {
  const log = path.join(tmpDir(), "u.jsonl");
  const base = {
    model: "model-a",
    phase: "claude-code",
    input_units: 1,
    output_units: 0,
    cost: 1,
    cache_hit: false,
    duration_ms: 0,
    error: null,
  };
  fs.writeFileSync(log, jsonl(records.map((r) => ({ ...base, ...r }))));
  return log;
}

// A one-session transcript folder: messages at the given minutes, all on `branch`.
export function transcriptDir(minutes, branch) {
  const dir = tmpDir();
  const at = (m) => new Date(Date.UTC(2026, 9, 1, 10, 0) + m * MIN).toISOString();
  const entries = minutes.map((m, i) => ({
    type: "assistant",
    timestamp: at(m),
    gitBranch: branch,
    message: {
      id: `m${i}`,
      model: "model-a",
      role: "assistant",
      content: [{ type: "text", text: "ok" }],
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  }));
  fs.writeFileSync(path.join(dir, "s1.jsonl"), jsonl(entries));
  return dir;
}

// Transcript entries for a hand-built session: an assistant message (id, minute, model) or a
// `/skill` command (minute, skill). All on `branch`.
export const at = (m) => new Date(Date.UTC(2026, 9, 1, 10, 0) + m * MIN).toISOString();
export const msg = (id, m, model = "model-a", branch = "story/P-1") => ({
  type: "assistant",
  timestamp: at(m),
  gitBranch: branch,
  message: {
    id,
    model,
    role: "assistant",
    content: [{ type: "text", text: "ok" }],
    usage: { input_tokens: 1, output_tokens: 1 },
  },
});
export const cmd = (m, skill) => ({
  type: "user",
  timestamp: at(m),
  message: { role: "user", content: `<command-name>/${skill}</command-name>` },
});
export const activeSum = (records) => records.reduce((n, r) => n + r.active_ms, 0);

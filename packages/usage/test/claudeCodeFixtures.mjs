// Fixtures for the Claude Code import tests (claudeCode.test.mjs, claudeCode.cli.test.mjs): the
// built package (CJS and ESM), the CLI, rates and builders for the transcript shapes Claude Code
// writes. Moved out of claudeCode.test.mjs for its size (IGS review AR-165, AR165-029), unchanged.
import assert from "node:assert/strict";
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

export const RATES = {
  "model-a": {
    input_rate_per_unit: 1,
    output_rate_per_unit: 10,
    cache_read_rate_per_unit: 0.1,
    cache_write_rate_per_unit: 1.25,
    cache_write_long_rate_per_unit: 2,
  },
  "model-plain": { input_rate_per_unit: 1, output_rate_per_unit: 10 },
};

export const close = (got, want) => assert.ok(Math.abs(got - want) < 1e-9, `${got} ≈ ${want}`);
export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-cc-"));
export const jsonl = (entries) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";

// --- transcript builders (the shapes Claude Code writes) -------------------------------------

export const t = (min) => new Date(Date.UTC(2026, 9, 1, 10, min)).toISOString();
export const usage = (input, output, read = 0, w5 = 0, w1h = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: read,
  cache_creation_input_tokens: w5 + w1h,
  cache_creation: { ephemeral_5m_input_tokens: w5, ephemeral_1h_input_tokens: w1h },
});
export const assistant = (
  id,
  min,
  u,
  content = [{ type: "text", text: "ok" }],
  model = "model-a",
) => ({
  type: "assistant",
  timestamp: t(min),
  requestId: `req_${id}`,
  message: { id, model, role: "assistant", content, usage: u },
});
export const command = (min, name) => ({
  type: "user",
  timestamp: t(min),
  message: {
    role: "user",
    content: `<command-name>/${name}</command-name>\n<command-args>x</command-args>`,
  },
});
export const skillCall = (id, min, skill, u) =>
  assistant(id, min, u, [{ type: "tool_use", id: `tu_${id}`, name: "Skill", input: { skill } }]);

export const on = (branch, entry) => ({ ...entry, gitBranch: branch });

export const SKILLS = ["plan-manual-tests", "pr-review"];
export const STORY = "story/PROJ-1-login";

export function session() {
  return [
    { type: "user", timestamp: t(0), message: { role: "user", content: "hello" } },
    assistant("m0", 1, usage(1, 2)), // before any skill; no branch recorded
    command(2, "model"), // built-in command: not a skill
    command(3, "plan-manual-tests"),
    on(STORY, assistant("m1", 4, usage(10, 20, 100, 0, 50))),
    // The same message repeated across lines (one per content block): counted once.
    on(
      STORY,
      assistant("m1", 4, usage(10, 20, 100, 0, 50), [
        { type: "tool_use", id: "x", name: "Read", input: {} },
      ]),
    ),
    assistant("syn", 5, usage(0, 0), [{ type: "text", text: "x" }], "<synthetic>"),
    on(STORY, skillCall("m2", 6, "anthropic-skills:pr-review", usage(5, 5, 0, 8, 0))),
    on(STORY, assistant("m3", 7, usage(1, 1))),
    // Another story whose key starts the same way: a branch filter must not pick it up.
    on("story/PROJ-10-other", assistant("m4", 8, usage(1, 1), undefined, "model-plain")),
  ];
}

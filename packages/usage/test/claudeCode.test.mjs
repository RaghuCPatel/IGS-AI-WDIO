// Claude Code session import and the cache-unit / run-id additions to the usage tracker,
// against the built package (CJS + ESM). Run after `npm run build`.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  cjs,
  esm,
  RATES,
  close,
  tmpDir,
  jsonl,
  t,
  usage,
  assistant,
  command,
  on,
  SKILLS,
  STORY,
  session,
} from "./claudeCodeFixtures.mjs";

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: cache units are priced per rate; a missing cache rate makes the cost unknown`, () => {
    const units = {
      input_units: 2,
      output_units: 1,
      cache_read_units: 10,
      cache_write_units: 4,
      cache_write_long_units: 3,
    };
    close(u.computeUsageCost(RATES, "model-a", units), 2 + 10 + 1 + 5 + 6);
    assert.equal(u.computeUsageCost(RATES, "model-plain", units), null);
    // Zero cache units need no cache rate; the two-number form still works.
    close(
      u.computeUsageCost(RATES, "model-plain", {
        input_units: 2,
        output_units: 1,
        cache_read_units: 0,
      }),
      12,
    );
    close(u.computeUsageCost(RATES, "model-plain", 2, 1), 12);
  });

  test(`${name}: optional record fields are written only when given and summed by the summary`, () => {
    const dir = tmpDir();
    const log = path.join(dir, "u.jsonl");
    const rec = u.createUsageRecorder({ logFile: log, rates: RATES });
    const plain = rec.record({ operation: "op", model: "model-a", input_units: 1 });
    assert.equal("cache_read_units" in plain, false);
    assert.equal("run_id" in plain, false);
    const full = rec.record({
      operation: "op",
      model: "model-a",
      input_units: 1,
      cache_read_units: 10,
      cache_write_long_units: 1,
      run_id: "s1/op",
    });
    close(full.cost, 1 + 1 + 2);
    assert.throws(
      () => rec.record({ operation: "op", model: "m", cache_read_units: -1 }),
      /cache_read_units/,
    );
    assert.throws(() => rec.record({ operation: "op", model: "m", run_id: "" }), /run_id/);

    const s = u.summarizeUsage(log);
    assert.equal(s.totals.cache_read_units, 10);
    assert.equal(s.totals.cache_write_long_units, 1);
    assert.equal(s.by_run["s1/op"].calls, 1);
    assert.equal(s.by_run[u.NO_RUN].calls, 1);
    assert.equal(s.recent[0].run_id, "s1/op");
    assert.deepEqual(Object.keys(s.by_run["s1/op"]), Object.keys(s.totals));
  });

  test(`${name}: rate tables reject a malformed cache rate`, () => {
    const file = path.join(tmpDir(), "rates.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        m: { input_rate_per_unit: 1, output_rate_per_unit: 1, cache_read_rate_per_unit: "0.1" },
      }),
    );
    assert.throws(
      () => u.loadUsageRates(file),
      /cache_read_rate_per_unit must be a non-negative number/,
    );
  });

  test(`${name}: a session splits at known skills, de-duplicates messages and skips synthetic ones`, () => {
    const msgs = u.readClaudeCodeSession(jsonl(session()), [], SKILLS);
    const by = Object.fromEntries(msgs.map((m) => [m.id, m]));
    assert.deepEqual(Object.keys(by).sort(), ["m0", "m1", "m2", "m3", "m4"]);
    assert.equal(by.m0.skill, u.NO_SKILL);
    assert.equal(by.m1.skill, "plan-manual-tests");
    assert.equal(by.m1.cache_read_units, 100);
    assert.equal(by.m1.cache_write_long_units, 50);
    // A Skill tool call starts the run on its own message; a plugin prefix is accepted.
    assert.equal(by.m2.skill, "pr-review");
    assert.equal(by.m2.cache_write_units, 8);
    assert.equal(by.m3.skill, "pr-review");
  });

  test(`${name}: subagent messages go to the skill running when they were sent`, () => {
    const sub = [
      assistant("s1", 5, usage(7, 7)), // during plan-manual-tests (started at minute 3)
      assistant("s2", 9, usage(3, 3)), // during pr-review (started at minute 6)
      assistant("m1", 4, usage(10, 20)), // already in the main transcript: ignored
    ];
    const msgs = u.readClaudeCodeSession(jsonl(session()), [jsonl(sub)], SKILLS);
    const by = Object.fromEntries(msgs.map((m) => [m.id, m]));
    assert.equal(by.s1.skill, "plan-manual-tests");
    assert.equal(by.s2.skill, "pr-review");
    assert.equal(msgs.length, 7);
  });

  test(`${name}: without the skill list every message is "(no skill)"; old-style usage still reads`, () => {
    const old = {
      input_tokens: 1,
      output_tokens: 1,
      cache_read_input_tokens: 2,
      cache_creation_input_tokens: 3,
    };
    const msgs = u.readClaudeCodeSession(
      jsonl([command(0, "plan-manual-tests"), assistant("a", 1, old)]),
      [],
      [],
    );
    assert.equal(msgs[0].skill, u.NO_SKILL);
    assert.equal(msgs[0].cache_write_units, 3);
    assert.equal(msgs[0].cache_write_long_units, 0);
  });

  test(`${name}: aggregation gives one entry per (skill, model) with the run id and time span`, () => {
    const msgs = u.readClaudeCodeSession(jsonl(session()), [], SKILLS);
    const entries = u.aggregateClaudeCodeMessages("sess", msgs);
    const key = (e) => `${e.operation}|${e.model}`;
    assert.deepEqual(entries.map(key).sort(), [
      `${u.NO_SKILL}|model-a`,
      "plan-manual-tests|model-a",
      "pr-review|model-a",
      "pr-review|model-plain",
    ]);
    const review = entries.find((e) => key(e) === "pr-review|model-a");
    assert.equal(review.run_id, "sess/pr-review");
    assert.equal(review.phase, u.CLAUDE_CODE_PHASE);
    assert.equal(review.input_units, 6);
    assert.equal(review.cache_write_units, 8);
    assert.equal(review.duration_ms, 60_000);
    assert.equal(review.ts, t(7));
    assert.equal(review.branch, STORY);
    assert.equal("branch" in entries.find((e) => e.operation === u.NO_SKILL), false);
  });

  test(`${name}: a session that changes branch gives one entry per branch; "HEAD" is no branch`, () => {
    const msgs = u.readClaudeCodeSession(
      jsonl([
        command(0, "pr-review"),
        on("story/A-1-x", assistant("a", 1, usage(1, 1))),
        on("story/B-2-y", assistant("b", 2, usage(2, 2))),
        on("HEAD", assistant("c", 3, usage(3, 3))),
      ]),
      [],
      SKILLS,
    );
    assert.deepEqual(
      msgs.map((m) => m.branch),
      ["story/A-1-x", "story/B-2-y", undefined],
    );
    const entries = u.aggregateClaudeCodeMessages("sess", msgs);
    assert.equal(entries.length, 3);
    assert.ok(entries.every((e) => e.run_id === "sess/pr-review"));
  });

  test(`${name}: summary --branch covers only matching records`, () => {
    const log = path.join(tmpDir(), "u.jsonl");
    const rec = u.createUsageRecorder({ logFile: log, rates: RATES });
    rec.record({ operation: "a", model: "model-a", input_units: 1, branch: "story/PROJ-1-login" });
    rec.record({ operation: "b", model: "model-a", input_units: 2, branch: "story/PROJ-1" });
    rec.record({ operation: "c", model: "model-a", input_units: 4, branch: "story/PROJ-10-x" });
    rec.record({ operation: "d", model: "model-a", input_units: 8 }); // no branch
    assert.throws(() => rec.record({ operation: "e", model: "m", branch: "" }), /branch/);
    const s = u.summarizeUsage(log, { branch: "^story/PROJ-1(-|$)" });
    assert.equal(s.totals.calls, 2);
    assert.equal(s.totals.input_units, 3);
    assert.equal(s.branch_pattern, "^story/PROJ-1(-|$)");
    assert.equal("branch_pattern" in u.summarizeUsage(log), false);
    assert.equal(u.summarizeUsage(log).totals.calls, 4);
    assert.throws(() => u.summarizeUsage(log, { branch: "(" }));
  });

  test(`${name}: transcript folders are found by project slug`, () => {
    const config = tmpDir();
    const project = path.join(tmpDir(), "My Repo");
    const slug = u.claudeCodeProjectSlug(project);
    assert.match(slug, /-My-Repo$/);
    assert.doesNotMatch(slug, /[^A-Za-z0-9-]/);
    fs.mkdirSync(path.join(config, "projects", slug), { recursive: true });
    fs.mkdirSync(path.join(config, "projects", "other"), { recursive: true });
    assert.deepEqual(u.findClaudeCodeTranscriptDirs(project, config), [
      path.join(config, "projects", slug),
    ]);
    assert.deepEqual(u.findClaudeCodeTranscriptDirs(path.join(project, "x"), config), []);
  });

  test(`${name}: worktree lookup adds the other trees' folders, never an unrelated one`, () => {
    const config = tmpDir();
    const base = tmpDir();
    const main = path.join(base, "repo");
    const wt = path.join(tmpDir(), "wt-story"); // a linked worktree outside the main checkout
    const other = path.join(base, "unrelated");
    for (const d of [main, wt, other]) fs.mkdirSync(d, { recursive: true });
    const folder = (dir, name = u.claudeCodeProjectSlug(dir)) => {
      const f = path.join(config, "projects", name);
      fs.mkdirSync(f, { recursive: true });
      fs.writeFileSync(path.join(f, "s.jsonl"), jsonl([{ type: "user", cwd: dir }]));
      return f;
    };
    const mainF = folder(main);
    const wtF = folder(wt);
    folder(other);
    // A folder named after another spelling of the worktree (a short 8.3 path, say): kept by the
    // working directory its transcripts record.
    const aliasF = folder(path.join(wt, "sub"), "C--SHORT-1-wt-story-sub");

    // Default lookup from the worktree: its own folder only (unchanged behaviour).
    assert.deepEqual(u.findClaudeCodeTranscriptDirs(wt, config), [wtF]);
    const all = u.findClaudeCodeWorktreeTranscriptDirs(wt, config, [main, wt]);
    assert.deepEqual(all, [mainF, wtF, aliasF].sort());
    // From the main checkout the same set: every tree of the repo, whichever one runs it.
    assert.deepEqual(u.findClaudeCodeWorktreeTranscriptDirs(main, config, [main, wt]), all);
    // Not in a repo (no trees): just the project's own folders.
    assert.deepEqual(u.findClaudeCodeWorktreeTranscriptDirs(main, config, []), [mainF]);
  });
}

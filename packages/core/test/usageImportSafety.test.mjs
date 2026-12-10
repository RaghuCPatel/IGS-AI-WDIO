// Review fixes for the Claude Code import and re-pricing (STATUS.md B12): the log as the only
// record of what was imported (crashes, top-ups), the lock and its stale-lock takeover, premium
// modes, fallback ids, sessions in subfolders/worktrees, re-pricing unpriced records only, and
// per-command CLI flags.
// Runs against the built package (ESM). Run after `npm run build`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const u = await import(pathToFileURL(path.join(ROOT, "dist", "usage", "index.mjs")).href);
const BIN = path.join(ROOT, "bin", "igs-usage.mjs");

const RATES = {
  "model-a": {
    input_rate_per_unit: 1,
    output_rate_per_unit: 10,
    cache_read_rate_per_unit: 0.1,
    cache_write_rate_per_unit: 1.25,
    cache_write_long_rate_per_unit: 2,
  },
};

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-safe-"));
const jsonl = (entries) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
const lines = (file) => fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
const t = (min) => new Date(Date.UTC(2026, 9, 1, 10, min)).toISOString();
const usage = (input, output, extra = {}) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  ...extra,
});
const assistant = (id, min, u2, more = {}) => ({
  type: "assistant",
  timestamp: t(min),
  requestId: `req_${id}`,
  uuid: `uuid_${id}`,
  cwd: more.cwd,
  message: { id, model: more.model ?? "model-a", role: "assistant", content: [], usage: u2 },
});

/** A project with one skill and a transcript folder holding `sessions` ({ id: entries[] }). */
function project(sessions) {
  const dir = path.join(tmpDir(), "repo");
  fs.mkdirSync(path.join(dir, ".claude", "skills", "pr-review"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".claude", "skills", "pr-review", "SKILL.md"), "# s\n");
  const config = tmpDir();
  const tdir = path.join(config, "projects", u.claudeCodeProjectSlug(dir));
  fs.mkdirSync(tdir, { recursive: true });
  for (const [id, entries] of Object.entries(sessions)) {
    fs.writeFileSync(path.join(tdir, `${id}.jsonl`), jsonl(entries));
  }
  const log = path.join(tmpDir(), ".igs-usage", "usage.jsonl");
  return {
    dir,
    config,
    tdir,
    log,
    opts: { projectDir: dir, claudeConfigDir: config, logFile: log, rates: RATES },
  };
}

test("a crash part-way through, then new messages in the same group, counts everything once", () => {
  const plain = (id, min, u2) => assistant(id, min, u2, { model: "model-b" });
  const p = project({
    s1: [
      assistant("m1", 1, usage(10, 10)),
      assistant("m2", 2, usage(5, 5)),
      plain("p1", 3, usage(7, 7)),
    ],
  });
  const full = u.importClaudeCodeUsage(p.opts);
  assert.equal(full.records.length, 2);
  // Simulate a crash after the first record: the second line is torn half-way.
  const [line1, line2] = lines(p.log);
  fs.writeFileSync(p.log, `${line1}\n${line2.slice(0, 20)}`);
  // Meanwhile a new message joins the first record's group.
  fs.appendFileSync(path.join(p.tdir, "s1.jsonl"), jsonl([assistant("m3", 4, usage(1, 1))]));
  const again = u.importClaudeCodeUsage(p.opts);
  assert.equal(again.messages_already_imported, 2, "m1 and m2 are in the log");
  assert.deepEqual(again.records.map((r) => r.sources.map((s) => s[0])).sort(), [["m3"], ["p1"]]);
  const s = u.summarizeUsage(p.log);
  assert.equal(s.totals.input_units, 10 + 5 + 7 + 1);
  assert.equal(s.skipped_lines, 1, "only the torn line");
  assert.equal(u.importClaudeCodeUsage(p.opts).messages_imported, 0);
});

test("a lock held by a live run stops an import; a dry run needs no lock", () => {
  const p = project({ s1: [assistant("m1", 1, usage(1, 1))] });
  fs.mkdirSync(path.dirname(p.log), { recursive: true });
  fs.writeFileSync(`${p.log}.lock`, `${process.pid} now\n`); // this process: alive
  assert.throws(() => u.importClaudeCodeUsage(p.opts), /held by another run that is still going/);
  assert.equal(fs.existsSync(p.log), false);
  assert.equal(u.importClaudeCodeUsage({ ...p.opts, dryRun: true }).records.length, 1);
  fs.rmSync(`${p.log}.lock`);
  u.importClaudeCodeUsage(p.opts);
  assert.equal(fs.existsSync(`${p.log}.lock`), false, "the lock is released after a run");
});

test("a lock left by a dead run, or an old one, is taken over", () => {
  const lockOf = (p) => `${p.log}.lock`;
  const dead = project({ s1: [assistant("m1", 1, usage(1, 1))] });
  fs.mkdirSync(path.dirname(dead.log), { recursive: true });
  fs.writeFileSync(lockOf(dead), "2147483646 2026-10-07T00:00:00Z\n"); // no such process
  assert.equal(u.importClaudeCodeUsage(dead.opts).messages_imported, 1);
  assert.equal(fs.existsSync(lockOf(dead)), false);

  const old = project({ s1: [assistant("m1", 1, usage(1, 1))] });
  fs.mkdirSync(path.dirname(old.log), { recursive: true });
  fs.writeFileSync(lockOf(old), `${process.pid} long ago\n`); // a live PID, but reused?
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  fs.utimesSync(lockOf(old), twoHoursAgo, twoHoursAgo);
  assert.equal(u.importClaudeCodeUsage(old.opts).messages_imported, 1);

  // An empty lock is still being written by its owner for a few seconds, then it is stale.
  const fresh = project({ s1: [assistant("m1", 1, usage(1, 1))] });
  fs.mkdirSync(path.dirname(fresh.log), { recursive: true });
  fs.writeFileSync(lockOf(fresh), "");
  assert.throws(() => u.importClaudeCodeUsage(fresh.opts), /held by another run/);
  const aMinuteAgo = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(lockOf(fresh), aMinuteAgo, aMinuteAgo);
  assert.equal(u.importClaudeCodeUsage(fresh.opts).messages_imported, 1);
});

test("two equal top-ups of one message are both counted", () => {
  const p = project({ s1: [assistant("m1", 1, usage(10, 3))] });
  u.importClaudeCodeUsage(p.opts);
  for (const out of [53, 103]) {
    fs.appendFileSync(path.join(p.tdir, "s1.jsonl"), jsonl([assistant("m1", 1, usage(10, out))]));
    const r = u.importClaudeCodeUsage(p.opts);
    assert.deepEqual(
      r.records.map((x) => x.output_units),
      [50],
    );
    assert.deepEqual(r.records[0].sources, [["m1", 10, out, 0, 0, 0]]);
  }
  assert.equal(u.summarizeUsage(p.log).totals.output_units, 103);
});

test("a message imported while still being written is topped up by its growth only", () => {
  const p = project({ s1: [assistant("m1", 1, usage(10, 3))] });
  u.importClaudeCodeUsage(p.opts);
  // The rest of the message arrives: same id, more output tokens.
  fs.appendFileSync(path.join(p.tdir, "s1.jsonl"), jsonl([assistant("m1", 1, usage(10, 50))]));
  const topUp = u.importClaudeCodeUsage(p.opts);
  assert.equal(topUp.messages_imported, 1);
  assert.deepEqual(
    topUp.records.map((r) => [r.input_units, r.output_units]),
    [[0, 47]],
  );
  const s = u.summarizeUsage(p.log);
  assert.equal(s.totals.input_units, 10);
  assert.equal(s.totals.output_units, 50);
  assert.equal(u.importClaudeCodeUsage(p.opts).messages_imported, 0);
});

test("repeated lines of one message keep the largest value of each field", () => {
  const msgs = u.readClaudeCodeSession(
    jsonl([assistant("m1", 1, usage(10, 3)), assistant("m1", 1, usage(10, 40))]),
    [],
    [],
  );
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].output_units, 40);
});

test("a message whose later line calls the Skill tool belongs to that skill", () => {
  const text = assistant("m1", 1, usage(10, 10));
  const call = {
    ...assistant("m1", 1, usage(10, 10)),
    message: {
      ...text.message,
      content: [{ type: "tool_use", id: "t", name: "Skill", input: { skill: "pr-review" } }],
    },
  };
  const msgs = u.readClaudeCodeSession(jsonl([text, call]), [], ["pr-review"]);
  assert.deepEqual(
    msgs.map((m) => [m.id, m.skill]),
    [["m1", "pr-review"]],
  );
});

test("fast mode and non-standard tiers get their own model key, so they are never priced as standard", () => {
  const msgs = u.readClaudeCodeSession(
    jsonl([
      assistant("std", 1, usage(1, 1, { speed: "standard", service_tier: "standard" })),
      assistant("fast", 2, usage(1, 1, { speed: "fast", service_tier: "standard" })),
      assistant("prio", 3, usage(1, 1, { service_tier: "priority" })),
    ]),
    [],
    [],
  );
  assert.deepEqual(
    msgs.map((m) => m.model),
    ["model-a", "model-a:fast", "model-a:priority"],
  );
  const recs = u.aggregateClaudeCodeMessages("s", msgs).map((e) => u.buildUsageRecord(e, RATES));
  assert.equal(recs.find((r) => r.model === "model-a:fast").cost, null);
});

test("fallback ids are prefixed, so they never equal a real message id", () => {
  const noId = (id, rid, uuid) => ({
    type: "assistant",
    timestamp: t(1),
    requestId: rid,
    uuid,
    message: { model: "model-a", content: [], usage: usage(1, 1) },
  });
  const msgs = u.readClaudeCodeSession(
    jsonl([assistant("abc", 1, usage(1, 1)), noId(null, "abc", "x"), noId(null, undefined, "abc")]),
    [],
    [],
  );
  assert.deepEqual(msgs.map((m) => m.id).sort(), ["abc", "req:abc", "uuid:abc"]);
});

test("sessions started in a subfolder or worktree are found; a sibling repo is not", () => {
  const base = tmpDir();
  const repo = path.join(base, "repo");
  const config = tmpDir();
  const projects = path.join(config, "projects");
  const mk = (cwd) => {
    const d = path.join(projects, u.claudeCodeProjectSlug(cwd));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "s.jsonl"), jsonl([assistant("m", 1, usage(1, 1), { cwd })]));
    return d;
  };
  const own = mk(repo);
  const sub = mk(path.join(repo, "apps", "X"));
  const worktree = mk(path.join(repo, ".claude", "worktrees", "story-1"));
  mk(path.join(base, "repo-old")); // a sibling whose slug starts the same way
  assert.deepEqual(u.findClaudeCodeTranscriptDirs(repo, config), [own, worktree, sub].sort());

  // `my.repo` and `my-repo` share a slug: the folder belongs to whichever its sessions ran in.
  const dotted = path.join(base, "my.repo");
  const shared = mk(path.join(base, "my-repo"));
  assert.equal(u.claudeCodeProjectSlug(dotted), path.basename(shared));
  assert.deepEqual(u.findClaudeCodeTranscriptDirs(dotted, config), []);
  assert.deepEqual(u.findClaudeCodeTranscriptDirs(path.join(base, "my-repo"), config), [shared]);
});

test("reprice keeps a CRLF log's line endings and removes its temp file on failure", () => {
  const log = path.join(tmpDir(), "usage.jsonl");
  const rec = (model, cost) =>
    JSON.stringify({
      ts: "t",
      operation: "o",
      model,
      phase: null,
      input_units: 2,
      output_units: 0,
      cost,
      cache_hit: false,
      duration_ms: 0,
      error: null,
    });
  fs.writeFileSync(log, `${rec("model-a", 1)}\r\n${rec("model-b", null)}\r\n`);
  const r = u.repriceUnpricedUsage({
    logFile: log,
    rates: { "model-b": { input_rate_per_unit: 3, output_rate_per_unit: 0 } },
  });
  assert.equal(r.repriced, 1);
  const text = fs.readFileSync(log, "utf8");
  assert.equal(text.split("\r\n").length, 3, text);
  assert.equal(JSON.parse(text.split("\r\n")[1]).cost, 6);
  assert.deepEqual(
    fs.readdirSync(path.dirname(log)).filter((f) => f.endsWith(".tmp")),
    [],
  );
});

test("reprice fills in unpriced records only; priced records and other lines stay as they were", () => {
  const log = path.join(tmpDir(), "usage.jsonl");
  // Written when model-b had no price and model-a's price was 1/10.
  const early = u.createUsageRecorder({
    logFile: log,
    rates: { "model-a": { input_rate_per_unit: 1, output_rate_per_unit: 10 } },
  });
  early.record({ operation: "op", model: "model-a", input_units: 2 });
  early.record({ operation: "op", model: "model-b", input_units: 3, run_id: "s/op" });
  early.record({ operation: "op", model: "model-c", input_units: 4 });
  fs.appendFileSync(log, "not json\n");
  const before = lines(log);

  // Prices change for model-a and are added for model-b; model-c is still missing.
  const now = {
    "model-a": { input_rate_per_unit: 100, output_rate_per_unit: 100 },
    "model-b": { input_rate_per_unit: 5, output_rate_per_unit: 5 },
  };
  const dry = u.repriceUnpricedUsage({ logFile: log, rates: now, dryRun: true });
  assert.equal(dry.repriced, 1);
  assert.equal(dry.backup_file, null);
  assert.deepEqual(lines(log), before);

  const r = u.repriceUnpricedUsage({ logFile: log, rates: now });
  assert.equal(r.repriced, 1);
  assert.deepEqual({ ...r.still_unpriced }, { "model-c": 1 });
  assert.deepEqual(lines(r.backup_file), before);
  assert.match(path.basename(r.backup_file), /^usage\..+\.bak\.jsonl$/);
  const after = lines(log);
  assert.equal(after[0], before[0], "a priced record is never changed by a later price");
  assert.equal(after[2], before[2]);
  assert.equal(after[3], "not json");
  const b = JSON.parse(after[1]);
  assert.equal(b.cost, 15);
  assert.equal(b.run_id, "s/op");
  assert.ok(b.priced_at);
  assert.equal(u.summarizeUsage(log).totals.unknown_cost_calls, 1);
  // Nothing left to price: no rewrite, no backup.
  assert.equal(u.repriceUnpricedUsage({ logFile: log, rates: now }).backup_file, null);
});

test("cli: reprice needs --unpriced; options of another command are rejected, not ignored", () => {
  const log = path.join(tmpDir(), "usage.jsonl");
  const status = (...args) => {
    try {
      execFileSync(process.execPath, [BIN, ...args], { stdio: "pipe" });
      return 0;
    } catch (e) {
      return e.status;
    }
  };
  assert.equal(status("reprice", "--log", log), 2);
  assert.equal(status("reprice", "--unpriced", "--log", log), 0);
  assert.equal(status("summary", "--skill", "x", "--log", log), 2);
  assert.equal(
    status("record", "--operation", "o", "--model", "m", "--branch", "b", "--log", log),
    2,
  );
  assert.equal(status("summary", "--branch", "^story/", "--log", log), 0);
});

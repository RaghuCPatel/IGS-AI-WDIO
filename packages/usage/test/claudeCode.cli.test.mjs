// Importing Claude Code sessions end to end: worktrees, the import's records, dry runs and
// warnings, the CLI, the dashboard, summary filters and the server. Split from
// claudeCode.test.mjs for its size (IGS review AR-165, AR165-029).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  cjs,
  esm,
  BIN,
  RATES,
  close,
  tmpDir,
  jsonl,
  usage,
  assistant,
  on,
  SKILLS,
  STORY,
  session,
} from "./claudeCodeFixtures.mjs";

test("gitWorktreeDirs lists the main checkout and its linked worktrees; [] outside a repo", () => {
  const repo = path.join(tmpDir(), "repo");
  fs.mkdirSync(repo);
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "ann@x.com");
  git("config", "user.name", "Ann");
  fs.writeFileSync(path.join(repo, "README.md"), "x\n");
  git("add", "README.md");
  git("commit", "-q", "-m", "init");
  const wt = path.join(tmpDir(), "wt");
  git("worktree", "add", "-q", "-b", "story/P-1-x", wt);
  const real = (p) => fs.realpathSync.native(p);
  for (const u of [cjs, esm]) {
    assert.deepEqual(u.gitWorktreeDirs(wt).map(real), [real(repo), real(wt)]);
    assert.deepEqual(u.gitWorktreeDirs(repo).map(real), [real(repo), real(wt)]);
    assert.deepEqual(u.gitWorktreeDirs(tmpDir()), []);
  }
});

test("import: worktrees option reads a linked worktree's sessions; off by default", () => {
  const repo = path.join(tmpDir(), "repo");
  fs.mkdirSync(repo);
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "ann@x.com");
  git("config", "user.name", "Ann");
  fs.writeFileSync(path.join(repo, "README.md"), "x\n");
  git("add", "README.md");
  git("commit", "-q", "-m", "init");
  const wt = path.join(tmpDir(), "wt");
  git("worktree", "add", "-q", "-b", "story/PROJ-1-login", wt);
  const config = tmpDir();
  const dir = path.join(config, "projects", esm.claudeCodeProjectSlug(wt));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "sess-w.jsonl"),
    jsonl([{ type: "user", cwd: wt }, on(STORY, assistant("w1", 1, usage(3, 4)))]),
  );
  const opts = { projectDir: repo, claudeConfigDir: config, skillNames: [], rates: RATES };
  const off = esm.importClaudeCodeUsage({ ...opts, logFile: path.join(tmpDir(), "a.jsonl") });
  assert.equal(off.messages_imported, 0, "the main checkout alone does not see the worktree");
  const on_ = esm.importClaudeCodeUsage({
    ...opts,
    worktrees: true,
    logFile: path.join(tmpDir(), "b.jsonl"),
  });
  assert.equal(on_.messages_imported, 1);
  assert.equal(on_.records[0].branch, STORY);
});

/** A fake project with skills and a fake Claude Code config dir holding one session. */
function fixture() {
  const project = path.join(tmpDir(), "repo");
  for (const s of SKILLS) {
    fs.mkdirSync(path.join(project, ".claude", "skills", s), { recursive: true });
    fs.writeFileSync(path.join(project, ".claude", "skills", s, "SKILL.md"), "# skill\n");
  }
  fs.mkdirSync(path.join(project, ".github", "skills", "not-a-skill"), { recursive: true });
  const config = tmpDir();
  const dir = path.join(config, "projects", esm.claudeCodeProjectSlug(project));
  fs.mkdirSync(path.join(dir, "sess-1", "subagents"), { recursive: true });
  fs.writeFileSync(path.join(dir, "sess-1.jsonl"), jsonl(session()));
  fs.writeFileSync(
    path.join(dir, "sess-1", "subagents", "agent-a.jsonl"),
    jsonl([on(STORY, assistant("s1", 5, usage(7, 7)))]),
  );
  const log = path.join(tmpDir(), ".igs-usage", "usage.jsonl");
  return { project, config, dir, log };
}

test("import: records each skill run once, tops up a grown session, and never double counts", () => {
  const { project, config, dir, log } = fixture();
  assert.deepEqual(esm.readProjectSkillNames(project), SKILLS);
  const opts = { projectDir: project, claudeConfigDir: config, logFile: log, rates: RATES };

  const first = esm.importClaudeCodeUsage(opts);
  assert.deepEqual(first.warnings, []);
  assert.equal(first.sessions_scanned, 1);
  assert.equal(first.messages_imported, 6);
  assert.equal(first.records.length, 4);
  const plan = first.records.find((r) => r.operation === "plan-manual-tests");
  // m1 (10 in, 20 out, 100 read, 50 long write) + subagent s1 (7 in, 7 out).
  close(plan.cost, 17 * 1 + 27 * 10 + 100 * 0.1 + 50 * 2);
  assert.equal(first.records.find((r) => r.model === "model-plain").cost, 1 + 10);
  // The log is the only record of what was imported: each line lists its messages.
  assert.equal(
    first.records.reduce((n, r) => n + r.sources.length, 0),
    6,
  );
  assert.deepEqual(plan.sources.map((s) => s[0]).sort(), ["m1", "s1"]);
  assert.deepEqual(fs.readdirSync(path.dirname(log)), ["usage.jsonl"]);

  const again = esm.importClaudeCodeUsage(opts);
  assert.equal(again.messages_imported, 0);
  assert.equal(again.messages_already_imported, 6);
  assert.equal(again.records.length, 0);

  fs.appendFileSync(path.join(dir, "sess-1.jsonl"), jsonl([assistant("m5", 20, usage(2, 2))]));
  const topUp = esm.importClaudeCodeUsage(opts);
  assert.equal(topUp.messages_imported, 1);
  assert.deepEqual(
    topUp.records.map((r) => [r.operation, r.input_units]),
    [["pr-review", 2]],
  );

  const s = esm.summarizeUsage(log);
  assert.equal(s.totals.calls, 5);
  // pr-review: m2 + m3 (model-a), m4 (model-plain), then the top-up m5.
  assert.equal(s.by_operation["pr-review"].input_units, 6 + 1 + 2);
  assert.equal(s.by_run["sess-1/pr-review"].calls, 3);
});

test("import: dry run writes nothing; skills-only drops messages outside a skill", () => {
  const { project, config, log } = fixture();
  const dry = esm.importClaudeCodeUsage({
    projectDir: project,
    claudeConfigDir: config,
    logFile: log,
    rates: RATES,
    dryRun: true,
    skillsOnly: true,
  });
  assert.equal(fs.existsSync(path.dirname(log)), false);
  assert.equal(dry.messages_imported, 5);
  assert.ok(dry.records.every((r) => r.operation !== esm.NO_SKILL));
  assert.ok(
    dry.records.every((r) => r.cost !== null),
    "a dry run still prices the records",
  );
});

test("import: missing transcripts and skills are warnings, not errors", () => {
  const r = esm.importClaudeCodeUsage({
    projectDir: tmpDir(),
    claudeConfigDir: tmpDir(),
    logFile: path.join(tmpDir(), "u.jsonl"),
    rates: {},
  });
  assert.equal(r.sessions_scanned, 0);
  assert.equal(r.warnings.length, 2);
  assert.match(r.warnings[0], /No Claude Code transcripts found/);
  assert.match(r.warnings[1], /No skills found/);
});

test("cli: import-claude-code with explicit folders, then summary", () => {
  const { project, dir, log } = fixture();
  const rates = path.join(tmpDir(), "rates.json");
  fs.writeFileSync(rates, JSON.stringify(RATES));
  const run = (...args) => execFileSync(process.execPath, [BIN, ...args], { encoding: "utf8" });
  const out = JSON.parse(
    run(
      "import-claude-code",
      "--project",
      project,
      "--transcripts",
      dir,
      "--skill",
      "pr-review",
      "--log",
      log,
      "--rates",
      rates,
    ),
  );
  // Without --verbose the import prints counts only.
  assert.equal(typeof out.records, "number");
  assert.equal(out.skill_names, 1);
  const s = JSON.parse(run("summary", "--log", log));
  // Only pr-review counts as a skill here, so plan-manual-tests messages are "(no skill)".
  assert.deepEqual(Object.keys(s.by_operation).sort(), [esm.NO_SKILL, "pr-review"]);
  assert.ok(s.by_run["sess-1/pr-review"]);
  // One story's cost: its branch only (PROJ-10 and the branchless message are left out).
  const story = JSON.parse(
    run("summary", "--log", log, "--limit", "0", "--branch", "^story/PROJ-1(-|$)"),
  );
  assert.equal(story.totals.input_units, 10 + 7 + 5 + 1);
  assert.equal(story.branch_pattern, "^story/PROJ-1(-|$)");
  assert.throws(
    () => run("summary", "--log", log, "--branch", "("),
    (e) => e.status === 2,
  );
  assert.equal(
    JSON.parse(
      run(
        "import-claude-code",
        "--transcripts",
        dir,
        "--skill",
        "pr-review",
        "--log",
        log,
        "--rates",
        rates,
      ),
    ).messages_imported,
    0,
  );
});

test("dashboard: the skill-runs table appears only when records carry a run id", async () => {
  const render = async (summary) => {
    const byId = new Map();
    class Node {
      constructor() {
        this.children = [];
        this.textContent = "";
        this.hidden = false;
      }
      append(...n) {
        this.children.push(...n);
      }
      replaceChildren(...n) {
        this.children = n;
      }
      addEventListener() {}
      get text() {
        return [this.textContent, ...this.children.map((c) => c.text)].join(" ");
      }
    }
    const document = {
      createElement: () => new Node(),
      getElementById: (id) => byId.get(id) ?? byId.set(id, new Node()).get(id),
    };
    const script = esm.USAGE_DASHBOARD_HTML.match(/<script>([\s\S]*)<\/script>/)[1];
    new Function("document", "fetch", script)(document, async () => ({
      ok: true,
      json: async () => summary,
    }));
    await new Promise((r) => setTimeout(r, 0));
    return document;
  };
  const dir = tmpDir();
  const log = path.join(dir, "u.jsonl");
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  rec.record({ operation: "heal", model: "model-a", input_units: 1 });
  const without = await render(esm.summarizeUsage(log));
  assert.equal(without.getElementById("runs").hidden, true);
  rec.record({
    operation: "pr-review",
    model: "model-a",
    input_units: 2,
    output_units: 3,
    cache_read_units: 5,
    run_id: "abc/pr-review",
    branch: "story/PROJ-1-login",
    sources: [
      ["m1", 1, 1, 5, 0, 0],
      ["m2", 1, 2, 0, 0, 0],
    ],
    ts: "2026-10-01T10:00:00.000Z",
  });
  const withRuns = await render(esm.summarizeUsage(log));
  assert.equal(withRuns.getElementById("error").textContent, "");
  const runs = withRuns.getElementById("runs");
  assert.equal(runs.hidden, false);
  // Date, skill, model, person (none recorded), branch, requests (2 sources), tokens (2 + 3 + 5), cost.
  assert.match(runs.text, /Skill runs/);
  assert.match(runs.text, /pr-review model-a \(unknown\) story\/PROJ-1-login 2 10 /);
  assert.match(runs.text, /1 run\./);
  assert.doesNotMatch(runs.text, /\(none\)/);
  const tiles = withRuns.getElementById("tiles").text;
  assert.match(tiles, /Requests 3 2 records/, "the heal record counts 1, the imported one 2");
  assert.match(tiles, /Prompt cache/);
  assert.match(tiles, /cache 5 read/);
  assert.doesNotMatch(withRuns.getElementById("by-model").text, /Cache hits/);
});

test("summary: runs list, requests from sources, and story / date filters", () => {
  const log = path.join(tmpDir(), "u.jsonl");
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  const add = (run, ts, branch, n, op = "pr-review") =>
    rec.record({
      operation: op,
      model: "model-a",
      input_units: 1,
      run_id: run,
      branch,
      ts,
      sources: Array.from({ length: n }, (_, i) => [`${run}-${i}`, 1, 0, 0, 0, 0]),
    });
  add("s1/plan", "2026-10-01T09:00:00Z", "story/PROJ-1-login", 3, "plan");
  add("s1/plan", "2026-10-01T11:00:00Z", "story/PROJ-1-login", 2, "plan");
  add("s2/pr-review", "2026-10-03T10:00:00Z", "story/PROJ-10-other", 4);
  rec.record({ operation: "heal", model: "model-a", ts: "2026-10-02T10:00:00Z" });

  const all = esm.summarizeUsage(log);
  assert.equal(all.totals.calls, 4);
  assert.equal(all.totals.requests, 3 + 2 + 4 + 1);
  assert.deepEqual(
    all.runs.map((r) => r.run_id),
    ["s2/pr-review", "s1/plan"],
  );
  const plan = all.runs[1];
  assert.deepEqual(plan.operations, ["plan"]);
  assert.deepEqual(plan.branches, ["story/PROJ-1-login"]);
  assert.equal(plan.first_ts, "2026-10-01T09:00:00Z");
  assert.equal(plan.last_ts, "2026-10-01T11:00:00Z");
  assert.equal(plan.stats.requests, 5);
  assert.equal(all.runs_total, 2);
  assert.equal("sources" in all.recent[0], false, "recent stays light");
  assert.equal(esm.summarizeUsage(log, { runsLimit: 1 }).runs.length, 1);
  assert.equal(esm.summarizeUsage(log, { runsLimit: 1 }).runs_total, 2);

  const story = esm.summarizeUsage(log, { story: "PROJ-1" });
  // Since core 0.13.0 a story is any <prefix>/<KEY> branch (story/, capture/, …).
  assert.equal(story.branch_pattern, "^[^/]+/PROJ-1(-|$)");
  assert.deepEqual(
    story.runs.map((r) => r.run_id),
    ["s1/plan"],
  );
  assert.equal(esm.summarizeUsage(log, { story: "PROJ.1" }).totals.calls, 0, "the key is escaped");

  // Dates: a date-only `until` includes that whole (UTC) day.
  const day = esm.summarizeUsage(log, { since: "2026-10-01", until: "2026-10-01" });
  assert.equal(day.totals.calls, 2);
  const after = esm.summarizeUsage(log, { since: "2026-10-02T00:00:00Z" });
  assert.equal(after.totals.calls, 2);
  assert.throws(() => esm.summarizeUsage(log, { since: "yesterday" }), /since must be a date/);
  assert.throws(
    () => esm.summarizeUsage(log, { story: "PROJ-1", branch: "x" }),
    /a story or a branch/,
  );
  assert.throws(() => esm.resolveSummaryFilters({ branch: "(" }), /not a valid regular expression/);
});

test("server: filters in the query; a bad filter is a 400 with the reason", async () => {
  const log = path.join(tmpDir(), "u.jsonl");
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  rec.record({ operation: "a", model: "model-a", run_id: "r1/a", branch: "story/PROJ-1-x" });
  rec.record({ operation: "b", model: "model-a", run_id: "r2/b", branch: "story/PROJ-2-y" });
  const { server, url } = await esm.startUsageServer({ logFile: log, port: 0 });
  try {
    const get = async (q) => {
      const res = await fetch(new URL(`usage/summary?${q}`, url));
      return { status: res.status, body: await res.json() };
    };
    const story = await get("story=PROJ-2");
    assert.equal(story.status, 200);
    assert.deepEqual(
      story.body.runs.map((r) => r.run_id),
      ["r2/b"],
    );
    assert.equal((await get("story=&since=")).body.totals.calls, 2, "empty filters are ignored");
    for (const bad of ["since=nope", "branch=(", "story=A&branch=B"]) {
      const r = await get(bad);
      assert.equal(r.status, 400, bad);
      assert.ok(r.body.error, bad);
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("cli: summary --story, --since, --until and --runs; a bad date exits 2", () => {
  const log = path.join(tmpDir(), "u.jsonl");
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  rec.record({
    operation: "a",
    model: "model-a",
    run_id: "r1/a",
    branch: "story/PROJ-1-x",
    ts: "2026-10-01T10:00:00Z",
  });
  rec.record({
    operation: "b",
    model: "model-a",
    run_id: "r2/b",
    branch: "story/PROJ-1-x",
    ts: "2026-10-05T10:00:00Z",
  });
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [BIN, "summary", "--log", log, ...args], { encoding: "utf8" }),
    );
  assert.equal(run("--story", "PROJ-1").runs.length, 2);
  assert.equal(run("--story", "PROJ-1", "--until", "2026-10-02").runs.length, 1);
  assert.equal(run("--since", "2026-10-04").runs[0].run_id, "r2/b");
  assert.equal(run("--runs", "1").runs.length, 1);
  assert.throws(
    () =>
      execFileSync(process.execPath, [BIN, "summary", "--log", log, "--since", "soon"], {
        stdio: "pipe",
      }),
    (e) => e.status === 2,
  );
});

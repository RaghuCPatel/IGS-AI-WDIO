// Claude Code session import and the cache-unit / run-id additions to the usage tracker,
// against the built package (CJS + ESM). Run after `npm run build`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cjs = require(path.join(ROOT, "dist", "usage", "index.js"));
const esm = await import(pathToFileURL(path.join(ROOT, "dist", "usage", "index.mjs")).href);
const BIN = path.join(ROOT, "bin", "igs-usage.mjs");

const RATES = {
  "model-a": {
    input_rate_per_unit: 1,
    output_rate_per_unit: 10,
    cache_read_rate_per_unit: 0.1,
    cache_write_rate_per_unit: 1.25,
    cache_write_long_rate_per_unit: 2,
  },
  "model-plain": { input_rate_per_unit: 1, output_rate_per_unit: 10 },
};

const close = (got, want) => assert.ok(Math.abs(got - want) < 1e-9, `${got} ≈ ${want}`);
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-cc-"));
const jsonl = (entries) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";

// --- transcript builders (the shapes Claude Code writes) -------------------------------------

const t = (min) => new Date(Date.UTC(2026, 9, 1, 10, min)).toISOString();
const usage = (input, output, read = 0, w5 = 0, w1h = 0) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: read,
  cache_creation_input_tokens: w5 + w1h,
  cache_creation: { ephemeral_5m_input_tokens: w5, ephemeral_1h_input_tokens: w1h },
});
const assistant = (id, min, u, content = [{ type: "text", text: "ok" }], model = "model-a") => ({
  type: "assistant",
  timestamp: t(min),
  requestId: `req_${id}`,
  message: { id, model, role: "assistant", content, usage: u },
});
const command = (min, name) => ({
  type: "user",
  timestamp: t(min),
  message: {
    role: "user",
    content: `<command-name>/${name}</command-name>\n<command-args>x</command-args>`,
  },
});
const skillCall = (id, min, skill, u) =>
  assistant(id, min, u, [{ type: "tool_use", id: `tu_${id}`, name: "Skill", input: { skill } }]);

const on = (branch, entry) => ({ ...entry, gitBranch: branch });

const SKILLS = ["plan-manual-tests", "pr-review"];
const STORY = "story/PROJ-1-login";

function session() {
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

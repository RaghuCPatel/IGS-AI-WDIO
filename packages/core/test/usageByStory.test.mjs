// Usage by story and person: `user` and `active_ms` on imported records, the `work` list and
// `by_user` in the summary, the exact `branch_name` filter (endpoint and CLI), and the dashboard's
// "Stories & branches" table and story timeline. Runs against the built package (CJS + ESM).
// Run after `npm run build`.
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
const RATES = { "model-a": { input_rate_per_unit: 1, output_rate_per_unit: 1 } };
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-story-"));
const jsonl = (entries) => entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
const MIN = 60 * 1000;

/** Writes raw records (so ts / duration / user / branch can be anything) and returns the log. */
function rawLog(records) {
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
function transcriptDir(minutes, branch) {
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
const at = (m) => new Date(Date.UTC(2026, 9, 1, 10, 0) + m * MIN).toISOString();
const msg = (id, m, model = "model-a", branch = "story/P-1") => ({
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
const cmd = (m, skill) => ({
  type: "user",
  timestamp: at(m),
  message: { role: "user", content: `<command-name>/${skill}</command-name>` },
});
const activeSum = (records) => records.reduce((n, r) => n + r.active_ms, 0);

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: active time is the same whether imported once or after every message`, () => {
    const dir = tmpDir();
    const file = path.join(dir, "s1.jsonl");
    const opts = (log) => ({ transcriptDirs: [dir], skillNames: [], logFile: log, rates: RATES });
    // One import of 0, 10, 20 → 20 minutes.
    fs.writeFileSync(file, jsonl([msg("a", 0), msg("b", 10), msg("c", 20)]));
    const once = path.join(tmpDir(), "once.jsonl");
    assert.equal(activeSum(u.importClaudeCodeUsage(opts(once)).records), 20 * MIN);
    // The same messages imported one at a time: the gap to the previous import still counts.
    const often = path.join(tmpDir(), "often.jsonl");
    let total = 0;
    for (let n = 1; n <= 3; n++) {
      fs.writeFileSync(file, jsonl([msg("a", 0), msg("b", 10), msg("c", 20)].slice(0, n)));
      total += activeSum(u.importClaudeCodeUsage(opts(often)).records);
    }
    assert.equal(total, 20 * MIN);
    assert.equal(
      u.summarizeUsage(often).work[0].active_ms,
      20 * MIN,
      "and the summary agrees with the single import",
    );
  });

  test(`${name}: two models working at once are not counted twice`, () => {
    const dir = tmpDir();
    // Main model at 0, 2, 4; a subagent's model at 1, 3. Wall time 0 → 4 is 4 minutes.
    fs.writeFileSync(
      path.join(dir, "s1.jsonl"),
      jsonl([
        msg("a", 0),
        msg("x", 1, "model-b"),
        msg("b", 2),
        msg("y", 3, "model-b"),
        msg("c", 4),
      ]),
    );
    const log = path.join(tmpDir(), "u.jsonl");
    const res = u.importClaudeCodeUsage({
      transcriptDirs: [dir],
      skillNames: [],
      logFile: log,
      rates: RATES,
    });
    assert.equal(res.records.length, 2, "one record per model");
    assert.equal(activeSum(res.records), 4 * MIN);
  });

  test(`${name}: the gap into a new skill counts for that skill; a 16-minute gap is idle`, () => {
    const dir = tmpDir();
    fs.writeFileSync(
      path.join(dir, "s1.jsonl"),
      jsonl([msg("a", 0), cmd(1, "plan"), msg("b", 3), msg("c", 19)]),
    );
    const res = u.importClaudeCodeUsage({
      transcriptDirs: [dir],
      skillNames: ["plan"],
      logFile: path.join(tmpDir(), "u.jsonl"),
      rates: RATES,
    });
    const plan = res.records.find((r) => r.operation === "plan");
    const before = res.records.find((r) => r.operation === "(no skill)");
    assert.equal(before.active_ms, 0);
    assert.equal(plan.active_ms, 3 * MIN, "0 → 3 counts for plan; 3 → 19 (16 m) is idle");
    assert.equal(u.activeMs([0, 16 * MIN]), 0);
  });

  test(`${name}: activeMs leaves out gaps over 15 minutes; one message is 0`, () => {
    assert.equal(u.ACTIVE_GAP_MS, 15 * MIN);
    assert.equal(u.activeMs([]), 0);
    assert.equal(u.activeMs([5 * MIN]), 0);
    // 0 → 10 (10 m) → 60 (idle, left out) → 75 (15 m, exactly the limit: counted), any order.
    assert.equal(u.activeMs([75 * MIN, 0, 60 * MIN, 10 * MIN]), 25 * MIN);
    assert.equal(u.activeMs([0, NaN, 2 * MIN]), 2 * MIN, "a missing time is ignored");
  });

  test(`${name}: storyKeyOf — story branches only`, () => {
    assert.equal(u.storyKeyOf("story/PROJ-9"), "PROJ-9");
    assert.equal(u.storyKeyOf("story/PROJ-9-forgot-password"), "PROJ-9");
    assert.equal(u.storyKeyOf("story/PROJ-12-x"), "PROJ-12");
    assert.equal(u.storyKeyOf("story/PROJ-90"), "PROJ-90", "not cut to PROJ-9");
    assert.equal(u.storyKeyOf("chore/skill-streamlining"), null);
    assert.equal(u.storyKeyOf("story/no-key-here"), null);
    assert.equal(u.storyKeyOf("feature/story/PROJ-9"), null);
    // A key with an underscore groups the same way the story filter matches it.
    assert.equal(u.storyKeyOf("story/MY_PROJ-12-x"), "MY_PROJ-12");
    const log = rawLog([
      { operation: "o", branch: "story/MY_PROJ-12-x", ts: "2026-10-01T00:00:00Z" },
    ]);
    assert.equal(u.summarizeUsage(log, { story: "MY_PROJ-12" }).totals.calls, 1);
    assert.equal(u.summarizeUsage(log).work[0].key, "MY_PROJ-12");
  });

  test(`${name}: storyKeyOf — any <prefix>/<KEY> branch is a story (upper-case key)`, () => {
    // App repos name story branches after the app (e.g. capture/<KEY>-…), not only story/.
    assert.equal(u.storyKeyOf("capture/PROJ-607-automation"), "PROJ-607");
    assert.equal(u.storyKeyOf("capture/PROJ-607"), "PROJ-607");
    assert.equal(u.storyKeyOf("feature/APPX-3-x"), "APPX-3");
    assert.equal(u.storyKeyOf("feature/MY_PROJ-12-x"), "MY_PROJ-12");
    assert.equal(u.storyKeyOf("capture/PROJ-6070-x"), "PROJ-6070", "not cut to PROJ-607");
    // Not stories: no prefix, no key, a lower-case key outside story/, a deeper path.
    for (const b of [
      "main",
      "master",
      "PROJ-607",
      "common/usage-story-branches",
      "common/b37-x",
      "fix/issue-42",
      "capture/proj-607-x",
      "capture/PROJ-607x",
      "feature/story/PROJ-9",
      "a/b/PROJ-1",
    ]) {
      assert.equal(u.storyKeyOf(b), null, b);
    }
    // story/ keeps its any-case key, as before.
    assert.equal(u.storyKeyOf("story/proj-1-x"), "proj-1");
  });

  test(`${name}: the story filter matches exactly the branches storyKeyOf gives the story for`, () => {
    const branches = [
      "story/PROJ-607-a",
      "capture/PROJ-607-automation",
      "capture/PROJ-6070-x",
      "common/PROJ-607",
      "main",
      "a/b/PROJ-607",
      "story/proj-607",
    ];
    const log = rawLog(
      branches.map((branch) => ({ operation: "o", branch, ts: "2026-10-01T00:00:00Z" })),
    );
    const s = u.summarizeUsage(log, { story: "PROJ-607", limit: 1000 });
    assert.deepEqual(s.recent.map((r) => r.branch).sort(), [
      "capture/PROJ-607-automation",
      "common/PROJ-607",
      "story/PROJ-607-a",
    ]);
    assert.equal(s.branch_pattern, u.storyBranchPattern("PROJ-607"));
    for (const b of branches) {
      assert.equal(
        new RegExp(u.storyBranchPattern("PROJ-607")).test(b),
        u.storyKeyOf(b) === "PROJ-607",
        b,
      );
    }
    // A lower-case key keeps the story/-only pattern (as storyKeyOf does).
    assert.equal(u.summarizeUsage(log, { story: "proj-607" }).totals.calls, 1);
    assert.deepEqual(
      u
        .summarizeUsage(log)
        .work.filter((w) => w.kind === "story")
        .map((w) => w.key)
        .sort(),
      ["PROJ-607", "PROJ-6070", "proj-607"],
    );
  });

  test(`${name}: summary filters — excludeBranch and sessions`, () => {
    const log = rawLog([
      { operation: "o", run_id: "s1/o", branch: "main", ts: "2026-10-01T00:00:00Z" },
      { operation: "o", run_id: "s1/p", branch: "story/P-1", ts: "2026-10-01T00:00:00Z" },
      { operation: "o", run_id: "s2/o", branch: "main", ts: "2026-10-01T00:00:00Z" },
      { operation: "o", ts: "2026-10-01T00:00:00Z" },
    ]);
    assert.equal(u.summarizeUsage(log, { sessions: ["s1"] }).totals.calls, 2);
    assert.equal(u.summarizeUsage(log, { sessions: [] }).totals.calls, 0);
    assert.equal(u.summarizeUsage(log, { excludeBranch: "^story/" }).totals.calls, 3);
    assert.equal(
      u.summarizeUsage(log, { sessions: ["s1", "s2"], excludeBranch: "^story/" }).totals.calls,
      2,
    );
    assert.throws(() => u.summarizeUsage(log, { excludeBranch: "(" }), /excludeBranch/);
  });

  test(`${name}: older imported records are counted as span-only; a negative active_ms reads as 0`, () => {
    const log = rawLog([
      // Imported before active_ms existed: its 50 minutes include idle time.
      {
        operation: "o",
        run_id: "r/o",
        branch: "story/P-1",
        ts: "2026-10-01T10:00:00Z",
        duration_ms: 50 * MIN,
      },
      // A recorder call (not imported): its duration is one call's, so it is fine.
      {
        operation: "heal",
        phase: "self-healing",
        branch: "story/P-1",
        ts: "2026-10-01T10:05:00Z",
        duration_ms: 3000,
      },
      // A corrupt negative value never subtracts.
      {
        operation: "o",
        run_id: "r2/o",
        branch: "story/P-1",
        ts: "2026-10-01T11:00:00Z",
        active_ms: -5,
      },
    ]);
    const s = u.summarizeUsage(log);
    assert.equal(s.work[0].span_only_records, 1);
    assert.equal(s.work[0].active_ms, 50 * MIN + 3000);
    assert.equal(s.runs.find((r) => r.run_id === "r/o").span_only_records, 1);
    assert.equal(s.runs.find((r) => r.run_id === "r2/o").active_ms, 0);
  });

  test(`${name}: import names the person and records active time`, () => {
    const log = path.join(tmpDir(), "u.jsonl");
    // 0, 5, 50 (idle gap of 45 m), 52 → active 5 + 2 = 7 minutes; span 52 minutes.
    const dir = transcriptDir([0, 5, 50, 52], "story/PROJ-9-redo");
    const res = u.importClaudeCodeUsage({
      transcriptDirs: [dir],
      skillNames: [],
      logFile: log,
      rates: RATES,
      user: "  tester@example.com ",
    });
    assert.equal(res.user, "tester@example.com");
    const [rec] = res.records;
    assert.equal(rec.user, "tester@example.com");
    assert.equal(rec.active_ms, 7 * MIN);
    assert.equal(rec.duration_ms, 52 * MIN);
    assert.equal(rec.branch, "story/PROJ-9-redo");
    // Re-import: nothing new, so nothing written twice.
    const again = u.importClaudeCodeUsage({
      transcriptDirs: [dir],
      skillNames: [],
      logFile: log,
      rates: RATES,
      user: "someone-else@example.com",
    });
    assert.equal(again.records.length, 0);
  });

  test(`${name}: the default person is the repo's git email`, () => {
    const repo = tmpDir();
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "dev@example.com"], { cwd: repo });
    assert.equal(u.defaultUsageUser(repo), "dev@example.com");
    // Outside a repo with no global email this falls back to the OS user; either way a name.
    const other = u.defaultUsageUser(tmpDir());
    assert.ok(other === undefined || other.length > 0);
  });

  test(`${name}: work — one row per story (all its branches), per other branch, and for no branch`, () => {
    const log = rawLog([
      // PROJ-9 on two branches, two people; one record without active_ms (duration stands in).
      {
        operation: "plan-manual-tests",
        run_id: "s1/plan-manual-tests",
        branch: "story/PROJ-9-a",
        user: "a@x.com",
        ts: "2026-10-01T10:30:00Z",
        duration_ms: 30 * MIN,
        active_ms: 20 * MIN,
        cost: 2,
      },
      {
        operation: "(no skill)",
        run_id: "s1/(no skill)",
        branch: "story/PROJ-9-a",
        user: "a@x.com",
        ts: "2026-10-01T11:00:00Z",
        duration_ms: 10 * MIN,
        active_ms: 5 * MIN,
        cost: 1,
      },
      {
        operation: "detail-story",
        run_id: "s2/detail-story",
        branch: "story/PROJ-9-b",
        user: "b@x.com",
        ts: "2026-10-02T09:00:00Z",
        duration_ms: 4 * MIN,
        cost: 4,
      },
      { operation: "x", run_id: "s3/x", branch: "chore/tidy", ts: "2026-10-03T08:00:00Z" },
      { operation: "y", run_id: "s4/y", ts: "2026-09-30T08:00:00Z", user: "a@x.com" },
      // A branch literally named like a story key is still a branch, not the story.
      { operation: "z", run_id: "s5/z", branch: "PROJ-9", ts: "2026-09-29T08:00:00Z" },
    ]);
    const s = u.summarizeUsage(log);
    assert.deepEqual(
      s.work.map((w) => [w.kind, w.key]),
      [
        ["branch", "chore/tidy"],
        ["story", "PROJ-9"],
        ["none", "(no branch)"],
        ["branch", "PROJ-9"],
      ],
      "most recent activity first",
    );
    const story = s.work[1];
    assert.deepEqual(story.branches, ["story/PROJ-9-a", "story/PROJ-9-b"]);
    assert.deepEqual(story.users, ["a@x.com", "b@x.com"]);
    assert.deepEqual(story.operations, ["plan-manual-tests", "(no skill)", "detail-story"]);
    assert.equal(story.runs, 3);
    assert.equal(story.active_ms, (20 + 5 + 4) * MIN, "active_ms, else duration_ms");
    assert.equal(
      story.started_at,
      "2026-10-01T10:00:00.000Z",
      "first record's time minus duration",
    );
    assert.equal(story.last_ts, "2026-10-02T09:00:00Z");
    assert.equal(story.stats.cost, 7);
    assert.deepEqual(s.work[2].users, ["a@x.com"]);
    assert.deepEqual(s.work[0].users, [], "no user recorded");

    assert.equal(s.by_user["a@x.com"].calls, 3);
    assert.equal(s.by_user["b@x.com"].cost, 4);
    assert.equal(s.by_user[u.NO_USER].calls, 2);

    const run = s.runs.find((r) => r.run_id === "s1/plan-manual-tests");
    assert.deepEqual(run.users, ["a@x.com"]);
    assert.equal(run.active_ms, 20 * MIN);
    assert.equal(run.started_at, "2026-10-01T10:00:00.000Z");
  });

  test(`${name}: branchName is exact and escaped, and can't be combined`, () => {
    const log = rawLog([
      { operation: "a", branch: "chore/a.b", ts: "2026-10-01T00:00:00Z" },
      { operation: "b", branch: "chore/aXb", ts: "2026-10-01T00:00:00Z" },
      { operation: "c", branch: "chore/a.b-more", ts: "2026-10-01T00:00:00Z" },
    ]);
    const s = u.summarizeUsage(log, { branchName: " chore/a.b " });
    assert.equal(s.totals.calls, 1);
    assert.equal(s.branch_name, "chore/a.b");
    assert.deepEqual(Object.keys(s.by_operation), ["a"]);
    assert.throws(() => u.summarizeUsage(log, { branchName: "x", story: "PROJ-1" }), /on its own/);
    assert.throws(() => u.summarizeUsage(log, { branchName: "x", branch: "y" }), /on its own/);
  });

  test(`${name}: older records without user or active_ms still summarize`, () => {
    const log = rawLog([
      {
        operation: "o",
        run_id: "r/o",
        branch: "story/P-1",
        ts: "2026-10-01T10:00:00Z",
        duration_ms: 60000,
      },
    ]);
    const s = u.summarizeUsage(log);
    assert.equal(s.work[0].active_ms, 60000);
    assert.deepEqual(s.runs[0].users, []);
    assert.equal(s.by_user[u.NO_USER].calls, 1);
  });
}

test("server: branch_name filters exactly; an over-long one is a 400", async () => {
  const log = rawLog([
    { operation: "a", branch: "chore/a.b", ts: "2026-10-01T00:00:00Z" },
    { operation: "b", branch: "chore/aXb", ts: "2026-10-01T00:00:00Z" },
  ]);
  const { server, url } = await esm.startUsageServer({ logFile: log, port: 0 });
  try {
    const ok = await fetch(new URL("usage/summary?branch_name=chore%2Fa.b", url));
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.totals.calls, 1);
    assert.equal(body.branch_name, "chore/a.b");
    const long = await fetch(new URL(`usage/summary?branch_name=${"x".repeat(201)}`, url));
    assert.equal(long.status, 400);
    const both = await fetch(new URL("usage/summary?branch_name=x&story=P-1", url));
    assert.equal(both.status, 400);
  } finally {
    server.close();
  }
});

test("cli: summary --branch-name and import-claude-code --user", () => {
  const log = rawLog([
    { operation: "a", branch: "chore/x", ts: "2026-10-01T00:00:00Z" },
    { operation: "b", branch: "chore/y", ts: "2026-10-01T00:00:00Z" },
  ]);
  const out = JSON.parse(
    execFileSync(process.execPath, [BIN, "summary", "--log", log, "--branch-name", "chore/x"], {
      encoding: "utf8",
    }),
  );
  assert.equal(out.totals.calls, 1);

  const dir = transcriptDir([0, 1], "story/P-2");
  const imp = path.join(tmpDir(), "i.jsonl");
  const res = JSON.parse(
    execFileSync(
      process.execPath,
      [BIN, "import-claude-code", "--transcripts", dir, "--log", imp, "--user", "cli@example.com"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ),
  );
  assert.equal(res.user, "cli@example.com");
  const rec = JSON.parse(fs.readFileSync(imp, "utf8").trim().split("\n")[0]);
  assert.equal(rec.user, "cli@example.com");
  assert.equal(rec.active_ms, MIN);
});

// --- the page --------------------------------------------------------------------------------

async function runPage(fetchImpl, inputs = {}) {
  class Node {
    constructor() {
      this.children = [];
      this.textContent = "";
      this.hidden = false;
      this.value = "";
      this.listeners = {};
    }
    append(...n) {
      this.children.push(...n);
    }
    replaceChildren(...n) {
      this.children = n;
    }
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    }
    get text() {
      return [this.textContent, ...this.children.map((c) => c.text)].join(" ");
    }
  }
  const nodes = new Map();
  const document = {
    createElement: () => new Node(),
    getElementById: (id) => nodes.get(id) ?? nodes.set(id, new Node()).get(id),
  };
  for (const [id, v] of Object.entries(inputs)) document.getElementById(id).value = v;
  const fetched = [];
  const fetch = async (u) => {
    fetched.push(u);
    return fetchImpl(u);
  };
  const script = esm.USAGE_DASHBOARD_HTML.match(/<script>([\s\S]*)<\/script>/)[1];
  new Function("document", "fetch", script)(document, fetch);
  await new Promise((r) => setTimeout(r, 0));
  return { doc: document, fetched };
}

/** Every node under `node` (depth first). */
const walk = (node) => [node, ...node.children.flatMap(walk)];

function storyLog() {
  return rawLog([
    {
      operation: "detail-story",
      run_id: "s2/detail-story",
      branch: "story/PROJ-9-a",
      user: "b@x.com",
      ts: "2026-10-02T09:00:00Z",
      duration_ms: 30 * MIN,
      active_ms: 30 * MIN,
    },
    {
      operation: "plan-manual-tests",
      run_id: "s1/plan-manual-tests",
      branch: "story/PROJ-9-a",
      user: "a@x.com",
      ts: "2026-10-01T10:30:00Z",
      duration_ms: 90 * MIN,
      active_ms: 65 * MIN,
    },
    { operation: "x", run_id: "s3/x", branch: "chore/tidy", ts: "2026-10-03T08:00:00Z" },
    { operation: "y", run_id: "s4/y", ts: "2026-09-30T08:00:00Z" },
  ]);
}

test("page: Stories & branches lists each one; a click opens a story or a branch", async () => {
  const log = storyLog();
  const { doc, fetched } = await runPage(async (url) => {
    const q = new URLSearchParams(url.split("?")[1]);
    const body = esm.summarizeUsage(log, {
      story: q.get("story") ?? undefined,
      branchName: q.get("branch_name") ?? undefined,
    });
    return { ok: true, status: 200, json: async () => body };
  });
  const work = doc.getElementById("work");
  assert.equal(work.hidden, false);
  assert.match(work.text, /Stories & branches/);
  assert.match(work.text, /PROJ-9 b@x\.com, a@x\.com 2 /, "people in log order");
  assert.match(work.text, /1 h 35 m/, "65 + 30 minutes of active time");
  assert.match(work.text, /\(no branch\)/);
  assert.match(doc.getElementById("by-user").text, /By person/);
  assert.match(doc.getElementById("tiles").text, /Active time 1 h 35 m 2 named people/);

  const buttons = walk(work).filter((n) => n.listeners.click);
  assert.equal(buttons.length, 2, "the story and the branch; (no branch) isn't clickable");
  const storyButton = buttons.find((b) => b.textContent === "PROJ-9");
  storyButton.listeners.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(new URLSearchParams(fetched.at(-1).split("?")[1]).get("story"), "PROJ-9");
  assert.equal(doc.getElementById("f-story").value, "PROJ-9");
  assert.equal(work.hidden, true, "no list inside one story");
  const runs = doc.getElementById("runs");
  assert.match(runs.text, /Timeline/);
  assert.match(runs.text, /Start End Skill Model Person Active time/);
  // Oldest first: plan-manual-tests (started 09:00Z) before detail-story (08:30Z next day).
  assert.ok(runs.text.indexOf("plan-manual-tests") < runs.text.indexOf("detail-story"));
  assert.match(runs.text, /a@x\.com 1 h 05 m/);
  assert.match(runs.text, /"\(no skill\)" is work outside a skill/);

  const branchButton = buttons.find((b) => b.textContent === "chore/tidy");
  branchButton.listeners.click();
  await new Promise((r) => setTimeout(r, 0));
  const q = new URLSearchParams(fetched.at(-1).split("?")[1]);
  assert.equal(q.get("branch_name"), "chore/tidy");
  assert.equal(q.get("story"), null, "opening a branch clears the story");
  assert.match(doc.getElementById("meta").textContent, /branch chore\/tidy/);
});

test("page: a story and a branch together is an error, with no request", async () => {
  const { doc, fetched } = await runPage(async () => ({ ok: true, json: async () => ({}) }), {
    "f-story": "PROJ-9",
    "f-branch": "chore/x",
  });
  assert.equal(fetched.length, 0);
  assert.match(doc.getElementById("error").textContent, /a story or a branch, not both/);
  assert.equal(doc.getElementById("work").hidden, true);
});

test("page: a total with older span-only records reads '≤' and says why", async () => {
  const log = rawLog([
    {
      operation: "o",
      run_id: "r/o",
      branch: "story/P-1",
      ts: "2026-10-01T10:00:00Z",
      duration_ms: 50 * MIN,
    },
    {
      operation: "o",
      run_id: "r2/o",
      branch: "story/P-2",
      ts: "2026-10-01T10:00:00Z",
      active_ms: 5 * MIN,
    },
  ]);
  const { doc } = await runPage(async () => ({
    ok: true,
    json: async () => esm.summarizeUsage(log),
  }));
  const tiles = doc.getElementById("tiles").text;
  assert.match(tiles, /Active time ≤ 55 m/);
  assert.match(tiles, /includes 1 older record timed by their whole span, idle time included/);
  const work = doc.getElementById("work").text;
  assert.match(work, /P-1 \(unknown\) 1 .* ≤ 50 m/);
  assert.match(work, /P-2 \(unknown\) 1 .* 5 m/);
  assert.doesNotMatch(work, /P-2 \(unknown\) 1 .* ≤ 5 m/);
  assert.match(work, /"≤" marks a time that includes older records/);
  assert.match(work, /two sessions open at once both count/);
});

test("page: a cut-off timeline says the earliest runs are the ones not shown", async () => {
  const log = rawLog([
    { operation: "a", run_id: "1/a", branch: "story/P-1", ts: "2026-10-01T10:00:00Z" },
    { operation: "b", run_id: "2/b", branch: "story/P-1", ts: "2026-10-02T10:00:00Z" },
    { operation: "c", run_id: "3/c", branch: "story/P-1", ts: "2026-10-03T10:00:00Z" },
  ]);
  const summary = esm.summarizeUsage(log, { story: "P-1", runsLimit: 2 });
  const { doc } = await runPage(async () => ({ ok: true, json: async () => summary }), {
    "f-story": "P-1",
  });
  assert.match(
    doc.getElementById("runs").text,
    /Most recent 2 of 3 runs; the earliest 1 are not shown/,
  );
});

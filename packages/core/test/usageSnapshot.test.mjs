// Usage snapshots: one person's usage on one story written into the story's folder
// (`snapshot`), summed across people (`story-total`), taken automatically from the branch and
// staged (`--from-branch --stage`), and the pre-commit step (`install-hook`). Runs against the
// built package (CJS + ESM) and the CLI. Run after `npm run build`.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-snap-"));

/** A log with raw records: two people on story P-1, one on P-10, one on a plain branch. */
function makeLog() {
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

const baseRecord = {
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
function sliceLog() {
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

const cli = (args, cwd, env = {}) =>
  spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: a snapshot holds one person's records on one story only`, () => {
    const log = makeLog();
    const snap = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    assert.equal(snap.schema, 1);
    assert.equal(snap.story, "P-1");
    assert.equal(snap.user, "ann@x.com");
    assert.equal(snap.totals.calls, 2); // not Bob's, not P-10's, not main's
    assert.equal(snap.totals.cost, 2);
    assert.equal(snap.active_ms, 120000);
    assert.deepEqual(snap.branches, ["story/P-1-a", "story/P-1-b"]);
    assert.deepEqual(Object.keys(snap.by_operation).sort(), ["(no skill)", "plan-manual-tests"]);
    assert.equal(u.buildUsageSnapshot({ story: "P-1", user: "nobody@x.com", logFile: log }), null);
    assert.equal(u.buildUsageSnapshot({ story: "P-2", user: "ann@x.com", logFile: log }), null);
  });

  test(`${name}: writing is created, then unchanged, then updated; the file is named after the person`, () => {
    const log = makeLog();
    const dir = tmpDir();
    const snap = u.buildUsageSnapshot({ story: "P-1", user: "Bob@X.com", logFile: log });
    const first = u.writeUsageSnapshot(dir, snap);
    assert.equal(first.status, "created");
    assert.equal(path.relative(dir, first.file), path.join("usage", "bob@x.com.json"));
    const again = u.writeUsageSnapshot(dir, { ...snap, generated_at: "2030-01-01T00:00:00.000Z" });
    assert.equal(again.status, "unchanged"); // only the timestamp differs
    assert.equal(JSON.parse(fs.readFileSync(first.file, "utf8")).generated_at, snap.generated_at);
    const changed = { ...snap, totals: { ...snap.totals, cost: 9 } };
    assert.equal(u.writeUsageSnapshot(dir, changed).status, "updated");
    assert.equal(JSON.parse(fs.readFileSync(first.file, "utf8")).totals.cost, 9);
    assert.deepEqual(fs.readdirSync(path.join(dir, "usage")), ["bob@x.com.json"]); // no temp files
  });

  test(`${name}: a person's name can't escape the usage folder`, () => {
    assert.equal(path.basename(u.snapshotFileName("../../evil")), u.snapshotFileName("../../evil"));
    assert.ok(!u.snapshotFileName("a/b\\c").includes("/"));
    assert.ok(!u.snapshotFileName("a/b\\c").includes("\\"));
    assert.ok(!u.snapshotFileName(".hidden").startsWith("."));
    assert.throws(() => u.snapshotFileName("  "), /person/);
  });

  test(`${name}: the story total sums every person and skips what isn't a snapshot of the story`, () => {
    const log = makeLog();
    const dir = tmpDir();
    for (const user of ["ann@x.com", "Bob@X.com"]) {
      u.writeUsageSnapshot(dir, u.buildUsageSnapshot({ story: "P-1", user, logFile: log }));
    }
    const usage = path.join(dir, "usage");
    fs.writeFileSync(path.join(usage, "corrupt.json"), "{ nope");
    fs.writeFileSync(
      path.join(usage, "other.json"),
      JSON.stringify({ schema: 1, story: "P-9", user: "z@x.com", totals: {} }),
    );
    fs.writeFileSync(path.join(usage, "notes.txt"), "ignored");
    const total = u.totalStoryUsage(dir, "P-1");
    assert.equal(total.people, 2);
    assert.equal(total.totals.cost, 4); // 1.5 + 0.5 + 2
    assert.equal(total.totals.calls, 3);
    assert.equal(total.active_ms, 180000);
    assert.equal(total.first_ts, "2026-10-01T10:00:00.000Z");
    assert.equal(total.last_ts, "2026-10-03T10:00:00.000Z");
    assert.equal(total.by_user["ann@x.com"].cost, 2);
    assert.equal(total.by_user["Bob@X.com"].cost, 2);
    assert.equal(total.by_operation["plan-manual-tests"].cost, 3.5);
    assert.deepEqual(total.skipped.map((s) => s.file).sort(), ["corrupt.json", "other.json"]);
    assert.equal(u.totalStoryUsage(tmpDir(), "P-1").people, 0); // no usage folder yet
  });

  test(`${name}: a story branch with another prefix (capture/<KEY>-…) is the story's`, () => {
    const log = makeLog(); // + one record on capture/P-1-x
    fs.appendFileSync(
      log,
      JSON.stringify({
        ...baseRecord,
        operation: "o",
        branch: "capture/P-1-x",
        user: "ann@x.com",
        ts: "2026-10-06T10:00:00.000Z",
      }) + "\n",
    );
    const snap = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    assert.equal(snap.totals.calls, 3);
    assert.deepEqual(snap.branches, ["capture/P-1-x", "story/P-1-a", "story/P-1-b"]);
    assert.equal(snap.last_ts, "2026-10-06T10:00:00.000Z");
    assert.equal(snap.part, undefined);
  });

  test(`${name}: a part takes chosen sessions / branches / dates, never the story's own branches`, () => {
    const log = sliceLog();
    // The branch snapshot: only the story's branches (s1 on capture/P-1-x).
    const branchSnap = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    assert.equal(branchSnap.totals.calls, 1);
    // Session s2 (run from another folder, on main) inside the window: one record.
    const slice = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      sessions: ["s1", "s2"],
      since: "2026-11-17",
      until: "2026-11-18",
      part: "coordination",
    });
    assert.equal(slice.part, "coordination");
    assert.equal(slice.totals.calls, 1, "s1's story-branch record is the branch snapshot's");
    assert.equal(slice.totals.cost, 2);
    assert.deepEqual(slice.branches, ["main"]);
    assert.equal(slice.first_ts, "2026-11-17T10:00:00.000Z");
    // Without a window every branch of the chosen sessions counts (still not the story's).
    const all = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      sessions: ["s2"],
      part: "x",
    });
    assert.equal(all.totals.calls, 2);
    // A branch choice instead of sessions.
    const byBranch = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      branchName: "main",
      part: "x",
    });
    assert.equal(byBranch.totals.calls, 3); // s2 ×2 + s3
    // A date-only part: every branch in the window except the story's own.
    const byDate = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      since: "2026-11-17",
      until: "2026-11-17",
      part: "d",
    });
    assert.ok(byDate, "a date-only part finds the main records");
    assert.equal(byDate.totals.calls, 2); // s2 + s3 on main that day, not s1 on capture/P-1-x
    assert.equal(byDate.totals.cost, 10);
    assert.deepEqual(byDate.branches, ["main"]);
    // Nothing chosen: null.
    assert.equal(
      u.buildUsageSnapshot({
        story: "P-1",
        user: "ann@x.com",
        logFile: log,
        sessions: [],
        part: "x",
      }),
      null,
    );
    assert.throws(
      () =>
        u.buildUsageSnapshot({
          story: "P-1",
          user: "ann@x.com",
          logFile: log,
          branch: "a",
          branchName: "b",
        }),
      /branch name on its own/,
    );
  });

  test(`${name}: a part is its own file; the story total adds it to the person`, () => {
    const log = sliceLog();
    const dir = tmpDir();
    const main = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    const slice = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      sessions: ["s2"],
      since: "2026-11-17",
      until: "2026-11-18",
      part: "Coordination",
    });
    assert.equal(u.writeUsageSnapshot(dir, main).status, "created");
    const w = u.writeUsageSnapshot(dir, slice);
    assert.equal(path.basename(w.file), "ann@x.com~coordination.json");
    assert.equal(u.usageSnapshotPath(dir, slice), w.file);
    // Rewriting the branch snapshot leaves the part alone.
    assert.equal(
      u.writeUsageSnapshot(dir, { ...main, totals: { ...main.totals, cost: 7 } }).status,
      "updated",
    );
    assert.equal(JSON.parse(fs.readFileSync(w.file, "utf8")).totals.cost, 2);
    // A second copy of the same part is skipped, not counted twice.
    fs.copyFileSync(w.file, path.join(dir, "usage", "zz-copy.json"));
    const total = u.totalStoryUsage(dir, "P-1");
    assert.equal(total.people, 1);
    assert.equal(total.totals.cost, 9); // 7 + 2
    assert.equal(total.by_user["ann@x.com"].cost, 9);
    assert.equal(total.active_ms_by_user["ann@x.com"], main.active_ms + slice.active_ms);
    assert.deepEqual(
      total.skipped.map((s) => s.file),
      ["zz-copy.json"],
    );
    assert.equal(u.snapshotFileName("Ann@X.com", "../x"), "ann@x.com~__x.json"); // can't escape
    assert.throws(() => u.snapshotFileName("ann@x.com", " "), /part/);
    // A cleaned person name never holds "~", so a part file can't be another person's file.
    assert.notEqual(u.snapshotFileName("ann", "x"), u.snapshotFileName("ann_x"));
    assert.notEqual(u.snapshotFileName("ann", "x"), u.snapshotFileName("ann~x"));
    assert.equal(u.snapshotFileName("ann~x"), "ann_x.json");
  });

  test(`${name}: the story folder is found under apps/*/test-artifacts; two apps is an error`, () => {
    const root = tmpDir();
    assert.equal(u.findStoryDir(root, "P-1"), null);
    fs.mkdirSync(path.join(root, "apps", "A", "test-artifacts", "P-1"), { recursive: true });
    assert.equal(
      u.findStoryDir(root, "P-1"),
      path.join(root, "apps", "A", "test-artifacts", "P-1"),
    );
    fs.mkdirSync(path.join(root, "apps", "B", "test-artifacts", "P-1"), { recursive: true });
    assert.throws(() => u.findStoryDir(root, "P-1"), /more than one app/);
  });
}

test("cli: snapshot --story writes the file, story-total reads it", () => {
  const log = makeLog();
  const dir = tmpDir();
  const snap = cli(
    ["snapshot", "--story", "P-1", "--user", "ann@x.com", "--dir", dir, "--log", log],
    dir,
  );
  assert.equal(snap.status, 0, snap.stderr);
  const out = JSON.parse(snap.stdout);
  assert.equal(out.status, "created");
  assert.equal(out.cost, 2);
  const total = cli(["story-total", "--story", "P-1", "--dir", dir], dir);
  assert.equal(total.status, 0, total.stderr);
  assert.equal(JSON.parse(total.stdout).totals.cost, 2);
  assert.equal(cli(["snapshot", "--dir", dir], dir).status, 2); // neither --story nor --from-branch
  assert.equal(cli(["snapshot", "--story", "P-1", "--from-branch"], dir).status, 2); // both
});

test("cli: --quiet stays silent when nothing changed or there is nothing to do", () => {
  const log = makeLog();
  const dir = tmpDir();
  const args = [
    "snapshot",
    "--story",
    "P-1",
    "--user",
    "ann@x.com",
    "--dir",
    dir,
    "--log",
    log,
    "--quiet",
  ];
  assert.notEqual(cli(args, dir).stdout, ""); // first write reports
  const second = cli(args, dir);
  assert.equal(second.status, 0);
  assert.equal(second.stdout, ""); // unchanged
  const none = cli(
    ["snapshot", "--story", "P-2", "--user", "ann@x.com", "--dir", dir, "--log", log, "--quiet"],
    dir,
  );
  assert.equal(none.status, 0);
  assert.equal(none.stdout, "");
  const noFolder = cli(
    ["snapshot", "--story", "P-1", "--user", "ann@x.com", "--log", log, "--quiet"],
    dir,
  );
  assert.equal(noFolder.status, 0); // no apps/ folder: skipped quietly
  assert.equal(
    cli(["snapshot", "--story", "P-1", "--user", "ann@x.com", "--log", log], dir).status,
    1,
  );
});

test("cli: --from-branch --stage reads the story from the branch and stages the file", () => {
  const log = makeLog();
  const repo = tmpDir();
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "ann@x.com");
  git("config", "user.name", "Ann");
  fs.mkdirSync(path.join(repo, "apps", "A", "test-artifacts", "P-1"), { recursive: true });
  fs.writeFileSync(path.join(repo, "README.md"), "x");
  git("add", "README.md");
  git("commit", "-q", "-m", "init");

  // Not a story branch: nothing happens.
  const onMain = cli(["snapshot", "--from-branch", "--stage", "--log", log], repo);
  assert.equal(onMain.status, 0, onMain.stderr);
  assert.ok(!fs.existsSync(path.join(repo, "apps", "A", "test-artifacts", "P-1", "usage")));

  git("switch", "-q", "-c", "story/P-1-slug");
  const run = cli(["snapshot", "--from-branch", "--stage", "--log", log], repo);
  assert.equal(run.status, 0, run.stderr);
  const file = "apps/A/test-artifacts/P-1/usage/ann@x.com.json";
  assert.ok(fs.existsSync(path.join(repo, file)));
  assert.match(git("diff", "--cached", "--name-only"), /ann@x\.com\.json/);

  // A second run changes nothing and stages nothing new.
  git("commit", "-q", "-m", "usage");
  const again = cli(["snapshot", "--from-branch", "--stage", "--log", log, "--quiet"], repo);
  assert.equal(again.stdout, "");
  assert.equal(git("status", "--porcelain").trim(), "");
});

test("cli: --from-branch reads the story from a capture/<KEY>-… branch too", () => {
  const log = makeLog();
  fs.appendFileSync(
    log,
    JSON.stringify({
      ...baseRecord,
      operation: "o",
      branch: "capture/P-1-x",
      ts: "2026-10-06T10:00:00.000Z",
    }) + "\n",
  );
  const repo = tmpDir();
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "ann@x.com");
  git("config", "user.name", "Ann");
  fs.mkdirSync(path.join(repo, "apps", "A", "test-artifacts", "P-1"), { recursive: true });
  fs.writeFileSync(path.join(repo, "README.md"), "x");
  git("add", "README.md");
  git("commit", "-q", "-m", "init");
  git("switch", "-q", "-c", "common/not-a-story");
  const other = cli(["snapshot", "--from-branch", "--log", log], repo);
  assert.equal(other.status, 0, other.stderr);
  assert.match(other.stdout, /not on a story branch/);
  git("switch", "-q", "-c", "capture/P-1-x");
  const run = cli(["snapshot", "--from-branch", "--log", log], repo);
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.story, "P-1");
  assert.equal(out.cost, 3); // 1.5 + 0.5 on story/P-1-*, 1 on capture/P-1-x
  assert.ok(
    fs.existsSync(path.join(repo, "apps", "A", "test-artifacts", "P-1", "usage", "ann@x.com.json")),
  );
});

test("cli: snapshot slice flags — --part needs a choice, a choice needs --part, dates are checked", () => {
  const log = sliceLog();
  const dir = tmpDir();
  const base = ["snapshot", "--story", "P-1", "--user", "ann@x.com", "--dir", dir, "--log", log];
  const status = (...extra) => cli([...base, ...extra], dir).status;
  assert.equal(status("--part", "x"), 2); // nothing chosen
  assert.equal(status("--part", " "), 2);
  assert.equal(status("--since", "2026-11-17"), 2); // a choice without --part
  assert.equal(status("--branch-name", "main"), 2);
  assert.equal(status("--part", "x", "--transcripts", dir), 2); // transcripts without a window
  assert.equal(status("--part", "x", "--since", "17/11/2026"), 2);
  assert.equal(status("--part", "x", "--branch", "a", "--branch-name", "b"), 2);
  assert.ok(!fs.existsSync(path.join(dir, "usage")));
  const ok = cli(
    [
      ...base,
      "--part",
      "Main work",
      "--branch-name",
      "main",
      "--since",
      "2026-11-17",
      "--until",
      "2026-11-17",
    ],
    dir,
  );
  assert.equal(ok.status, 0, ok.stderr);
  const out = JSON.parse(ok.stdout);
  assert.equal(out.part, "Main work");
  assert.equal(out.cost, 10); // s2 (2) + s3 (8) on main that day
  assert.ok(out.file.endsWith(`${path.sep}ann@x.com~main_work.json`));
});

test("cli: a date-only part counts other branches in the window, not the story's", () => {
  const log = sliceLog();
  const dir = tmpDir();
  const run = cli(
    [
      "snapshot",
      "--story",
      "P-1",
      "--user",
      "ann@x.com",
      "--dir",
      dir,
      "--log",
      log,
      "--part",
      "p",
      "--since",
      "2026-11-17",
      "--until",
      "2026-11-17",
    ],
    dir,
  );
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.cost, 10); // main: s2 (2) + s3 (8); capture/P-1-x (1) is the branch snapshot's
  assert.ok(out.file.endsWith(`${path.sep}ann@x.com~p.json`));
});

test("cli: --dry-run --transcripts imports a session from another folder and writes nothing", () => {
  const log = sliceLog();
  const before = fs.readFileSync(log, "utf8");
  const dir = tmpDir();
  const project = tmpDir();
  // A Claude Code transcript folder, as a session run from another folder leaves it.
  const transcripts = tmpDir();
  const msg = (id, ts, branch) => ({
    type: "assistant",
    timestamp: ts,
    gitBranch: branch,
    requestId: `req_${id}`,
    message: {
      id,
      model: "model-a",
      role: "assistant",
      content: [{ type: "text", text: "ok" }],
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  fs.writeFileSync(
    path.join(transcripts, "sess-x.jsonl"),
    [
      msg("m1", "2026-11-17T12:00:00.000Z", "main"),
      msg("m2", "2026-11-17T12:05:00.000Z", "main"),
      msg("m3", "2026-11-19T12:00:00.000Z", "main"), // outside the window
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\n",
  );
  const args = [
    "snapshot",
    "--story",
    "P-1",
    "--user",
    "ann@x.com",
    "--dir",
    dir,
    "--log",
    log,
    "--project",
    project,
    "--transcripts",
    transcripts,
    "--since",
    "2026-11-17",
    "--until",
    "2026-11-18",
    "--dry-run",
  ];
  const run = cli(args, dir);
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.dry_run, true);
  assert.equal(out.story, "P-1");
  assert.equal(out.sessions_in_transcripts, 1);
  assert.equal(out.snapshot.totals.calls, 1); // one record: (sess-x, (no skill), model-a, main)
  assert.equal(out.snapshot.totals.input_units, 20);
  assert.deepEqual(out.snapshot.branches, ["main"]);
  assert.equal(out.file, null, "no part: a dry run shows the totals only");
  // Only totals leave the log: no transcript text, no prompts.
  assert.ok(!JSON.stringify(out).includes('"ok"'));
  assert.equal(fs.readFileSync(log, "utf8"), before, "the real log is untouched");
  assert.ok(!fs.existsSync(path.join(dir, "usage")));
  // With a part it names the file it would write, and still writes nothing.
  const named = JSON.parse(cli([...args, "--part", "coord"], dir).stdout);
  assert.ok(named.file.endsWith(`${path.sep}ann@x.com~coord.json`));
  assert.equal(named.snapshot.part, "coord");
  assert.ok(!fs.existsSync(path.join(dir, "usage")));
});

test("cli: install-hook adds one step, keeps the rest, repeats safely and can remove it", () => {
  const repo = tmpDir();
  execFileSync("git", ["-C", repo, "init", "-q"]);
  fs.mkdirSync(path.join(repo, ".husky"));
  const hook = path.join(repo, ".husky", "pre-commit");
  fs.writeFileSync(hook, "npx lint-staged\n");

  const first = cli(["install-hook"], repo);
  assert.equal(first.status, 0, first.stderr);
  let text = fs.readFileSync(hook, "utf8");
  assert.ok(text.startsWith("npx lint-staged\n"));
  assert.equal(
    text.match(/igs-usage snapshot --from-branch --import --quiet --stage \|\| true/g).length,
    1,
  );
  assert.match(text, /IGS_USAGE_SNAPSHOT.*off/);

  assert.match(cli(["install-hook"], repo).stdout, /already up to date/);
  assert.equal(fs.readFileSync(hook, "utf8"), text);

  assert.equal(cli(["install-hook", "--remove"], repo).status, 0);
  text = fs.readFileSync(hook, "utf8");
  assert.equal(text, "npx lint-staged\n");
  assert.match(cli(["install-hook", "--remove"], repo).stdout, /no igs-usage step/);

  // Without husky the step goes into .git/hooks/pre-commit with a shebang.
  const plain = tmpDir();
  execFileSync("git", ["-C", plain, "init", "-q"]);
  assert.equal(cli(["install-hook"], plain).status, 0);
  const gitHook = fs.readFileSync(path.join(plain, ".git", "hooks", "pre-commit"), "utf8");
  assert.ok(gitHook.startsWith("#!/bin/sh\n"));
});

/** A repo with snapshots: P-1 (ann and bob, app A), P-3 (ann, app B) and a story with no usage. */
function makeRepoWithSnapshots() {
  const root = tmpDir();
  const log = makeLog();
  const put = (app, story, user, userLog = log) => {
    const dir = path.join(root, "apps", app, "test-artifacts", story);
    fs.mkdirSync(dir, { recursive: true });
    const snap = esm.buildUsageSnapshot({ story: "P-1", user, logFile: userLog });
    esm.writeUsageSnapshot(dir, { ...snap, story });
  };
  put("A", "P-1", "ann@x.com");
  put("A", "P-1", "Bob@X.com");
  put("B", "P-3", "ann@x.com");
  fs.mkdirSync(path.join(root, "apps", "A", "test-artifacts", "P-9"), { recursive: true });
  return root;
}

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: all stories — one row each, a grand total, and each person across stories`, () => {
    const root = makeRepoWithSnapshots();
    const all = u.totalAllStoriesUsage(root);
    assert.deepEqual(all.stories.map((s) => s.story).sort(), ["P-1", "P-3"]); // P-9 has no usage
    const p1 = all.stories.find((s) => s.story === "P-1");
    assert.equal(p1.app, "A");
    assert.equal(p1.people, 2);
    assert.equal(p1.cost, 4);
    assert.deepEqual(p1.users, ["Bob@X.com", "ann@x.com"]);
    const p3 = all.stories.find((s) => s.story === "P-3");
    assert.equal(p3.people, 1);
    assert.equal(all.totals.cost, 6); // 4 + 2
    assert.equal(all.people, 2); // ann is on both stories but counts once
    assert.equal(all.by_user["ann@x.com"].cost, 4); // 2 + 2
    assert.equal(all.by_user["Bob@X.com"].cost, 2);
    assert.equal(all.active_ms_by_user["ann@x.com"], 240000);
    assert.equal(u.totalAllStoriesUsage(tmpDir()).stories.length, 0); // no apps/ folder
  });
}

test("cli: story-total --all prints json, a table and csv; it can't be mixed with --story", () => {
  const root = makeRepoWithSnapshots();
  const json = cli(["story-total", "--all"], root);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).totals.cost, 6);

  const table = cli(["story-total", "--all", "--format", "table"], root);
  assert.equal(table.status, 0, table.stderr);
  const lines = table.stdout.trim().split("\n");
  assert.match(lines[0], /^Story\s+App\s+People\s+Who\s+Cost/);
  assert.match(lines.at(-1), /^TOTAL\s+2\s+\$6\.00/);
  assert.ok(lines.some((l) => /^P-1\s+A\s+2\s/.test(l)));

  const csv = cli(["story-total", "--all", "--format", "csv"], root);
  assert.equal(csv.status, 0, csv.stderr);
  const rows = csv.stdout.trim().split("\n");
  assert.equal(rows[0], "Story,App,People,Who,Cost,Active time,From,To");
  assert.ok(rows.some((r) => r.startsWith("P-3,B,1,ann@x.com,$2.00,")));
  assert.ok(rows.at(-1).startsWith("TOTAL,,2,,$6.00,"));

  assert.equal(cli(["story-total", "--all", "--story", "P-1"], root).status, 2);
  assert.equal(cli(["story-total", "--all", "--format", "xml"], root).status, 2);
  assert.equal(cli(["story-total", "--story", "P-1", "--format", "csv"], root).status, 2);
  assert.equal(cli(["story-total"], root).status, 2);
});

test("cli: snapshot --import --worktrees finds a story session run in a linked worktree", () => {
  const repo = path.join(tmpDir(), "repo");
  fs.mkdirSync(path.join(repo, "apps", "A", "test-artifacts", "P-1"), { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "ann@x.com");
  git("config", "user.name", "Ann");
  fs.writeFileSync(path.join(repo, "README.md"), "x");
  git("add", "README.md");
  git("commit", "-q", "-m", "init");
  const wt = path.join(tmpDir(), "wt-p1");
  git("worktree", "add", "-q", "-b", "story/P-1-x", wt);
  // A session started in the worktree: Claude Code files it under the worktree's own slug.
  const config = tmpDir();
  const folder = path.join(config, "projects", esm.claudeCodeProjectSlug(wt));
  fs.mkdirSync(folder, { recursive: true });
  const msg = (id, branch) => ({
    type: "assistant",
    cwd: wt,
    timestamp: "2026-11-20T10:00:00.000Z",
    gitBranch: branch,
    requestId: `req_${id}`,
    message: {
      id,
      model: "model-a",
      role: "assistant",
      content: [{ type: "text", text: "ok" }],
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  fs.writeFileSync(
    path.join(folder, "sess-w.jsonl"),
    [msg("m1", "story/P-1-x"), msg("m2", "story/P-2-y")].map((e) => JSON.stringify(e)).join("\n") +
      "\n",
  );
  const env = { CLAUDE_CONFIG_DIR: config };
  const args = ["snapshot", "--story", "P-1", "--user", "ann@x.com", "--import", "--dry-run"];
  const plain = JSON.parse(cli(args, repo, env).stdout);
  assert.equal(plain.snapshot, null, "without --worktrees the main checkout sees nothing");
  const run = cli([...args, "--worktrees"], repo, env);
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.snapshot.totals.calls, 1, "only the story's branch counts, not story/P-2-y");
  assert.deepEqual(out.snapshot.branches, ["story/P-1-x"]);
  assert.ok(!fs.existsSync(path.join(repo, ".igs-usage", "usage.jsonl")), "dry run");
  // --worktrees only goes with --import, never with --transcripts.
  assert.equal(cli(["snapshot", "--story", "P-1", "--worktrees"], repo, env).status, 2);
});

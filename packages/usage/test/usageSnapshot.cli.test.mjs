// The snapshot and story-total commands of the igs-usage CLI (snapshot, story-total,
// install-hook, slices, worktrees) and the all-stories total. Split from usageSnapshot.test.mjs
// for its size (IGS review AR-165, AR165-029).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { cjs, esm, tmpDir, makeLog, baseRecord, sliceLog, cli } from "./usageSnapshotFixtures.mjs";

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

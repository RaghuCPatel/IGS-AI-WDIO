// Unit tests for the A8 fixes to igs-code-quality-report (STATUS.md, decision A8):
//   (a) --since sets the commit-activity window (it used to be printed but ignored: always 7)
//   (b) child stderr is discarded through stdio, not `2>nul` (which writes a file named `nul`
//       outside Windows)
// Runs the script in a throwaway git repo with commits 2 and 10 days old. The repo is created
// under this package so `npx eslint` resolves from this repo's node_modules; there is no ESLint
// config, so the report runs on its pattern checks alone.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";

const script = path.join(import.meta.dirname, "..", "scripts", "code-quality-report.mjs");
const repo = path.join(import.meta.dirname, `.tmp-cqr-${process.pid}`);
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

before(() => {
  fs.mkdirSync(path.join(repo, "apps"), { recursive: true });
  const git = (args, date) =>
    execFileSync("git", args, {
      cwd: repo,
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
  git(["init", "-q"]);
  git(["config", "user.name", "Probe Author"]);
  git(["config", "user.email", "probe@example.invalid"]);
  git(["config", "commit.gpgsign", "false"]);
  for (const [n, age] of [
    [1, 10],
    [2, 2],
  ]) {
    // A magic-number timeout: one pattern issue per file, so the author shows up in the report.
    fs.writeFileSync(path.join(repo, "apps", `f${n}.ts`), `export const timeout = 30000;\n`);
    git(["add", "."], daysAgo(age));
    git(["commit", "-q", "-m", `commit ${n}`], daysAgo(age));
  }
});
after(() => fs.rmSync(repo, { recursive: true, force: true }));

/** Run the report; returns the process result plus the saved report's JSON (or null). */
const report = (...args) => {
  const r = spawnSync("node", [script, ...args], { cwd: repo, encoding: "utf8" });
  const dir = path.join(repo, "reports");
  const saved = fs.existsSync(dir)
    ? JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), "utf8"))
    : null;
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...r, saved };
};
const weeklyCommits = (r) =>
  r.saved.developers.find((d) => d.author === "Probe Author").weeklyCommits;

test("default window is 7 days", () => {
  const r = report();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Analyzing last 7 days of commits/);
  assert.equal(weeklyCommits(r), 1);
});

test("--since widens the window (A8a)", () => {
  const r = report("--since=30");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Analyzing last 30 days of commits/);
  assert.equal(weeklyCommits(r), 2);
});

test("table label follows the window", () => {
  const week = report();
  const month = report("--since=30");
  assert.match(week.stdout, /\| This week: 1/);
  assert.match(month.stdout, /\| Last 30 days: 2/);
});

test("an invalid --since fails with exit 2", () => {
  for (const bad of ["--since=abc", "--since=0", "--since=7d"]) {
    const r = report(bad);
    assert.equal(r.status, 2, bad);
    assert.match(r.stderr, /--since must be a whole number of days/);
  }
});

test("no `nul` file is written (A8b)", () => {
  report();
  assert.equal(fs.readdirSync(repo).includes("nul"), false);
});

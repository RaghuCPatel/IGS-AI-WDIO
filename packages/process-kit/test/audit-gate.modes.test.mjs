// Runs the rendered WebdriverIO audit gate in throwaway git repos to prove how "changed" mode
// picks its files (decision A11): staged first; else working-tree changes including new
// untracked files; else the branch diff vs $REVIEW_BASE, origin/HEAD, origin/master or
// origin/main — and with no base it exits 2 instead of passing on nothing. Also C13.6 (@author).
// Split from audit-gate.test.mjs for its size (IGS review AR-165, AR165-029).
// Run: npm test -w @igs/mobile-kit (needs git and bash on PATH).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { gates, makeRepo, write, gate } from "./auditGateRepo.mjs";

// C13.6 (R17): @author names the person who directed the session; a model or tool name blocks,
// in any app file, while a person's name (even one containing a model word inside it) passes.
for (const runner of Object.keys(gates)) {
  test(`${runner}: C13.6 blocks a model named as @author, passes a person`, () => {
    const { dir } = makeRepo(runner);
    write(
      dir,
      "apps/X/businessFunction/m.ts",
      "/**\n * Does m.\n * @author Claude Haiku 4.5\n */\n",
    );
    write(dir, "apps/X/pageObjects/XPage.ts", "/**\n * Does p.\n * @author GitHub Copilot\n */\n");
    write(
      dir,
      "apps/X/businessFunction/p.ts",
      "/**\n * Does p.\n * @author IGS\n * @author Opusova Jane\n */\n",
    );
    const r = gate(dir);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /C13\.6\] MUST FIX .*\(2 hit\(s\)\)/);
    assert.match(r.out, /m\.ts:3:/);
    assert.match(r.out, /XPage\.ts:3:/);
    assert.doesNotMatch(r.out, /p\.ts:/);
  });
}

// A BLOCK violation (C1.1: asserting a self-reported success flag).
const violation = `export const v = String(loginResult.success);\n`;

for (const runner of Object.keys(gates)) {
  test(`${runner}: a staged file is reviewed`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, "apps/X/businessFunction/b.ts", "export const b = 2;\n");
    git("add", "-A");
    const r = gate(dir);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.reviewed, 1);
  });

  test(`${runner}: a new untracked file is reviewed — and a violation in it blocks`, () => {
    const { dir } = makeRepo(runner);
    write(dir, "apps/X/businessFunction/new.ts", violation);
    const r = gate(dir);
    assert.equal(r.status, 1, r.out);
    assert.equal(r.reviewed, 1);
    assert.match(r.out, /C1\.1/);
  });

  test(`${runner}: clean tree, no base anywhere → exit 2, never a PASS on nothing`, () => {
    const { dir } = makeRepo(runner);
    const r = gate(dir);
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /No base ref/);
    assert.doesNotMatch(r.out, /REVIEW_RESULT: PASS/);
  });

  test(`${runner}: REVIEW_BASE that doesn't exist → exit 2`, () => {
    const { dir } = makeRepo(runner);
    const r = gate(dir, { REVIEW_BASE: "origin/no-such-branch" });
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /'origin\/no-such-branch' not found/);
  });

  test(`${runner}: REVIEW_BASE → the branch diff is reviewed`, () => {
    const { dir, git } = makeRepo(runner);
    const base = git("rev-parse", "HEAD").trim();
    write(dir, "apps/X/businessFunction/c.ts", violation);
    git("add", "-A");
    git("commit", "-q", "-m", "change");
    const r = gate(dir, { REVIEW_BASE: base });
    assert.equal(r.status, 1, r.out);
    assert.equal(r.reviewed, 1);
  });

  test(`${runner}: no REVIEW_BASE → the remote default branch (origin/HEAD)`, () => {
    const { dir, git } = makeRepo(runner);
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "gate-remote-"));
    execFileSync("git", ["init", "-q", "--bare", "-b", "master", remote]);
    git("remote", "add", "origin", remote);
    git("push", "-q", "origin", "master");
    git("remote", "set-head", "origin", "master");
    git("checkout", "-q", "-b", "story/x");
    write(dir, "apps/X/businessFunction/d.ts", "export const d = 4;\n");
    git("add", "-A");
    git("commit", "-q", "-m", "story change");
    const r = gate(dir);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.reviewed, 1);
  });

  // "all" mode: tracked and new files, never gitignored ones (e.g. a local session-state file),
  // and never a tracked file deleted from the tree.
  test(`${runner}: all mode skips gitignored files, reviews new ones`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, ".gitignore", "apps/*/session/\n");
    git("add", "-A");
    git("commit", "-q", "-m", "ignore session state");
    write(dir, "apps/X/session/state.json", "{}\n");
    write(dir, "apps/X/businessFunction/e.ts", "export const e = 5;\n");
    fs.rmSync(path.join(dir, "apps/X/businessFunction/a.ts"));
    const r = gate(dir, {}, "all");
    assert.equal(r.status, 0, r.out);
    assert.equal(r.reviewed, 1, r.out);
    assert.doesNotMatch(r.out, /🔴 \[C5\.5\]/);
  });

  test(`${runner}: usage run data is warned about, alone or tracked; rates.json is not (C11.4)`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, ".igs-usage/rates.json", "{}\n");
    write(dir, ".igs-usage/usage.jsonl", '{"operation":"o","model":"m"}\n');
    // Only the log is new: the gate must not exit early with "no reviewable files".
    const r = gate(dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /🟠 \[C11\.4\] SHOULD FIX/);
    assert.match(r.out, /\.igs-usage\/usage\.jsonl/);
    assert.doesNotMatch(r.out, /\.igs-usage\/rates\.json/);
    write(dir, "apps/X/.igs-usage/usage.jsonl", "{}\n"); // a nested one, too
    git("add", "-A");
    git("commit", "-q", "-m", "logs committed");
    const all = gate(dir, {}, "all");
    assert.equal(all.status, 0, all.out); // a warning, never a block
    assert.match(all.out, /C11\.4/);
    assert.match(all.out, /apps\/X\/\.igs-usage\/usage\.jsonl/);
    // Gitignored and untracked: nothing to say.
    const clean = makeRepo(runner);
    write(clean.dir, ".gitignore", ".igs-usage/*\n!.igs-usage/rates.json\n");
    write(clean.dir, ".igs-usage/usage.jsonl", "{}\n");
    write(clean.dir, ".igs-usage/rates.json", "{}\n");
    assert.doesNotMatch(gate(clean.dir).out, /C11\.4/);
  });

  test(`${runner}: self-healing run data is warned about, alone or tracked (C11.6)`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, ".igs-healing/cache.json", "{}\n");
    // Only the heal file is new: the gate must not exit early with "no reviewable files".
    const r = gate(dir);
    assert.equal(r.status, 0, r.out); // a warning, never a block
    assert.match(r.out, /🟠 \[C11\.6\] SHOULD FIX/);
    git("add", "-A");
    git("commit", "-q", "-m", "heal files committed");
    assert.match(gate(dir, {}, "all").out, /\.igs-healing\/cache\.json/);
    const clean = makeRepo(runner);
    write(clean.dir, ".gitignore", ".igs-healing/\n");
    write(clean.dir, ".igs-healing/cache.json", "{}\n");
    assert.doesNotMatch(gate(clean.dir).out, /C11\.6/);
  });
}
// The gate's C5.5 (committed session state) stays off until SESSION_STATE_GLOB is set, so it has
// no test here.

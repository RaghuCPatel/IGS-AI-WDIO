// Kit 0.19.0 renamed the skills to igs-<name>: sync-kit removes a repo's old-named kit copies
// (only when the `name:` line is the old name) and --check reports them as STALE.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNC = path.join(ROOT, "bin", "sync-kit.mjs");
const CONFIG = path.join(ROOT, "examples", "example-with-options.framework.config.json");
const sync = (target, ...args) =>
  spawnSync(process.execPath, [SYNC, "--target", target, "--config", CONFIG, ...args], {
    encoding: "utf8",
  });

test("old (pre-igs) skill copies: --check says STALE, sync removes only the kit's", () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "sync-target-"));
  assert.equal(sync(target).status, 0);
  const old = (dir, name, body) => {
    fs.mkdirSync(path.join(target, dir, name), { recursive: true });
    fs.writeFileSync(path.join(target, dir, name, "SKILL.md"), body);
  };
  old(
    ".claude/skills",
    "plan-manual-tests",
    "---\r\nname: plan-manual-tests\r\ndescription: x\r\n---\r\n",
  );
  old(".github/skills", "close-story", "---\nname: close-story\ndescription: x\n---\n");
  // The repo's own skill in an old name's folder, under another name: never touched.
  old(".github/skills", "pr-review", "---\nname: our-pr-review\ndescription: ours\n---\n");
  const check = sync(target, "--check");
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /STALE {4}\.claude\/skills\/plan-manual-tests\/SKILL\.md/);
  assert.match(check.stdout, /STALE {4}\.github\/skills\/close-story\/SKILL\.md/);
  assert.doesNotMatch(check.stdout, /pr-review/);
  const r = sync(target);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(path.join(target, ".claude/skills/plan-manual-tests")), false);
  assert.equal(fs.existsSync(path.join(target, ".github/skills/close-story")), false);
  assert.equal(fs.existsSync(path.join(target, ".github/skills/pr-review/SKILL.md")), true);
  assert.equal(
    fs.existsSync(path.join(target, ".claude/skills/igs-plan-manual-tests/SKILL.md")),
    true,
  );
  assert.equal(sync(target, "--check").status, 0);
  fs.rmSync(target, { recursive: true, force: true });
});

// The shared master prompt and test-data strategy (mobile decision E2): sync-kit warns once when
// it replaces a repo's own copy, and never when the file is already the kit's shared copy.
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
const cfg = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
const WARNING = "replacing this repo's own copy";

const sync = (target, ...extra) =>
  spawnSync(process.execPath, [SYNC, "--target", target, "--config", CONFIG, ...extra], {
    encoding: "utf8",
  });

/** A temporary repo holding the given files, removed after fn. */
function withRepo(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-shared-"));
  try {
    for (const [rel, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      fs.writeFileSync(path.join(dir, rel), text);
    }
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a repo's own copy of each shared doc is replaced with one warning each", () => {
  withRepo(
    {
      [cfg.masterPrompt]: "# Our own master prompt\n",
      [cfg.testDataStrategyDoc]: "# Our own test-data strategy\n",
    },
    (dir) => {
      const first = sync(dir);
      assert.equal(first.status, 0, first.stderr);
      for (const doc of [cfg.masterPrompt, cfg.testDataStrategyDoc]) {
        assert.ok(first.stderr.includes(`⚠ ${doc}: ${WARNING}`), `no warning for ${doc}`);
        assert.match(fs.readFileSync(path.join(dir, doc), "utf8"), /Shared standard — do not edit/);
      }
      // Already the kit's copy: no warning, nothing to write; --check passes.
      const second = sync(dir);
      assert.equal(second.status, 0, second.stderr);
      assert.ok(!second.stderr.includes(WARNING), second.stderr);
      assert.equal(sync(dir, "--check").status, 0);
    },
  );
});

test("a repo copy that only mentions the phrase still counts as the repo's own", () => {
  withRepo({ [cfg.masterPrompt]: "Our prompt follows the shared standard loosely.\n" }, (dir) => {
    const run = sync(dir);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stderr.includes(`⚠ ${cfg.masterPrompt}: ${WARNING}`), run.stderr);
  });
});

test("an edited shared copy is drift under --check, with no warning", () => {
  withRepo({}, (dir) => {
    assert.equal(sync(dir).status, 0);
    const file = path.join(dir, cfg.masterPrompt);
    fs.appendFileSync(file, "\nA local rule.\n");
    const check = sync(dir, "--check");
    assert.equal(check.status, 1);
    assert.match(check.stdout, new RegExp(`DIFFERS  ${cfg.masterPrompt}`));
    assert.ok(!check.stderr.includes(WARNING));
  });
});

test("a missing shared doc is written without a warning", () => {
  withRepo({}, (dir) => {
    const run = sync(dir);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!run.stderr.includes(WARNING), run.stderr);
    assert.ok(fs.existsSync(path.join(dir, cfg.testDataStrategyDoc)));
  });
});

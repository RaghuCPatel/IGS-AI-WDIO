// Config warnings that don't fail the run (forward-only, AGENTS.md rule 5).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNC = path.join(ROOT, "bin", "sync-kit.mjs");
const EXAMPLE = path.join(ROOT, "examples", "example-with-options.framework.config.json");
const WARNING = "commands.liveRunTest greps <TEST-ID> with --mochaOpts.grep";

/** sync-kit --list with the example config, its liveRunTest replaced. */
function listWith(liveRunTest) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-cfg-"));
  try {
    const cfg = JSON.parse(fs.readFileSync(EXAMPLE, "utf8"));
    cfg.commands.liveRunTest = liveRunTest;
    const file = path.join(dir, "framework.config.json");
    fs.writeFileSync(file, JSON.stringify(cfg));
    return spawnSync(process.execPath, [SYNC, "--config", file, "--list"], { encoding: "utf8" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("liveRunTest grepping <TEST-ID> through --mochaOpts.grep warns, and still runs", () => {
  for (const grep of [
    '--mochaOpts.grep "<TEST-ID>"',
    '--mochaOpts.grep="<TEST-ID>"',
    '--mochaOpts.grep "[<TEST-ID>]"',
    "--mochaOpts.grep 'Login <TEST-ID>'",
  ]) {
    const run = listWith(`npx wdio run ./config/wdio.conf.ts --spec <spec-file> ${grep}`);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stderr.includes(WARNING), `${grep}: ${run.stderr}`);
    assert.ok(run.stdout.includes("AGENTS.md"), "the kit still renders");
  }
});

test("liveRunTest with TC_GREP, or a tag grep, does not warn", () => {
  for (const cmd of [
    'TC_GREP="[<TEST-ID>]" npx wdio run ./config/wdio.conf.ts --spec <spec-file>',
    'npx wdio run ./config/wdio.conf.ts --spec <spec-file> --mochaOpts.grep "@<App>"',
  ]) {
    const run = listWith(cmd);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!run.stderr.includes(WARNING), `${cmd}: ${run.stderr}`);
  }
});

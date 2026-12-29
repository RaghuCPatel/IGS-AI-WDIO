// The rendered WebdriverIO audit gate and throwaway git repos to run it in, for the audit-gate tests
// (audit-gate.test.mjs, audit-gate.modes.test.mjs). Moved out of audit-gate.test.mjs for its size
// (IGS review AR-165, AR165-029), unchanged.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.join(import.meta.dirname, "..");
export const SYNC = path.join(ROOT, "bin", "sync-kit.mjs");

/** Render `examples/<name>.framework.config.json` and return the gate script's text. */
export const renderGate = (name) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gate-render-"));
  execFileSync(process.execPath, [
    SYNC,
    "--config",
    path.join(ROOT, "examples", `${name}.framework.config.json`),
    "--out",
    out,
  ]);
  const text = fs.readFileSync(path.join(out, "audit", "scripts", "automation-review.sh"), "utf8");
  fs.rmSync(out, { recursive: true, force: true });
  return text;
};

export const gates = {
  webdriverio: { script: renderGate("igs-mobile"), utilities: "utilities" },
};

/** A git repo with the gate and one committed business function. */
export const makeRepo = (runner) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gate-${runner}-`));
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "master");
  git("config", "user.name", "probe");
  git("config", "user.email", "probe@example.invalid");
  git("config", "commit.gpgsign", "false");
  fs.mkdirSync(path.join(dir, "audit", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "audit", "scripts", "automation-review.sh"),
    gates[runner].script,
  );
  fs.mkdirSync(path.join(dir, "apps", "X", "businessFunction"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "apps", "X", "businessFunction", "a.ts"),
    "export const a = 1;\n",
  );
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  return { dir, git };
};
export const write = (dir, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
export const gate = (dir, env = {}, mode = "changed") => {
  const r = spawnSync("bash", ["audit/scripts/automation-review.sh", mode], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, REVIEW_BASE: "", ...env },
  });
  const reviewed = Number(/Files under review: (\d+)/.exec(r.stdout)?.[1] ?? 0);
  return { status: r.status, reviewed, out: r.stdout + r.stderr };
};

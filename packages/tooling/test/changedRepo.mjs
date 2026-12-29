// The git repo the --changed tests run against (impact-map.changed.test.mjs,
// impact-map.changed.ids.test.mjs): the small fixture app committed on branch "base", reset after
// each test, and helpers to edit it and ask the CLI. Moved out of impact-map.changed.test.mjs for
// its size (IGS review AR-165, AR165-029), unchanged.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, afterEach, before } from "node:test";

import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const cli = path.join(here, "..", "scripts", "impact-map.mjs");
export const lines = (...l) => `${l.join("\n")}\n`;
export let dir;
export let app;
export let po;
export let spec;

export const git = (...args) => {
  const r = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args],
    { cwd: app, encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
export const run = (...args) =>
  spawnSync(process.execPath, [cli, "--app", app, ...args], { cwd: dir, encoding: "utf8" });
export const edit = (file, from, to) => {
  const text = fs.readFileSync(file, "utf8");
  assert.ok(text.includes(from), `fixture lost: ${from}`);
  fs.writeFileSync(file, text.replace(from, to));
};
export const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** --changed <ref> --json */
export function changed(ref = "base") {
  const r = run("--changed", ref, "--json");
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
/** --affected <item> --json → the tests' IDs */
export function affectedTests(item) {
  const r = run("--affected", item, "--json");
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).tests.map((t) => t.id);
}
export const LOGIN = "app/apps/X/pageObjects/login/LoginPage.ts";

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-"));
  app = path.join(dir, "app");
  writeSmallApp(app);
  fs.writeFileSync(path.join(app, ".gitignore"), "node_modules/\n");
  po = path.join(app, "apps", "X", "pageObjects", "login", "LoginPage.ts");
  spec = path.join(app, "apps", "X", "test", "specs", "login", "login.spec.ts");
  git("init", "-q", "-b", "base");
  // A checkout must not turn the fixture's LF into CRLF (Windows autocrlf).
  git("config", "core.autocrlf", "false");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
});
afterEach(() => {
  git("switch", "-q", "--discard-changes", "base");
  git("reset", "-q", "--hard");
  git("clean", "-q", "-fd");
  for (const b of ["feat", "feat2"]) spawnSync("git", ["branch", "-D", b], { cwd: app });
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

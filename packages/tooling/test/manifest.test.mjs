// The shared Business Function manifest contract (decision A10): the schema, the validator
// (igs-validate-manifest), and the sync-manifest fix that keeps a written manifest valid when
// the first BF is added to an empty one or the last is removed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import yaml from "js-yaml";

const root = path.join(import.meta.dirname, "..");
const validator = path.join(root, "scripts", "validate-manifest.mjs");
const syncManifest = path.join(root, "scripts", "sync-manifest.mjs");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

/** A temp repo with the given apps/<App>/manifest.yaml contents (and BF files). */
const repo = (manifests, bfs = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifest-"));
  for (const [app, text] of Object.entries(manifests)) {
    fs.mkdirSync(path.join(dir, "apps", app, "businessFunction"), { recursive: true });
    fs.writeFileSync(path.join(dir, "apps", app, "manifest.yaml"), text);
  }
  for (const [file, text] of Object.entries(bfs)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
};
const run = (script, dir, ...args) =>
  spawnSync("node", [script, ...args], { cwd: dir, encoding: "utf8" });
const entry = (id) =>
  [
    `  - id: ${id}`,
    `    name: ${id}`,
    `    path: businessFunction/${id}.ts`,
    `    export: execute${id}`,
    `    inputType: In`,
    `    outputType: Out`,
    `    dependsOn: []`,
  ].join("\n");
const bf = (id) =>
  `export type In = { a: string };\nexport type Out = { message: string };\n` +
  `export async function execute${id}(input: In): Promise<Out> {\n  return { message: input.a };\n}\n`;

test("schema is exported and shipped", () => {
  assert.equal(
    pkg.exports["./schemas/bf-manifest.schema.json"],
    "./schemas/bf-manifest.schema.json",
  );
  assert.ok(pkg.files.includes("schemas"));
});

test("validator: valid, invalid, not YAML", () => {
  const dir = repo({
    Good: `app: Good\nversion: "1.0"\nbusinessFunctions:\n${entry("One")}\n`,
    Empty: `app: Empty\nversion: "1.0"\nbusinessFunctions: []\n`,
    Missing: `app: Missing\nversion: "1.0"\nbusinessFunctions:\n  - id: x\n    name: x\n`,
    Broken: `app: Broken\nbusinessFunctions:\n  - id: a\n   - id: b\n`,
  });
  const all = run(validator, dir);
  assert.equal(all.status, 1);
  assert.match(all.stdout, /✓ apps\/Good\/manifest\.yaml \(1 business functions\)/);
  assert.match(all.stdout, /✓ apps\/Empty\/manifest\.yaml \(0 business functions\)/);
  assert.match(all.stdout, /✗ apps\/Missing\/manifest\.yaml[\s\S]*\(x\): must have required/);
  assert.match(all.stdout, /✗ apps\/Broken\/manifest\.yaml: not valid YAML/);
  assert.match(all.stdout, /2\/4 manifests valid/);
  assert.equal(run(validator, dir, "Good", "Empty").status, 0);
  assert.equal(run(validator, dir, "NoSuchApp").status, 2);
  fs.rmSync(dir, { recursive: true });
});

test("validator: nothing to check exits 2", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifest-"));
  assert.equal(run(validator, dir).status, 2);
  fs.rmSync(dir, { recursive: true });
});

test("sync-manifest: first BF added to `businessFunctions: []` stays valid (A10)", () => {
  const dir = repo(
    { App: `app: App\nversion: "1.0"\nbusinessFunctions: []\n` },
    { "apps/App/businessFunction/One.ts": bf("One") },
  );
  assert.equal(run(syncManifest, dir, "App", "--write").status, 0);
  const doc = yaml.load(fs.readFileSync(path.join(dir, "apps/App/manifest.yaml"), "utf8"));
  assert.equal(doc.businessFunctions.length, 1);
  assert.equal(run(validator, dir).status, 0);
  fs.rmSync(dir, { recursive: true });
});

test("sync-manifest: last BF removed leaves `businessFunctions: []` (A10)", () => {
  const dir = repo({ App: `app: App\nversion: "1.0"\nbusinessFunctions:\n${entry("Gone")}\n` });
  assert.equal(run(syncManifest, dir, "App", "--write").status, 0);
  const text = fs.readFileSync(path.join(dir, "apps/App/manifest.yaml"), "utf8");
  assert.deepEqual(yaml.load(text).businessFunctions, []);
  assert.equal(run(validator, dir).status, 0);
  fs.rmSync(dir, { recursive: true });
});

test("sync-manifest: a correct key line is left byte-for-byte (CRLF kept)", () => {
  const text = `app: App\r\nversion: "1.0"\r\nbusinessFunctions: # reuse index\r\n${entry("One").replaceAll("\n", "\r\n")}\r\n`;
  const dir = repo({ App: text }, { "apps/App/businessFunction/One.ts": bf("One") });
  assert.equal(run(syncManifest, dir, "App", "--write").status, 0);
  const after = fs.readFileSync(path.join(dir, "apps/App/manifest.yaml"), "utf8");
  assert.equal(after.split("\n")[2], "businessFunctions: # reuse index\r");
  fs.rmSync(dir, { recursive: true });
});

// An unquoted value holding ": " (a BF name such as `Read x: y`) is not valid YAML. The line
// parser still counted the entry, so sync-manifest reported IN SYNC on a broken file.
const colonEntry = (id) => entry(id).replace(`    name: ${id}`, `    name: Read x: y`);

test("sync-manifest: a manifest that is not valid YAML is warned about; exit 0 unchanged", () => {
  const dir = repo(
    { App: `app: App\nversion: "1.0"\nbusinessFunctions:\n${colonEntry("One")}\n` },
    { "apps/App/businessFunction/One.ts": bf("One") },
  );
  const r = run(syncManifest, dir, "App");
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 0);
  assert.match(
    out,
    /⚠️ manifest\.yaml is not valid YAML \(line 5:\d+\): .+ — run npx igs-validate-manifest App/,
  );
  assert.match(out, /IN SYNC/);
  assert.equal(run(validator, dir).status, 1);
  fs.rmSync(dir, { recursive: true });
});

test("sync-manifest --strict: not valid YAML exits 1, says NOT VALID YAML, writes nothing", () => {
  const text = `app: App\nversion: "1.0"\nbusinessFunctions:\n${colonEntry("One")}\n`;
  const dir = repo(
    { App: text },
    {
      "apps/App/businessFunction/One.ts": bf("One"),
      "apps/App/businessFunction/Two.ts": bf("Two"),
    },
  );
  for (const args of [["--strict"], ["--write", "--strict"]]) {
    const r = run(syncManifest, dir, "App", ...args);
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 1, args.join(" "));
    assert.match(out, /❌ NOT VALID YAML/);
    assert.doesNotMatch(out, /IN SYNC/);
  }
  assert.equal(fs.readFileSync(path.join(dir, "apps/App/manifest.yaml"), "utf8"), text);
  fs.rmSync(dir, { recursive: true });
});

test("sync-manifest --strict: a valid manifest in sync says IN SYNC and exits 0", () => {
  const dir = repo(
    { App: `app: App\nversion: "1.0"\nbusinessFunctions:\n${entry("One")}\n` },
    { "apps/App/businessFunction/One.ts": bf("One") },
  );
  const r = run(syncManifest, dir, "App", "--strict");
  assert.equal(r.status, 0);
  assert.match(r.stdout + r.stderr, /✅ IN SYNC/);
  assert.doesNotMatch(r.stdout + r.stderr, /not valid YAML/);
  fs.rmSync(dir, { recursive: true });
});

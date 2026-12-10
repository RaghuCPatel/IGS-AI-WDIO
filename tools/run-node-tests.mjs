#!/usr/bin/env node
// Runs `node --test` on the `*.test.mjs` files directly inside one folder.
//
// Why not `node --test "test/*.test.mjs"`: `node --test` expands a glob itself only from
// Node 21, and the quotes stop the shell from expanding it, so on Node 20 (the lowest version
// in `engines` and in the CI matrix) the run fails with "Could not find '…/test/*.test.mjs'".
// Listing the files here works on every supported Node version and in any shell (sh in CI,
// cmd on Windows).
//
// Usage (from a package folder): node ../../tools/run-node-tests.mjs [folder=test]
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const dir = process.argv[2] ?? "test";
const files = readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".test.mjs"))
  .map((entry) => join(dir, entry.name))
  .sort();

if (files.length === 0) {
  console.error(`run-node-tests: no *.test.mjs files in ${dir}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
if (result.error) {
  console.error(`run-node-tests: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);

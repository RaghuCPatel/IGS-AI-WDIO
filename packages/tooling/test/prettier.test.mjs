// The shared Prettier config (decision A2: one style, double quotes, in every repo).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const shared = read(path.join(root, "prettier", "index.json"));

test("exported and shipped", () => {
  const pkg = read(path.join(root, "package.json"));
  assert.equal(pkg.exports["./prettier"], "./prettier/index.json");
  assert.ok(pkg.files.includes("prettier"));
});

test("double quotes: singleQuote is not set (decision A2)", () => {
  assert.equal("singleQuote" in shared, false);
});

test("The repo's own .prettierrc is this config (no drift)", () => {
  // The repo root uses the preset by reference, so the packages and the app share one config.
  assert.equal(read(path.join(root, "..", "..", ".prettierrc")), "@igs/mobile-tooling/prettier");
});

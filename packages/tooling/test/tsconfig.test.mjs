// Unit tests for the tsconfig bases: each is exported, parses with TypeScript without errors, and
// holds no path-valued option (those resolve relative to the base file, so they belong in the
// consumer).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";

const root = path.join(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const bases = ["webdriverio-esm"];
const pathOptions = ["baseUrl", "paths", "typeRoots", "rootDir", "outDir", "include", "files"];

for (const base of bases) {
  const file = path.join(root, "tsconfig", `${base}.json`);

  test(`${base}: exported and shipped`, () => {
    assert.equal(pkg.exports[`./tsconfig/${base}.json`], `./tsconfig/${base}.json`);
    assert.ok(pkg.files.includes("tsconfig"));
  });

  test(`${base}: parses without errors`, () => {
    const { config, error } = ts.readConfigFile(file, ts.sys.readFile);
    assert.equal(error, undefined);
    const parsed = ts.parseJsonConfigFileContent(
      { ...config, files: [import.meta.filename] },
      ts.sys,
      path.dirname(file),
    );
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.options.strict, true);
    assert.equal(parsed.options.noEmit, true);
  });

  test(`${base}: no path-valued options`, () => {
    const { config } = ts.readConfigFile(file, ts.sys.readFile);
    for (const k of pathOptions) {
      assert.equal(k in config || k in config.compilerOptions, false, k);
    }
  });
}

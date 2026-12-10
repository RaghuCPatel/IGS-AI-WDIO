// Unit tests for the ESLint builder: the preset, options and failure modes, checked on the
// config ESLint actually resolves for a file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ESLint } from "eslint";

import { buildEslintConfig, eslintOverrides } from "../eslint/index.mjs";

const resolve = async (config, file = "src/a.ts") =>
  await new ESLint({
    cwd: import.meta.dirname,
    overrideConfigFile: true,
    overrideConfig: config,
  }).calculateConfigForFile(file);

test("preset is required and must be known", () => {
  assert.throws(() => buildEslintConfig(), /"preset" is required/);
  assert.throws(() => buildEslintConfig({ preset: "playwright" }), /"preset" is required/);
});

test("unknown options are rejected, not ignored", () => {
  assert.throws(
    () => buildEslintConfig({ preset: "webdriverio", isCi: true }),
    /unknown option\(s\) isCi/,
  );
});

test("webdriverio preset: baseline rules, WDIO globals, import order, prettier rule", async () => {
  const c = await resolve(buildEslintConfig({ preset: "webdriverio" }));
  assert.deepEqual(c.rules["@typescript-eslint/consistent-type-definitions"], [2, "type"]);
  assert.deepEqual(c.rules["@typescript-eslint/return-await"], [2, "always"]);
  assert.deepEqual(c.rules["import-x/no-cycle"], [0]);
  assert.equal(c.languageOptions.globals.browser, "readonly");
  // the `globals` package spells read-only as false
  assert.equal(c.languageOptions.globals.describe, false);
  assert.equal(c.rules["import-x/order"][0], 1);
  assert.deepEqual(c.rules["prettier/prettier"], [2]);
});

test("a preset entry can be overridden", async () => {
  const c = await resolve(
    buildEslintConfig({ preset: "webdriverio", prettierRule: false, importOrder: false }),
  );
  assert.equal(c.rules["prettier/prettier"], undefined);
  assert.equal(c.rules["import-x/order"], undefined);
  assert.equal(c.languageOptions.globals.browser, "readonly");
});

test("isCI turns on the heavy import rules", async () => {
  const c = await resolve(buildEslintConfig({ preset: "webdriverio", isCI: true }));
  assert.equal(c.rules["import-x/no-cycle"][0], 2);
  assert.equal(c.rules["import-x/no-cycle"][1].maxDepth, "∞");
  assert.deepEqual(c.rules["import-x/namespace"], [2]);
});

test("unused-disable reporting follows the option", async () => {
  const off = await resolve(buildEslintConfig({ preset: "webdriverio" }));
  const on = await resolve(
    buildEslintConfig({ preset: "webdriverio", isReportUnusedDisableDirectivesEnabled: true }),
  );
  assert.equal(off.linterOptions.reportUnusedDisableDirectives, 0);
  assert.equal(on.linterOptions.reportUnusedDisableDirectives, 1);
});

// `npm run lint` in an app repo uses buildEslintConfig alone (no overrides), so the run outputs
// and the gitignored scratch folders must be ignored by the builder itself.
const isIgnored = async (config, file) => (await resolve(config, file)) === undefined;

const NOT_LINTED = [
  "allure-results/a-result.json",
  "allure-report/app.js",
  ".allure/x.js",
  "reports/run-1/a.json",
  "log/wdio-0-0.json",
  "logs/a.json",
  "apps/App/jiraupdate/STORY-1/probe.ts",
];

test("the builder alone ignores run outputs and jiraupdate scratch folders", async () => {
  const config = buildEslintConfig({ preset: "webdriverio" });
  for (const file of NOT_LINTED) assert.equal(await isIgnored(config, file), true, file);
  assert.equal(await isIgnored(config, "apps/App/tests/a.spec.ts"), false);
  assert.equal(await isIgnored(config, "apps/App/utilities/reportsFormat.ts"), false);
});

test("the pre-commit overrides ignore the same folders", async () => {
  const config = [...buildEslintConfig({ preset: "webdriverio" }), ...eslintOverrides];
  for (const file of NOT_LINTED) assert.equal(await isIgnored(config, file), true, file);
});

test("overrides downgrade to warnings and ignore run outputs", async () => {
  const config = [...buildEslintConfig({ preset: "webdriverio" }), ...eslintOverrides];
  const c = await resolve(config);
  assert.deepEqual(c.rules["@typescript-eslint/no-explicit-any"], [1]);
  assert.equal(await resolve(config, "allure-results/x.ts"), undefined);
});

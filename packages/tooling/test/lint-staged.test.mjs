// Unit tests for the lint-staged builder: the preset and failure modes.
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildLintStagedConfig } from "../lint-staged/index.mjs";

test("preset is required and must be known", () => {
  assert.throws(() => buildLintStagedConfig(), /"preset" is required/);
  assert.throws(() => buildLintStagedConfig({ preset: "playwright" }), /"preset" is required/);
});

test("webdriverio: zero-warning lint with autofix, then format", () => {
  assert.deepEqual(buildLintStagedConfig({ preset: "webdriverio" }), {
    "*.{ts,tsx,js,mjs,cjs}": ["npm run lint:pre-commit -- --fix", "prettier --write"],
    "*.{json,md,yml,yaml}": ["prettier --write"],
  });
});

test("unknown options are rejected, not ignored (the audit review runs in .husky/pre-commit)", () => {
  assert.throws(
    () => buildLintStagedConfig({ preset: "webdriverio", review: true }),
    /unknown option\(s\) review/,
  );
});

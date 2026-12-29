// Wait tiers (subpath `@igs/mobile-core/timeouts`), against the built package (CJS + ESM).
// Run after `npm run build`.
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cjs = require(path.join(ROOT, "dist", "timeouts.js"));
const esm = await import(pathToFileURL(path.join(ROOT, "dist", "timeouts.mjs")).href);

const DEFAULTS = { short: 5000, standard: 10000, extended: 15000, slow: 20000, long: 30000 };

for (const [name, m] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: defaults are the values the commands used before the tiers`, () => {
    m.configureWaitTimeouts();
    assert.deepEqual({ ...m.DEFAULT_WAIT_TIMEOUTS }, DEFAULTS);
    assert.deepEqual({ ...m.waitTimeouts() }, DEFAULTS);
    assert.equal(m.waitTimeout("standard"), 10000);
  });

  test(`${name}: an override changes only its tier, and a second call starts from the defaults`, () => {
    m.configureWaitTimeouts({ standard: 12000 });
    assert.equal(m.waitTimeout("standard"), 12000);
    assert.equal(m.waitTimeout("long"), 30000);
    m.configureWaitTimeouts({ long: 45000 });
    assert.equal(m.waitTimeout("standard"), 10000);
    assert.equal(m.waitTimeout("long"), 45000);
    m.configureWaitTimeouts();
  });

  test(`${name}: bad values and unknown tiers are refused`, () => {
    assert.throws(() => m.configureWaitTimeouts({ standard: 0 }), /positive whole number/);
    assert.throws(() => m.configureWaitTimeouts({ standard: 1.5 }), /positive whole number/);
    assert.throws(() => m.configureWaitTimeouts({ huge: 1000 }), /Unknown wait tier/);
    assert.equal(m.waitTimeout("standard"), 10000);
  });
}

test("cjs and esm builds share one setting", () => {
  cjs.configureWaitTimeouts({ short: 7000 });
  assert.equal(esm.waitTimeout("short"), 7000);
  esm.configureWaitTimeouts();
  assert.equal(cjs.waitTimeout("short"), 5000);
});

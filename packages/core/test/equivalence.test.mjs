// Golden-output test: both builds of @igs/mobile-core must reproduce the outputs recorded from the
// consumer repos' original modules (test/golden.json — clock-independent cases, seeded Math.random).
// Also checks the generated-data folder contract. Run after `npm run build`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const builds = {
  cjs: require(path.join(ROOT, "dist", "index.js")),
  esm: await import(pathToFileURL(path.join(ROOT, "dist", "index.mjs")).href),
};
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, "test", "golden.json"), "utf8"));

function seed(s) {
  let x = s >>> 0;
  Math.random = () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}
async function run(fn) {
  const saved = console.log;
  console.log = () => {};
  try {
    return { value: await fn() };
  } catch (e) {
    return { error: e.message };
  } finally {
    console.log = saved;
  }
}

const fails = [];
let pass = 0;
const realRandom = Math.random;
for (const [name, b] of Object.entries(builds)) {
  for (const g of golden) {
    seed(g.seed);
    const got = await run(() => b[g.fn](...g.args));
    const want = "error" in g ? { error: g.error } : { value: g.value };
    if (JSON.stringify(got) === JSON.stringify(want)) pass++;
    else
      fails.push(
        `${name} ${g.fn}(${JSON.stringify(g.args)}): want ${JSON.stringify(want)} got ${JSON.stringify(got)}`,
      );
  }
}
Math.random = realRandom;

// Generated-data folder contract.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "core-test-"));
const expectThrow = await run(() => builds.cjs.getStoredValue("x"));
if (
  globalThis[Symbol.for("@igs-mobile/core/generatedDataDir")] === undefined &&
  !("error" in expectThrow)
) {
  fails.push("default path before setGeneratedDataDir must throw");
} else pass++;
builds.cjs.setGeneratedDataDir(tmp);
const check = (ok, msg) => (ok ? pass++ : fails.push(msg));
check(
  builds.esm.createCustomJsonPath("visits", "create") ===
    path.join(tmp, "visits", "visits-create-generate.json"),
  "setting is not shared between CJS and ESM builds",
);
check(
  require(path.join(ROOT, "dist", "generateAndStore.js")).createCustomJsonPath("m") ===
    path.join(tmp, "m", "m-generate.json"),
  "setting is not shared with the subpath entry",
);
await run(() => builds.cjs.saveToJson("k", "v"));
check(
  builds.esm.getStoredValue("k") === "v",
  "default saveToJson/getStoredValue round-trip failed",
);
check(
  fs.existsSync(path.join(tmp, "generated", "generate.json")),
  "default file is not <dataDir>/generated/generate.json",
);
fs.rmSync(tmp, { recursive: true, force: true });

if (fails.length) {
  for (const f of fails) console.error("  ✗ " + f);
  console.error(`❌ ${fails.length} failed, ${pass} passed`);
  process.exit(1);
}
console.log(
  `✅ ${pass} checks passed (${golden.length} golden cases × 2 builds + data-folder contract)`,
);

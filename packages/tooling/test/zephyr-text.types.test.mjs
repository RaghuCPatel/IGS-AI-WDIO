// Type test for scripts/lib/zephyrText.d.ts: the fixture must typecheck (including its
// @ts-expect-error lines), and the declared exports must match the module's runtime exports.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as impl from "../scripts/lib/zephyrText.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const tsc = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

test("the type fixture typechecks (wrong calls are caught by @ts-expect-error)", () => {
  const r = spawnSync(process.execPath, [tsc, "-p", join(here, "types", "tsconfig.json")], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("the .d.ts declares exactly the runtime exports", () => {
  const dts = readFileSync(join(here, "..", "scripts", "lib", "zephyrText.d.ts"), "utf8");
  const declared = [...dts.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(declared, Object.keys(impl).sort());
});

// The iOS device check (readiness review MOB-P2-03): a real XCUITest session through the built
// UICommands. Opt-in, not in `npm test`: `npm run test:device:ios -w @igs/mobile-wdio`,
// with Appium running and IOS_UDID set; nightly on AWS Device Farm (tools/device-farm).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const wdioCli = (() => {
  let dir = path.dirname(createRequire(import.meta.url).resolve("@wdio/cli"));
  while (!fs.existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir);
  return path.join(dir, "bin", "wdio.js");
})();

test("Settings on an iOS device", { timeout: 900_000 }, () => {
  assert.ok(process.env.IOS_UDID, "set IOS_UDID");
  const keep = process.env.DEVICE_RUN_OUT;
  const out = keep ?? fs.mkdtempSync(path.join(os.tmpdir(), "ios-run-"));
  fs.mkdirSync(out, { recursive: true });
  const run = spawnSync(
    process.execPath,
    [wdioCli, "run", path.join(here, "ios-settings", "wdio.conf.mjs")],
    { cwd: out, env: { ...process.env, RUN_ANALYSIS_OUT: out }, encoding: "utf8" },
  );
  if (!keep) fs.rmSync(out, { recursive: true, force: true });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
});

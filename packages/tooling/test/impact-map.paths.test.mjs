// The paths impact-map prints when the folder it runs in and the app path reach the same place
// through different spellings (IGS readiness review WEB-P2-01). On macOS `os.tmpdir()` is under
// `/var`, a link to `/private/var`: the process's working folder is reported resolved while the
// `--app` path keeps the caller's spelling, so every printed path became `../../…/var/folders/…`.
// A junction (Windows) or symlink reproduces it on every OS.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { displayPath } from "../scripts/impact-map/sources.mjs";
import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

const cli = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "scripts",
  "impact-map.mjs",
);
let base;
let real;
let link;

before(() => {
  // Resolved, so `real` is the spelling the CLI's working folder has; `link` is another one.
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "im-paths-")));
  real = path.join(base, "real");
  writeSmallApp(path.join(real, "app"));
  fs.mkdirSync(path.join(base, "other"));
  link = path.join(base, "other", "link");
  fs.symlinkSync(real, link, "junction");
});
after(() => {
  fs.unlinkSync(link); // only the link; rmSync refuses a junction (CW-031)
  fs.rmSync(base, { recursive: true, force: true });
});

test("--app through a link: paths are printed relative to the working folder", () => {
  const r = spawnSync(process.execPath, [cli, "--app", path.join(link, "app"), "--json"], {
    cwd: real,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  assert.equal(r.status, 0, r.stderr);
  const files = [...r.stdout.matchAll(/"file": ?"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(files.length > 0, "the graph has items with a file");
  assert.deepEqual(
    files.filter((f) => f.startsWith("..")),
    [],
  );
  assert.ok(files.some((f) => f.startsWith("app/apps/")));
});

test("displayPath keeps the caller's spelling when it already works, and outside paths", () => {
  const inside = path.join(link, "app", "package.json");
  // Same spelling on both sides: unchanged, not resolved to `real`.
  assert.equal(displayPath(link, inside), "app/package.json");
  // Really outside the folder: still a `../` path.
  assert.equal(displayPath(path.join(real, "app"), path.join(base, "other")), "../../other");
  // A file that is gone (deleted in the diff) resolves through its nearest existing folder.
  assert.equal(displayPath(real, path.join(link, "app", "gone", "x.ts")), "app/gone/x.ts");
});

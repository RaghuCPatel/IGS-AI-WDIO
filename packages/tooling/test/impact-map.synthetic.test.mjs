// Acceptance test for igs-impact-map on a 180-story synthetic app (generated at test time
// into a short temp path): every locator, PO method, BF and shared-package function must reach
// exactly the tests the generator wired it to, and the knowledge checks must find exactly the
// planted conflicts, not-ready tests and manual-only TCs. Also the build-time budget (< 10 s).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { generateSynthetic } from "./fixtures/impact-map/gen-synthetic.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const cli = path.join(here, "..", "scripts", "impact-map.mjs");

let dir;
let truth;
let graph;
let run;
let down;
let byId;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-"));
  const app = path.join(dir, "app");
  truth = generateSynthetic(app, { webCommon: repoRoot, stories: 180 });
  const started = Date.now();
  run = spawnSync(
    process.execPath,
    [cli, "--app", app, "--common", repoRoot, "--json", "--out", path.join(dir, "map.html")],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  run.ms = Date.now() - started;
  assert.equal(run.status, 0, run.stderr);
  graph = JSON.parse(run.stdout);
  byId = new Map(graph.nodes.map((n) => [n.id, n]));
  down = new Map();
  for (const [a, b, k] of graph.edges) {
    if (k === "know-text") continue;
    if (!down.has(a)) down.set(a, []);
    down.get(a).push(b);
  }
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** The MTC-IDs of every test reachable from the given items. */
function testsFrom(ids) {
  const seen = new Set(ids);
  const stack = [...ids];
  while (stack.length) {
    for (const x of down.get(stack.pop()) ?? []) {
      if (!seen.has(x)) {
        seen.add(x);
        stack.push(x);
      }
    }
  }
  return [...seen]
    .filter((x) => !ids.includes(x) && byId.get(x).kind === "test")
    .map((x) => byId.get(x).name)
    .sort();
}

/** Compare every truth entry with the graph; report how many differ, with examples. */
function compare(entries, startOf) {
  const wrong = [];
  for (const [key, want] of Object.entries(entries)) {
    const starts = startOf(key);
    const got = starts.length ? testsFrom(starts) : null;
    if (JSON.stringify(got) !== JSON.stringify(want))
      wrong.push({
        key,
        found: starts.length,
        missing: want.filter((t) => !got?.includes(t)).slice(0, 3),
        extra: (got ?? []).filter((t) => !want.includes(t)).slice(0, 3),
      });
  }
  return wrong;
}

const nodesOf = (kind) => graph.nodes.filter((n) => n.kind === kind);
const fileClass = (n) => path.basename(n.file, ".ts");

// The plan's budget is under 10 s on a developer laptop (measured on the web tool: about 4 s). A
// shared CI runner can be much slower, so the gate only catches a runaway build; the time is
// reported either way.
test("builds the 180-story map (time reported; gate at 60 s)", (t) => {
  const size = fs.statSync(path.join(dir, "map.html")).size;
  const built = /built in ([\d.]+) s/.exec(run.stderr)?.[1];
  t.diagnostic(`build ${built} s (wall ${run.ms} ms), page ${(size / 1e6).toFixed(2)} MB`);
  assert.ok(run.ms < 60_000, `took ${run.ms} ms`);
  assert.ok(size < 5e6, `page is ${size} bytes`);
});

test("locator → tests: exact for every locator", () => {
  const ids = new Map(nodesOf("loc").map((n) => [`${fileClass(n)}.${n.name}`, n.id]));
  const keys = Object.keys(truth.locatorTests);
  assert.ok(keys.length > 900, `only ${keys.length} locators in the truth`);
  assert.deepEqual(
    compare(truth.locatorTests, (k) => (ids.has(k) ? [ids.get(k)] : [])),
    [],
  );
});

test("PO method → tests: exact for every method", () => {
  const ids = new Map(nodesOf("po").map((n) => [`${fileClass(n)}.${n.name}`, n.id]));
  assert.equal(Object.keys(truth.methodTests).length, 1500);
  assert.deepEqual(
    compare(truth.methodTests, (k) => (ids.has(k) ? [ids.get(k)] : [])),
    [],
  );
});

test("BF → tests: exact for every Business Function", () => {
  const ids = new Map(nodesOf("bf").map((n) => [n.name, n.id]));
  assert.equal(Object.keys(truth.bfTests).length, 510);
  assert.deepEqual(
    compare(truth.bfTests, (k) => (ids.has(k) ? [ids.get(k)] : [])),
    [],
  );
});

test("shared-package function → tests: exact for each function the app uses", () => {
  // 5 UICommands, 3 assertions, getUserCredential, and getPlatform (read in every Page Object).
  assert.equal(Object.keys(truth.wcTests).length, 10);
  const wc = nodesOf("wc");
  assert.deepEqual(
    compare(truth.wcTests, (k) => wc.filter((n) => n.name === k).map((n) => n.id)),
    [],
  );
});

test("knowledge: exactly the planted conflicts", () => {
  const found = nodesOf("test")
    .filter((n) => n.conflicts)
    .map((n) => n.name)
    .sort();
  assert.ok(truth.conflicts.length > 5);
  assert.deepEqual(found, truth.conflicts);
});

test("knowledge: exactly the not-ready tests, with the recipes they wait for", () => {
  const found = Object.fromEntries(
    nodesOf("test")
      .filter((n) => n.notready)
      .map((n) => [n.name, [...n.notready].sort()]),
  );
  assert.ok(Object.keys(truth.notReady).length > 20);
  assert.deepEqual(found, truth.notReady);
});

test("knowledge: exactly the manual-only test cases", () => {
  const found = nodesOf("tc")
    .filter((n) => (n.flag ?? "").startsWith("manual only"))
    .map((n) => n.name)
    .sort();
  assert.deepEqual(found, [...truth.manualOnly].sort());
});

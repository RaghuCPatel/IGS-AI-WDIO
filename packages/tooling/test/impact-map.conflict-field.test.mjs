// igs-impact-map knowledge conflicts: a fact is compared only with the field it names. When
// the words right before a quote name a field the app's expected data uses ("status" in
// `statusText`), the quote is compared with that field of the case only, and a case that doesn't
// expect that field gets no conflict. A label that names no known field keeps the old comparison.
// A quote that opens with a lowercase article ("the sample record") names data in prose, not a
// value the app shows, so it is never compared; a real unlabeled value next to it still is.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "..", "scripts", "impact-map.mjs");
const lines = (...l) => `${l.join("\n")}\n`;
let dir;
let graph;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-field-"));
  const app = path.join(dir, "app");
  writeSmallApp(app);
  const X = path.join(app, "apps", "X");
  fs.writeFileSync(
    path.join(X, "data", "certify.json"),
    JSON.stringify({
      scenarios: [
        { id: "ST-1-TC04", expect: { dialogTitle: "Confirm change" } },
        { id: "ST-1-TC05", expect: { statusText: "Active" } },
        { id: "ST-1-TC06", expect: { pageTitle: "Overview" } },
        { id: "ST-1-TC02", expect: { message: "Saved" } },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(X, "test-artifacts", "ST-1", "clarifications.md"),
    lines(
      "# ST-1 · Clarifications",
      "",
      "### CL-01 — A past date can be saved",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **App does** | Screenshot: toggle ON, Status "Expired 2 days ago" in red |',
      '| **Agreed behaviour** | As in "App does" |',
      "| **Evidence** | Screenshot |",
      "| **Effect on testing** | TC04 and TC05 use it |",
      "| **Status** | confirmed |",
      "",
      "### CL-02 — Cases name the data by its state",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      "| **App does** | — |",
      '| **Agreed behaviour** | The cases name the data by its state ("the sample record", "the sample owner") |',
      "| **Evidence** | Owner decision |",
      "| **Effect on testing** | TC06 wording only |",
      "| **Status** | confirmed |",
      "",
      "### CL-03 — Saving shows a notice",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      "| **App does** | — |",
      '| **Agreed behaviour** | Open "the sample record"; after saving the app shows "Record stored" |',
      "| **Evidence** | Screenshot |",
      "| **Effect on testing** | TC02 checks it |",
      "| **Status** | confirmed |",
    ),
  );
  const r = spawnSync(process.execPath, [cli, "--app", app, "--json"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  graph = JSON.parse(r.stdout);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const node = (id) => graph.nodes.find((n) => n.id === id);

test("a fact naming another field is not compared with a case's unrelated expected value", () => {
  assert.equal(node("small-app:fact:ST-1:CL-01").tcRefs.includes("ST-1-TC04"), true);
  assert.equal(node("small-app:test:ST-1-TC04").conflicts, undefined);
});

test("a fact is still compared with the field it names", () => {
  assert.deepEqual(node("small-app:test:ST-1-TC05").conflicts, [
    'ST-1 CL-01 says "Expired 2 days ago"; certify.json expects "Active" (statusText)',
  ]);
});

test("a fact whose label names no known field keeps the old comparison", () => {
  // app-knowledge: 'After login the app shows "Hello there, user"' vs TC01's message.
  assert.deepEqual(node("small-app:test:ST-1-TC01").conflicts, [
    'app-knowledge says "Hello there, user"; login.json expects "Welcome back" (message)',
  ]);
});

test("a prose quote that opens with a lowercase article is not compared", () => {
  assert.equal(node("small-app:fact:ST-1:CL-02").tcRefs.includes("ST-1-TC06"), true);
  assert.equal(node("small-app:test:ST-1-TC06").conflicts, undefined);
  assert.equal(node("small-app:fact:ST-1:CL-02").conflicts, undefined);
});

test("an unlabeled displayed value beside a prose quote still conflicts", () => {
  assert.deepEqual(node("small-app:test:ST-1-TC02").conflicts, [
    'ST-1 CL-03 says "Record stored"; certify.json expects "Saved" (message)',
  ]);
});

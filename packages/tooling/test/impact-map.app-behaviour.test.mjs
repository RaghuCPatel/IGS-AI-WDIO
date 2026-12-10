// igs-impact-map with apps/<App>/app-behaviour.md (process kit 0.25.0): the Product Owners'
// file of behaviour facts. Its table rows are facts like app-knowledge.md §3 rows (headings
// `##`–`####` name the screen, paragraphs and alignment rows are not facts), a quoted value is
// checked against the cited case's expected data, and §3 rows left in app-knowledge.md beside it
// are a convention warning — never for an app that has no app-behaviour.md yet (rule 5).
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
let app;
let graph;

const run = (...args) =>
  spawnSync(process.execPath, [cli, "--app", app, ...args], { cwd: dir, encoding: "utf8" });

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-behaviour-"));
  app = path.join(dir, "app");
  writeSmallApp(app);
  fs.writeFileSync(
    path.join(app, "apps", "X", "app-behaviour.md"),
    lines(
      "# X · How the app behaves",
      "",
      "_Last updated: 2026-11-20 by PO_",
      "",
      "## Overview",
      "",
      "X lets a user sign in and read messages. | Not a table row.",
      "",
      "## Login screen",
      "",
      "| Fact | Status | Source |",
      "| :--- | :----: | -----: |",
      '| After login the greeting says "Hi friend, user" | confirmed | PO, 2026-11-20; ST-1 TC01 |',
      "",
      "### Banner",
      "",
      "| Fact | Status | Source |",
      "| ---- | ------ | ------ |",
      '| After login the banner says "Welcome back" | confirmed | PO, 2026-11-20; ST-1 TC01 |',
    ),
  );
  const r = run("--json");
  assert.equal(r.status, 0, r.stderr);
  graph = JSON.parse(r.stdout);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const facts = () => graph.nodes.filter((n) => n.kind === "fact");

test("app-behaviour.md table rows are facts, under the heading above them", () => {
  const mine = facts().filter((n) => path.basename(n.file ?? "") === "app-behaviour.md");
  assert.deepEqual(mine.map((n) => [n.label, n.line]).sort(), [
    ["Banner: confirmed", 19],
    ["Login screen: confirmed", 13],
  ]);
  assert.equal(
    mine.find((n) => n.line === 13).where,
    "app-behaviour.md · PO, 2026-11-20; ST-1 TC01",
  );
  // The older §3 rows in app-knowledge.md are still read beside it.
  assert.ok(facts().some((n) => n.where?.startsWith("app-knowledge.md §3")));
});

test("a quoted value in app-behaviour.md is checked against the cited case's expected data", () => {
  const tc01 = graph.nodes.find((n) => n.id === "small-app:test:ST-1-TC01");
  assert.ok(
    tc01.conflicts.includes(
      'app-behaviour says "Hi friend, user"; login.json expects "Welcome back" (message)',
    ),
    tc01.conflicts.join("\n"),
  );
  // "Welcome back" matches the expected message: no conflict for that row.
  assert.ok(!tc01.conflicts.some((c) => c.includes('says "Welcome back"')));
});

test("§3 facts left in app-knowledge.md beside app-behaviour.md are a warning, not an error", () => {
  const r = run("--check-conventions");
  assert.match(
    r.stderr,
    /⚠️ +app\/apps\/X\/app-knowledge\.md:\d+ \[behaviour-location\] 3 behaviour fact\(s\) are still in app-knowledge\.md §3 — move them to app-behaviour\.md/,
  );
  // Only the untitled test is an error, as without app-behaviour.md; the fixture's four other
  // warnings are unchanged.
  assert.match(r.stderr, /conventions: 1 error\(s\), 5 warning\(s\)/);
});

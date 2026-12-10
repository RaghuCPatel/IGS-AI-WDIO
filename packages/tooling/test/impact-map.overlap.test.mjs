// igs-impact-map --overlap (existing-coverage check, process kit): a new story's scenarios
// against the existing manual cases of other stories, and the `**Changed by:**` link that makes
// `--affected <later STORY>` list the older cases that story edited.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import {
  caseText,
  changedBy,
  overlap,
  quotes,
  readCases,
  readQueries,
  terms,
} from "../scripts/impact-map/overlap.mjs";
import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "..", "scripts", "impact-map.mjs");
const lines = (...l) => `${l.join("\n")}\n`;
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const run = (...args) =>
  spawnSync(process.execPath, [cli, "--app", app, ...args], { encoding: "utf8" });

/** A manual case in the kit's layout (only the parts the check reads, plus noise it skips). */
const manualCase = (mtc, title, { action, expected, extra = [] }) =>
  lines(
    `# ${mtc} · ${title}`,
    "",
    `**Status:** APPROVED   ·   **App:** \`X\``,
    `**Jira story:** \`${mtc.replace(/-TC\d+$/, "")}\`   ·   **Zephyr key:** \`ST-T${mtc.slice(-2)}\``,
    "**Automation Candidate:** `Yes`",
    ...extra,
    "",
    "## Objective (Gherkin)",
    "",
    "```gherkin",
    `Scenario Outline: ${title}`,
    "  Given the user is on the Sign in page",
    "```",
    "",
    "## Setup notes (environment and automation — not pushed to Zephyr)",
    "",
    "1. Dashboard Testing tab study role environment qa site browser window",
    "",
    "## Steps (Gherkin, detailed)",
    "",
    "### Step 1 — Do it",
    `- **Action:** ${action}`,
    "- **Test Data:** test account",
    `- **Expected Result:** ${expected}`,
    "",
    "## Review / approval log",
    "",
    "| 2026-11-01 | Dashboard Testing tab study role environment | approved | |",
  );

let dir;
let app;
let art;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-overlap-"));
  app = path.join(dir, "app");
  writeSmallApp(app);
  art = path.join(app, "apps", "X", "test-artifacts");
  // ST-1 (automated): TC01 is the login case a later story edits.
  write(
    path.join(art, "ST-1", "test-cases", "ST-1-TC01.md"),
    manualCase(
      "ST-1-TC01",
      "Verify that signing in with a valid email and password shows the welcome banner",
      {
        action: "Sign in with the valid email and password",
        expected: 'The banner "Welcome back" is shown',
        extra: ["**Changed by:** `NEW-9` (EXTENDS: last login time added)"],
      },
    ),
  );
  // ST-7: manual cases only (no story.md, no test) — still part of the corpus.
  write(
    path.join(art, "ST-7", "test-cases", "ST-7-TC01.md"),
    manualCase("ST-7-TC01", "Verify that requesting a password reset sends the reset email", {
      action: "Click the Forgot password link and request the reset email",
      expected: 'The message "Check your inbox" is shown',
    }),
  );
  // NEW-9: the story being planned. Its own case must never be a candidate.
  write(
    path.join(art, "NEW-9", "test-plan.md"),
    lines(
      "# NEW-9 · Test Plan — Login extras",
      "",
      "**Jira story:** `NEW-9`",
      "",
      "| # | Requirement / AC | Scenario (intent) | Source | Type | Priority | Automation Candidate | Preconditions | Data needs (kind) | Manual TC |",
      "| - | ---------------- | ----------------- | ------ | ---- | -------- | --------------------- | -------------- | ----------------- | --------- |",
      '| S1 | AC1 | Signing in with a valid email and password shows the "Welcome back" banner and the last login time | AC | Positive | P1 | Yes | | Expected result: "Welcome back" | |',
      "| S2 | AC2 | Requesting a password reset sends the reset email with the inbox message | AC | Positive | P1 | Yes | | | |",
      "| S3 | AC3 | Choosing a language from the profile dropdown switches every label to Spanish | AC | Positive | P2 | Yes | | | |",
    ),
  );
  write(
    path.join(art, "NEW-9", "test-cases", "NEW-9-TC01.md"),
    manualCase(
      "NEW-9-TC01",
      "Verify that choosing a language from the profile dropdown switches every label to Spanish",
      {
        action: "Choose Spanish from the profile dropdown",
        expected: "Every label is in Spanish",
      },
    ),
  );
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("terms: stop words out, light stemming joins word forms", () => {
  assert.deepEqual(terms("The user is logged out"), ["logg", "out"]);
  assert.deepEqual(terms("logging collapsed panels"), ["logg", "collaps", "panel"]);
  assert.ok(!terms("Verify that the page is shown").length);
});

test("quotes: straight and curly, lower-cased, placeholders dropped", () => {
  assert.deepEqual(quotes('Shows "Welcome back" and “Check your inbox” not "<name>"'), [
    "welcome back",
    "check your inbox",
  ]);
});

test("caseText: title, objective, actions and expected results — not setup notes or logs", () => {
  const body = fs.readFileSync(path.join(art, "ST-1", "test-cases", "ST-1-TC01.md"), "utf8");
  const { title, text } = caseText(body.replace(/\r\n/g, "\n"));
  assert.match(title, /^Verify that signing in/);
  assert.match(text, /Welcome back/);
  assert.doesNotMatch(text, /Dashboard Testing tab/);
});

test("changedBy reads the story keys of the Changed by line", () => {
  assert.deepEqual(changedBy("**Changed by:** `NEW-9`, `NEW-12` (EXTENDS)"), ["NEW-9", "NEW-12"]);
  assert.deepEqual(changedBy("no such line"), []);
});

test("readCases includes stories with manual cases only", () => {
  const ids = readCases(app, ["X"]).map((c) => c.mtc);
  assert.ok(ids.includes("ST-7-TC01"), ids.join(", "));
  assert.ok(ids.includes("ST-1-TC01"));
});

test("readQueries: a plan's matrix rows, a case file, a story folder", () => {
  const plan = readQueries(path.join(art, "NEW-9", "test-plan.md"));
  assert.equal(plan.story, "NEW-9");
  assert.deepEqual(
    plan.scenarios.map((s) => s.ref),
    ["S1", "S2", "S3"],
  );
  const one = readQueries(path.join(art, "NEW-9", "test-cases", "NEW-9-TC01.md"));
  assert.equal(one.story, "NEW-9");
  assert.deepEqual(
    one.scenarios.map((s) => s.ref),
    ["NEW-9-TC01"],
  );
  const folder = readQueries(path.join(art, "NEW-9"));
  assert.equal(folder.story, "NEW-9");
  assert.deepEqual(
    folder.scenarios.map((s) => s.ref),
    ["NEW-9-TC01"],
  );
  assert.throws(() => readQueries(path.join(art, "nope.md")), /does not exist/);
});

test("overlap ranks the restated case first and never lists the story's own cases", () => {
  const res = overlap(readCases(app, ["X"]), readQueries(path.join(art, "NEW-9", "test-plan.md")));
  const top = (ref) => res.find((r) => r.ref === ref).candidates[0];
  assert.equal(top("S1").mtc, "ST-1-TC01");
  assert.deepEqual(top("S1").sharedQuotes, ["welcome back"]);
  assert.equal(top("S2").mtc, "ST-7-TC01");
  for (const r of res) assert.ok(r.candidates.every((c) => c.story !== "NEW-9"));
  assert.ok(res.find((r) => r.ref === "S3").candidates.every((c) => c.score < 0.5));
});

test("CLI --overlap --json: candidates with the automated test, Zephyr key and strength", () => {
  const r = run("--overlap", path.join(art, "NEW-9", "test-plan.md"), "--json");
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  assert.equal(a.story, "NEW-9");
  assert.match(a.note, /not verdicts/);
  const c = a.scenarios[0].candidates[0];
  assert.equal(c.mtc, "ST-1-TC01");
  assert.equal(c.zephyrKey, "ST-T01");
  assert.ok(c.automated?.file.endsWith(".spec.ts"), JSON.stringify(c.automated));
  assert.ok(["strong", "possible"].includes(c.strength));
  assert.deepEqual(c.changedBy, ["NEW-9"]);
  const manualOnly = a.scenarios[1].candidates.find((x) => x.mtc === "ST-7-TC01");
  assert.equal(manualOnly.automated, null);
});

test("CLI --overlap: text output, and usage errors exit 2", () => {
  const r = run("--overlap", path.join(art, "NEW-9", "test-plan.md"));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /S1: .*\n {2}\d\.\d\d (strong|possible) +ST-1-TC01/);
  assert.equal(run("--overlap", path.join(art, "missing.md")).status, 2);
  assert.equal(
    run("--overlap", path.join(art, "NEW-9", "test-plan.md"), "--affected", "ST-1").status,
    2,
  );
});

test("Changed by: --affected <later story> lists the edited case and its test", () => {
  const r = run("--affected", "NEW-9", "--json");
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(r.stdout);
  assert.ok(a.manualTestCases.includes("ST-1-TC01"), JSON.stringify(a.manualTestCases));
  assert.ok(
    a.tests.some((t) => t.id === "ST-1-TC01"),
    JSON.stringify(a.tests),
  );
});

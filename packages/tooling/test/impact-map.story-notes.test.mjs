// igs-impact-map with story knowledge in the story folders (process kit 0.9.0): a story's
// notes in test-artifacts/<STORY>/story-notes.md (winning over an older app-knowledge.md §1
// block), "Needed by: all", PRE-## cited by a story's notes or a manual case, and CL-## entries
// that quote app text for a test case. Plus the fetcher's story-notes renderer.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

import {
  renderStoryNotes,
  splitAcceptanceCriteria,
  writeStoryNotes,
} from "../scripts/lib/story-notes.mjs";
import { writeSmallApp } from "./fixtures/impact-map/small-app.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "..", "scripts", "impact-map.mjs");
const template = fs.readFileSync(
  path.join(
    here,
    "..",
    "..",
    "process-kit",
    "kit",
    "files",
    "templates",
    "story-notes.md.template",
  ),
  "utf8",
);
const lines = (...l) => `${l.join("\n")}\n`;
let dir;
let app;
let graph;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-notes-"));
  app = path.join(dir, "app");
  writeSmallApp(app);
  const X = path.join(app, "apps", "X");
  const art = path.join(X, "test-artifacts");

  // ST-2: notes in its own folder (one observed difference, one open question, a placeholder
  // question row that doesn't count), citing PRE-03. An older §1 block for ST-2 loses to it.
  fs.mkdirSync(path.join(art, "ST-2"), { recursive: true });
  fs.writeFileSync(
    path.join(art, "ST-2", "story-notes.md"),
    lines(
      "# ST-2 · Story notes",
      "",
      "**Story:** More checks · **Jira copy:** `ST-2.md` (fetched 2026-10-15)",
      "**Notes status:** filled by Tester, 2026-10-15",
      "",
      "## Story vs app",
      "",
      "| # | AC | Story says (Jira) | Changed to / app does | Status | Confirmed by | → CL |",
      "| - | -- | - | - | - | - | - |",
      "| 1 | AC1 | Shows a list | Shows a grid | observed | — | |",
      "| 2 | AC2 | Saves | | | | |",
      "",
      "## Preconditions and setup",
      "",
      "| # | What must be in place | Set up in | Who | How to check | Recipe |",
      "| - | - | - | - | - | - |",
      "| 1 | A mailbox | Admin | QA | — | PRE-03 |",
      "",
      "## Open questions",
      "",
      "| # | Question | Asked | Answer | → CL |",
      "| - | - | - | - | - |",
      "| 1 | Which mailbox? | PO, 2026-10-15 | | |",
      "| 2 | <question> | <PO, Teams, date> | | |",
      "",
      "## Other notes",
      "",
      "- none",
    ),
  );

  // ST-1: CL-01 quotes app text for TC01 (conflicts with its expected data); CL-02 quotes text
  // but names no test case (not a fact); CL-03 is "as in App does" and matches TC01's data.
  fs.writeFileSync(
    path.join(art, "ST-1", "clarifications.md"),
    lines(
      "# ST-1 · Clarifications",
      "",
      "### CL-01 — Banner",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **App does** | The banner says "Good morning, user" |',
      '| **Agreed behaviour** | The banner says "Good morning, user" |',
      "| **Evidence** | TC01 live run (see CL-03) |",
      "| **Status** | confirmed |",
      "",
      "### CL-02 — Footer",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **Agreed behaviour** | The footer says "Copyright notice" |',
      "| **Status** | confirmed |",
      "",
      "### CL-03 — Title",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **App does** | The page title is "Sign In" |',
      "| **Agreed behaviour** | As in App does |",
      "| **Evidence** | ST-1 TC01 |",
      "| **Status** | confirmed |",
      "",
      // Another story's key before the TC (a PR, a related story) must not move the TC there.
      "### CL-04 — Mailbox",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **App does** | The page says "Mailbox ready now" |',
      "| **Agreed behaviour** | — |",
      "| **Evidence** | PR-123 merged |",
      "| **Effect on testing** | TC02 asserts it |",
      "| **Status** | confirmed |",
      "",
      "### CL-05 — Elsewhere",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **Agreed behaviour** | The other app says "Somewhere else" |',
      "| **Evidence** | ST-9 TC01 |",
      "| **Status** | confirmed |",
    ),
  );

  // ST-1: a notes file nobody has filled yet (as a fresh fetch writes it) — the §1 block wins.
  fs.writeFileSync(
    path.join(art, "ST-1", "story-notes.md"),
    lines(
      "# ST-1 · Story notes",
      "",
      "**Story:** Login · **Jira copy:** `ST-1.md` (fetched 2026-10-15)",
      "**Notes status:** not filled yet",
    ),
  );

  // ST-3 has Zephyr-style case IDs (T2113 flat, TC001 in test-cases/): its notes cite PRE-07;
  // CL-01 names T2113 (its own case), CL-02 names T9999 (not one of its cases).
  fs.writeFileSync(
    path.join(art, "ST-3", "story-notes.md"),
    lines(
      "# ST-3 · Story notes",
      "",
      "**Notes status:** filled by Tester, 2026-10-16",
      "",
      "## Preconditions and setup",
      "",
      "| # | What must be in place | Set up in | Who | How to check | Recipe |",
      "| - | - | - | - | - | - |",
      "| 1 | A form template | Admin | QA | — | PRE-07 |",
    ),
  );
  fs.writeFileSync(
    path.join(art, "ST-3", "clarifications.md"),
    lines(
      "# ST-3 · Clarifications",
      "",
      "### CL-01 — Form title",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **Agreed behaviour** | The form says "Fill in the form" |',
      "| **Evidence** | T2113 live run |",
      "| **Status** | confirmed |",
      "",
      "### CL-02 — Other case",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      '| **Agreed behaviour** | The form says "Somewhere else" |',
      "| **Evidence** | T9999 live run |",
      "| **Status** | confirmed |",
    ),
  );

  // ST-1-TC05's manual case cites PRE-05 in its preconditions.
  const tc05 = path.join(art, "ST-1", "ST-1-TC05.md");
  fs.appendFileSync(tc05, "\n**Preconditions:** a mailbox (set up by: QA — PRE-05)\n");

  const ak = path.join(X, "app-knowledge.md");
  fs.writeFileSync(
    ak,
    fs
      .readFileSync(ak, "utf8")
      .replace(
        "## 2. Shared preconditions (setup recipes)",
        lines(
          "### ST-2 — Old notes",
          "",
          "| # | AC / part | Story says | App does | Status | Confirmed by | → CL |",
          "| - | - | - | - | - | - | - |",
          "| 1 | AC1 | a | b | question | — | |",
          "",
          "## 2. Shared preconditions (setup recipes)",
        ),
      )
      .replace(
        "## 3. How the app behaves",
        lines(
          "### PRE-03 — Mailbox for ST-2",
          "",
          "| Field | Value |",
          "| ----- | ----- |",
          "| **Needed by** | |",
          "| **Status** | question |",
          "",
          "### PRE-04 — Role accounts",
          "",
          "| Field | Value |",
          "| ----- | ----- |",
          "| **Needed by** | `all` |",
          "| **Status** | confirmed |",
          "",
          "### PRE-05 — Mailbox for one case",
          "",
          "| Field | Value |",
          "| ----- | ----- |",
          "| **Needed by** | — |",
          "| **Status** | question |",
          "",
          "### PRE-06 — Not ready anywhere",
          "",
          "| Field | Value |",
          "| ----- | ----- |",
          "| **Needed by** | all |",
          "| **Status** | question |",
          "",
          "### PRE-07 — Form template for ST-3",
          "",
          "| Field | Value |",
          "| ----- | ----- |",
          "| **Needed by** | |",
          "| **Status** | question |",
          "",
          "## 3. How the app behaves",
        ),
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

test("a story's notes are read from its folder, and win over an older §1 block", () => {
  const notes = node("small-app:know:story:ST-2");
  assert.equal(path.basename(notes.file), "story-notes.md");
  assert.equal(notes.where, "ST-2/story-notes.md");
  assert.equal(notes.sub, "1 story-vs-app difference(s), 1 open question(s)");
  assert.equal(notes.flag, "1 open question(s)");
  // ST-1's story-notes.md is still "not filled yet" (a fresh fetch): its §1 block wins, so its
  // open question stays on the map.
  const st1 = node("small-app:know:story:ST-1");
  assert.equal(st1.where, "app-knowledge.md §1");
  assert.equal(st1.flag, "1 open question(s)");
});

test('"Needed by: all" with status question makes every test not ready', () => {
  for (const id of ["ST-1-TC01", "ST-2-TC04"]) {
    assert.ok(node(`small-app:test:${id}`).notready.includes("PRE-06"), id);
  }
});

test("a CL-## entry's test cases come from Evidence / Effect on testing, for its own story only", () => {
  // "PR-123 merged" then "TC02" — the PR key doesn't move TC02 to another story.
  assert.deepEqual(node("small-app:fact:ST-1:CL-04").tcRefs, ["ST-1-TC02"]);
  // "ST-9 TC01" names another story's case: not this entry's, so no fact.
  assert.equal(node("small-app:fact:ST-1:CL-05"), undefined);
});

test("a recipe the story's notes cite is needed by that story's tests only", () => {
  assert.ok(node("small-app:test:ST-2-TC01").notready.includes("PRE-03"));
  assert.ok(node("small-app:test:ST-2-TC06").notready.includes("PRE-03"));
  assert.ok(!(node("small-app:test:ST-1-TC01").notready ?? []).includes("PRE-03"));
});

test("Zephyr-style case IDs: a story's notes reach the tests of the cases in its folder", () => {
  // T2113 and TC001 carry no story key; they are ST-3's because their case files are there.
  for (const id of ["T2113", "TC001"]) {
    assert.ok(node(`small-app:test:${id}`).notready.includes("PRE-07"), id);
  }
  assert.ok(!(node("small-app:test:ST-1-TC01").notready ?? []).includes("PRE-07"));
});

test("Zephyr-style case IDs: a CL-## entry names one only when it is the story's own case", () => {
  assert.deepEqual(node("small-app:fact:ST-3:CL-01").tcRefs, ["T2113"]);
  assert.equal(node("small-app:fact:ST-3:CL-02"), undefined, "T9999 is not one of ST-3's cases");
});

test("a recipe a manual case cites is needed by that case's test only", () => {
  assert.ok(node("small-app:test:ST-1-TC05").notready.includes("PRE-05"));
  assert.ok(!(node("small-app:test:ST-1-TC04").notready ?? []).includes("PRE-05"));
});

test('"Needed by: all" links the recipe to every test, counted (not free text)', () => {
  for (const id of ["ST-1-TC01", "ST-1-TC02", "ST-2-TC03"]) {
    assert.ok(node(`small-app:test:${id}`).needs.includes("PRE-04"), id);
  }
  assert.match(node("small-app:pre:PRE-04").sub, /needed by: all tests/);
  const r = spawnSync(process.execPath, [cli, "--app", app, "--check-conventions"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.doesNotMatch(r.stderr, /PRE-0[345] "Needed by"/);
});

test("a CL-## entry quoting app text for a test case is checked against its expected data", () => {
  // Story folders are read before app-knowledge.md, so the CL conflict comes first.
  assert.deepEqual(node("small-app:test:ST-1-TC01").conflicts, [
    'ST-1 CL-01 says "Good morning, user"; login.json expects "Welcome back" (message)',
    'app-knowledge says "Hello there, user"; login.json expects "Welcome back" (message)',
  ]);
  assert.equal(node("small-app:fact:ST-1:CL-02"), undefined, "names no test case");
  assert.ok(node("small-app:fact:ST-1:CL-03"), "names TC01, matches its pageTitle: no conflict");
});

test("story-notes renderer: one row per acceptance criterion, summarised by its THEN line", () => {
  const ac = lines(
    "**Acceptance Criteria 1:**",
    "",
    "GIVEN a user",
    "",
    "WHEN they log in",
    "",
    "THEN the **Dashboard** shows | its tiles",
    "",
    "**Acceptance Criteria 2:**",
    "",
    "The page has a logo",
  );
  assert.deepEqual(splitAcceptanceCriteria(ac), [
    { n: "1", summary: "THEN the Dashboard shows \\| its tiles" },
    { n: "2", summary: "The page has a logo" },
  ]);
  const notes = renderStoryNotes(template, {
    key: "ST-9",
    title: "Login",
    acMarkdown: ac,
    fetchedOn: "2026-10-15",
  });
  assert.match(notes, /^# ST-9 · Story notes$/m);
  assert.match(
    notes,
    /^\*\*Story:\*\* Login · \*\*Jira copy:\*\* `ST-9\.md` \(fetched 2026-10-15\)$/m,
  );
  assert.match(notes, /^\| 1 \| AC1 \| THEN the Dashboard shows \\\| its tiles \|/m);
  assert.match(notes, /^\| 2 \| AC2 \| The page has a logo \|/m);
  assert.doesNotMatch(notes, /<n>|<JIRA-KEY>|<story title>|<fetched date>/);
  assert.match(notes, /^\*\*Notes status:\*\* not filled yet$/m);
});

test("story-notes renderer: no acceptance criteria → one row pointing at the Jira copy", () => {
  const notes = renderStoryNotes(template, {
    key: "ST-9",
    title: "Login",
    acMarkdown: "",
    fetchedOn: "2026-10-15",
  });
  assert.match(notes, /^\| 1 \| — \| No acceptance criteria found in Jira: see ST-9\.md \|/m);
});

test("story-notes renderer: other AC heading styles", () => {
  const ac = lines(
    "### Acceptance Criteria 1",
    "THEN one",
    "**AC2** Then two",
    "**Acceptance Criteria 3: Login**",
    "Acceptance Criteria 4 - Logout",
    "AC 5:",
    "Five",
  );
  assert.deepEqual(splitAcceptanceCriteria(ac), [
    { n: "1", summary: "THEN one" },
    { n: "2", summary: "Then two" },
    { n: "3", summary: "Login" },
    { n: "4", summary: "Logout" },
    { n: "5", summary: "Five" },
  ]);
});

test("story-notes renderer: `$` sequences and pipes are copied as they are", () => {
  const notes = renderStoryNotes(template, {
    key: "ST-9",
    title: "Cost $& total $$ | $` end",
    acMarkdown: lines("**Acceptance Criteria 1:**", "THEN pay $$5 and $& and $`"),
    fetchedOn: "2026-10-15",
  });
  assert.match(notes, /^\*\*Story:\*\* Cost \$& total \$\$ \\\| \$` end · /m);
  assert.match(notes, /^\| 1 \| AC1 \| THEN pay \$\$5 and \$& and \$` \|/m);
  assert.equal(notes.match(/^# ST-9 · Story notes$/gm).length, 1, "no text injected");
});

test("writeStoryNotes: written once, never overwritten, skipped without a template or AC", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  const tpl = path.join(d, "story-notes.md.template");
  fs.writeFileSync(tpl, template);
  const story = { key: "ST-9", title: "Login", acMarkdown: "", fetchedOn: "2026-10-15" };
  const file = path.join(d, "story-notes.md");
  try {
    assert.equal(writeStoryNotes(d, path.join(d, "missing.template"), story), "no-template");
    assert.equal(writeStoryNotes(d, tpl, { ...story, acMarkdown: null }), "ac-fetch-failed");
    assert.equal(fs.existsSync(file), false, "a failed AC fetch writes nothing");
    assert.equal(writeStoryNotes(d, tpl, story), "written");
    fs.writeFileSync(file, "people's notes");
    assert.equal(writeStoryNotes(d, tpl, story), "exists");
    assert.equal(fs.readFileSync(file, "utf8"), "people's notes");
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

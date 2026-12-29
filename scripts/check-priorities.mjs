#!/usr/bin/env node
// One priority per test (IGS review AR-165, AR165-014). A test's priority lives in four places:
// its manual case file (`**Priority:** P<n>`, the source: the plan and the reviewed case set it,
// and push-to-zephyr sends it to Zephyr), the `@P<n>` tag in its it() title (carried verbatim from
// the case), and the `priority` column of test-suites.json (written from the tag by suites:sync).
//
//   node scripts/check-priorities.mjs   (npm run check:priorities, a PR check)
//
// For every test with a case ID in its title ([<MTC-ID>]), it fails when the title's @P<n> tag
// differs from the case file's Priority, when the title has no @P<n> tag while the case file names
// one, or when test-suites.json's priority for that test differs from the tag (fix: change the
// tag, then `npm run suites:sync`). Zephyr is not read here: it is written from the case file by
// push-to-zephyr, so it can only differ if someone edits Zephyr by hand.
//
// Repo-owned on purpose: the audit/ gate is a kit file shared by every app repo (sync-kit).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "--", "apps"],
  {
    cwd: root,
    encoding: "utf8",
  },
)
  .split("\n")
  .filter(Boolean);

// The case files: <MTC-ID>.md under apps/<App>/test-artifacts/<STORY>/test-cases/.
const caseFiles = new Map();
for (const f of files) {
  const m = /\/test-artifacts\/[^/]+\/test-cases\/([A-Z][A-Z0-9]*-\d+-TC\d+)\.md$/.exec(f);
  if (m) caseFiles.set(m[1], f);
}
const casePriority = (caseId) => {
  const f = caseFiles.get(caseId);
  if (!f) return null;
  const m = /^\*\*Priority:\*\*\s*`?(P\d)\b/m.exec(fs.readFileSync(path.join(root, f), "utf8"));
  return m ? { file: f, priority: m[1] } : { file: f, priority: null };
};

// The tests: it("…[<MTC-ID>]: … @P<n> …") in the specs (string, template or single-quoted title).
const tests = [];
for (const f of files.filter((x) => /\/test\/specs\/.*\.spec\.ts$/.test(x))) {
  const text = fs.readFileSync(path.join(root, f), "utf8");
  const re = /\bit(?:\.only)?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
  for (const m of text.matchAll(re)) {
    const title = m[2];
    const id = /\[([A-Z][A-Z0-9]*-\d+-TC\d+)\]/.exec(title)?.[1];
    if (!id) continue;
    const tags = [...title.matchAll(/(?:^|\s)@(P\d)\b/g)].map((t) => t[1]);
    const line = text.slice(0, m.index).split("\n").length;
    tests.push({ id, tags, where: `${f}:${line}` });
  }
}

// test-suites.json rows, by case ID.
const suites = JSON.parse(fs.readFileSync(path.join(root, "test-suites.json"), "utf8"));
const rows = new Map((suites.tests ?? []).map((r) => [r.caseId, r]));

const problems = [];
let compared = 0;
for (const t of tests) {
  const source = casePriority(t.id);
  const tag = t.tags[0] ?? null;
  if (t.tags.length > 1)
    problems.push(
      `${t.where}: ${t.id} has ${t.tags.length} priority tags (${t.tags.map((x) => `@${x}`).join(" ")}); keep one`,
    );
  if (source?.priority) {
    compared++;
    if (!tag)
      problems.push(
        `${t.where}: ${t.id} has no @P<n> tag; its case file says ${source.priority} (${source.file})`,
      );
    else if (tag !== source.priority)
      problems.push(
        `${t.where}: ${t.id} is tagged @${tag}; its case file says ${source.priority} (${source.file}): change the tag, then npm run suites:sync`,
      );
  }
  const row = rows.get(t.id);
  if (row && tag && row.priority !== tag)
    problems.push(
      `test-suites.json: ${t.id} has priority "${row.priority}"; its title says @${tag}: npm run suites:sync`,
    );
}

if (problems.length) {
  process.stderr.write(
    "❌ A test's priority disagrees between its case file, its title and test-suites.json:\n",
  );
  for (const p of problems) process.stderr.write(`   ${p}\n`);
  process.exit(1);
}
process.stdout.write(
  `✅ check-priorities: ${tests.length} tests; ${compared} checked against their case file, title tag and test-suites.json agree\n`,
);

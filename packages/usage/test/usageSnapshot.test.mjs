// Usage snapshots: one person's usage on one story written into the story's folder
// (`snapshot`), summed across people (`story-total`), taken automatically from the branch and
// staged (`--from-branch --stage`), and the pre-commit step (`install-hook`). Runs against the
// built package (CJS + ESM) and the CLI. Run after `npm run build`.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { cjs, esm, tmpDir, makeLog, baseRecord, sliceLog } from "./usageSnapshotFixtures.mjs";

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: a snapshot holds one person's records on one story only`, () => {
    const log = makeLog();
    const snap = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    assert.equal(snap.schema, 1);
    assert.equal(snap.story, "P-1");
    assert.equal(snap.user, "ann@x.com");
    assert.equal(snap.totals.calls, 2); // not Bob's, not P-10's, not main's
    assert.equal(snap.totals.cost, 2);
    assert.equal(snap.active_ms, 120000);
    assert.deepEqual(snap.branches, ["story/P-1-a", "story/P-1-b"]);
    assert.deepEqual(Object.keys(snap.by_operation).sort(), ["(no skill)", "plan-manual-tests"]);
    assert.equal(u.buildUsageSnapshot({ story: "P-1", user: "nobody@x.com", logFile: log }), null);
    assert.equal(u.buildUsageSnapshot({ story: "P-2", user: "ann@x.com", logFile: log }), null);
  });

  test(`${name}: writing is created, then unchanged, then updated; the file is named after the person`, () => {
    const log = makeLog();
    const dir = tmpDir();
    const snap = u.buildUsageSnapshot({ story: "P-1", user: "Bob@X.com", logFile: log });
    const first = u.writeUsageSnapshot(dir, snap);
    assert.equal(first.status, "created");
    assert.equal(path.relative(dir, first.file), path.join("usage", "bob@x.com.json"));
    const again = u.writeUsageSnapshot(dir, { ...snap, generated_at: "2030-01-01T00:00:00.000Z" });
    assert.equal(again.status, "unchanged"); // only the timestamp differs
    assert.equal(JSON.parse(fs.readFileSync(first.file, "utf8")).generated_at, snap.generated_at);
    const changed = { ...snap, totals: { ...snap.totals, cost: 9 } };
    assert.equal(u.writeUsageSnapshot(dir, changed).status, "updated");
    assert.equal(JSON.parse(fs.readFileSync(first.file, "utf8")).totals.cost, 9);
    assert.deepEqual(fs.readdirSync(path.join(dir, "usage")), ["bob@x.com.json"]); // no temp files
  });

  test(`${name}: a person's name can't escape the usage folder`, () => {
    assert.equal(path.basename(u.snapshotFileName("../../evil")), u.snapshotFileName("../../evil"));
    assert.ok(!u.snapshotFileName("a/b\\c").includes("/"));
    assert.ok(!u.snapshotFileName("a/b\\c").includes("\\"));
    assert.ok(!u.snapshotFileName(".hidden").startsWith("."));
    assert.throws(() => u.snapshotFileName("  "), /person/);
  });

  test(`${name}: the story total sums every person and skips what isn't a snapshot of the story`, () => {
    const log = makeLog();
    const dir = tmpDir();
    for (const user of ["ann@x.com", "Bob@X.com"]) {
      u.writeUsageSnapshot(dir, u.buildUsageSnapshot({ story: "P-1", user, logFile: log }));
    }
    const usage = path.join(dir, "usage");
    fs.writeFileSync(path.join(usage, "corrupt.json"), "{ nope");
    fs.writeFileSync(
      path.join(usage, "other.json"),
      JSON.stringify({ schema: 1, story: "P-9", user: "z@x.com", totals: {} }),
    );
    fs.writeFileSync(path.join(usage, "notes.txt"), "ignored");
    const total = u.totalStoryUsage(dir, "P-1");
    assert.equal(total.people, 2);
    assert.equal(total.totals.cost, 4); // 1.5 + 0.5 + 2
    assert.equal(total.totals.calls, 3);
    assert.equal(total.active_ms, 180000);
    assert.equal(total.first_ts, "2026-10-01T10:00:00.000Z");
    assert.equal(total.last_ts, "2026-10-03T10:00:00.000Z");
    assert.equal(total.by_user["ann@x.com"].cost, 2);
    assert.equal(total.by_user["Bob@X.com"].cost, 2);
    assert.equal(total.by_operation["plan-manual-tests"].cost, 3.5);
    assert.deepEqual(total.skipped.map((s) => s.file).sort(), ["corrupt.json", "other.json"]);
    assert.equal(u.totalStoryUsage(tmpDir(), "P-1").people, 0); // no usage folder yet
  });

  test(`${name}: a story branch with another prefix (capture/<KEY>-…) is the story's`, () => {
    const log = makeLog(); // + one record on capture/P-1-x
    fs.appendFileSync(
      log,
      JSON.stringify({
        ...baseRecord,
        operation: "o",
        branch: "capture/P-1-x",
        user: "ann@x.com",
        ts: "2026-10-06T10:00:00.000Z",
      }) + "\n",
    );
    const snap = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    assert.equal(snap.totals.calls, 3);
    assert.deepEqual(snap.branches, ["capture/P-1-x", "story/P-1-a", "story/P-1-b"]);
    assert.equal(snap.last_ts, "2026-10-06T10:00:00.000Z");
    assert.equal(snap.part, undefined);
  });

  test(`${name}: a part takes chosen sessions / branches / dates, never the story's own branches`, () => {
    const log = sliceLog();
    // The branch snapshot: only the story's branches (s1 on capture/P-1-x).
    const branchSnap = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    assert.equal(branchSnap.totals.calls, 1);
    // Session s2 (run from another folder, on main) inside the window: one record.
    const slice = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      sessions: ["s1", "s2"],
      since: "2026-11-17",
      until: "2026-11-18",
      part: "coordination",
    });
    assert.equal(slice.part, "coordination");
    assert.equal(slice.totals.calls, 1, "s1's story-branch record is the branch snapshot's");
    assert.equal(slice.totals.cost, 2);
    assert.deepEqual(slice.branches, ["main"]);
    assert.equal(slice.first_ts, "2026-11-17T10:00:00.000Z");
    // Without a window every branch of the chosen sessions counts (still not the story's).
    const all = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      sessions: ["s2"],
      part: "x",
    });
    assert.equal(all.totals.calls, 2);
    // A branch choice instead of sessions.
    const byBranch = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      branchName: "main",
      part: "x",
    });
    assert.equal(byBranch.totals.calls, 3); // s2 ×2 + s3
    // A date-only part: every branch in the window except the story's own.
    const byDate = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      since: "2026-11-17",
      until: "2026-11-17",
      part: "d",
    });
    assert.ok(byDate, "a date-only part finds the main records");
    assert.equal(byDate.totals.calls, 2); // s2 + s3 on main that day, not s1 on capture/P-1-x
    assert.equal(byDate.totals.cost, 10);
    assert.deepEqual(byDate.branches, ["main"]);
    // Nothing chosen: null.
    assert.equal(
      u.buildUsageSnapshot({
        story: "P-1",
        user: "ann@x.com",
        logFile: log,
        sessions: [],
        part: "x",
      }),
      null,
    );
    assert.throws(
      () =>
        u.buildUsageSnapshot({
          story: "P-1",
          user: "ann@x.com",
          logFile: log,
          branch: "a",
          branchName: "b",
        }),
      /branch name on its own/,
    );
  });

  test(`${name}: a part is its own file; the story total adds it to the person`, () => {
    const log = sliceLog();
    const dir = tmpDir();
    const main = u.buildUsageSnapshot({ story: "P-1", user: "ann@x.com", logFile: log });
    const slice = u.buildUsageSnapshot({
      story: "P-1",
      user: "ann@x.com",
      logFile: log,
      sessions: ["s2"],
      since: "2026-11-17",
      until: "2026-11-18",
      part: "Coordination",
    });
    assert.equal(u.writeUsageSnapshot(dir, main).status, "created");
    const w = u.writeUsageSnapshot(dir, slice);
    assert.equal(path.basename(w.file), "ann@x.com~coordination.json");
    assert.equal(u.usageSnapshotPath(dir, slice), w.file);
    // Rewriting the branch snapshot leaves the part alone.
    assert.equal(
      u.writeUsageSnapshot(dir, { ...main, totals: { ...main.totals, cost: 7 } }).status,
      "updated",
    );
    assert.equal(JSON.parse(fs.readFileSync(w.file, "utf8")).totals.cost, 2);
    // A second copy of the same part is skipped, not counted twice.
    fs.copyFileSync(w.file, path.join(dir, "usage", "zz-copy.json"));
    const total = u.totalStoryUsage(dir, "P-1");
    assert.equal(total.people, 1);
    assert.equal(total.totals.cost, 9); // 7 + 2
    assert.equal(total.by_user["ann@x.com"].cost, 9);
    assert.equal(total.active_ms_by_user["ann@x.com"], main.active_ms + slice.active_ms);
    assert.deepEqual(
      total.skipped.map((s) => s.file),
      ["zz-copy.json"],
    );
    assert.equal(u.snapshotFileName("Ann@X.com", "../x"), "ann@x.com~__x.json"); // can't escape
    assert.throws(() => u.snapshotFileName("ann@x.com", " "), /part/);
    // A cleaned person name never holds "~", so a part file can't be another person's file.
    assert.notEqual(u.snapshotFileName("ann", "x"), u.snapshotFileName("ann_x"));
    assert.notEqual(u.snapshotFileName("ann", "x"), u.snapshotFileName("ann~x"));
    assert.equal(u.snapshotFileName("ann~x"), "ann_x.json");
  });

  test(`${name}: the story folder is found under apps/*/test-artifacts; two apps is an error`, () => {
    const root = tmpDir();
    assert.equal(u.findStoryDir(root, "P-1"), null);
    fs.mkdirSync(path.join(root, "apps", "A", "test-artifacts", "P-1"), { recursive: true });
    assert.equal(
      u.findStoryDir(root, "P-1"),
      path.join(root, "apps", "A", "test-artifacts", "P-1"),
    );
    fs.mkdirSync(path.join(root, "apps", "B", "test-artifacts", "P-1"), { recursive: true });
    assert.throws(() => u.findStoryDir(root, "P-1"), /more than one app/);
  });
}

// igs-impact-map --changed <ref> (tooling 0.7.0, web parity M7): the items a branch's diff
// touches (merge base of <ref> and HEAD, working tree included) and the tests they reach — the
// same tests --affected gives for each item. A locator's lines are its platform entries, so a
// changed `android:` entry names that key only. With --changed, one ID on two items (a `// EI#`
// tag, a Page.key, a Page Object name) is an error when the diff touches either; a warning
// without it. The small app is made a git repo here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { parseDiff, unquoteC } from "../scripts/impact-map/changes.mjs";

import { app, po, git, run, edit, changed, affectedTests, LOGIN } from "./changedRepo.mjs";

test("a committed body edit names the method (modified) and the same tests as --affected", () => {
  git("switch", "-q", "-c", "feat");
  edit(
    po,
    "    await UI.genericClick($(this.L.submit));\n",
    "    await UI.genericClick($(this.L.submit));\n    void 0;\n",
  );
  git("commit", "-q", "-am", "edit");
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind, c.file]),
    [["modified", "po", LOGIN]],
  );
  assert.match(a.changed[0].label, /clickSubmit/);
  assert.deepEqual(
    a.tests.map((t) => t.id),
    affectedTests("LoginPage.clickSubmit"),
  );
  assert.ok(a.tests.length > 0);
  assert.equal(a.base[0].ref, "base");
  assert.match(a.base[0].mergeBase, /^[0-9a-f]{40}$/);
  assert.deepEqual([a.notTracked, a.unread, a.deleted, a.removedTests], [[], [], [], []]);
  const text = run("--changed", "base");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Changed items \(1\)\n {2}modified po {4}\S*clickSubmit/);
  assert.match(text.stdout, /npx wdio run \.\/config\/wdio\.conf\.ts --spec /);
});

test("lines removed inside a method change it", () => {
  git("switch", "-q", "-c", "feat");
  edit(po, "    await this.clickSubmit();\n", "");
  git("commit", "-q", "-am", "remove");
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => c.change),
    ["modified"],
  );
  assert.match(a.changed[0].label, /submitAll/);
});

test("a changed platform entry names that locator only, not its neighbours in the table", () => {
  // email (EI1) spans the android and ios blocks; password's android entry sits between them.
  edit(
    po,
    '    password: "(//android.widget.EditText)[2]", // EI3\n',
    '    password: "(//android.widget.EditText)[3]", // EI3\n',
  );
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind, c.label]),
    [["modified", "loc", "LoginPage.password · EI3"]],
  );
  assert.deepEqual(
    a.tests.map((t) => t.id),
    affectedTests("LoginPage.password"),
  );
  // file:line inside the table names the same one item.
  const r = run("--affected", `${LOGIN}:8`, "--json");
  assert.deepEqual(
    JSON.parse(r.stdout).matched.map((m) => m.label),
    ["LoginPage.password · EI3"],
  );
});

test("an uncommitted new locator is added; a duplicate EI# is a warning, an error once the diff touches it", () => {
  edit(
    po,
    '    password: "(//android.widget.EditText)[2]", // EI3\n  },\n',
    '    password: "(//android.widget.EditText)[2]", // EI3\n    help: "~help", // EI#1\n  },\n',
  );
  edit(
    po,
    '    password: "~login_password", // EI3\n  },\n',
    '    password: "~login_password", // EI3\n    help: "~help", // EI#1\n  },\n',
  );
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind, c.label]),
    [["added", "loc", "LoginPage.help · EI#1"]],
  );
  assert.deepEqual(a.notTracked, []);

  const plain = run("--check-conventions");
  assert.match(
    plain.stderr,
    /⚠️ +app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:9 \[locator-ei-duplicate\] EI#1 on LoginPage\.help is also the tag of LoginPage\.email at app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:6/,
  );
  assert.doesNotMatch(plain.stderr, /❌[^\n]*locator-ei-duplicate/);
  const withDiff = run("--check-conventions", "--changed", "base");
  assert.match(
    withDiff.stderr,
    /❌ app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:9 \[locator-ei-duplicate\]/,
  );
  assert.equal(withDiff.status, 1);
});

test("a duplicate tag is an error when the diff touches only the other platform's entry", () => {
  // On the base, submit takes email's tag on both platforms: a warning (not touched).
  git("switch", "-q", "-c", "feat");
  edit(
    po,
    "    submit: '//android.widget.TextView[@text=\"SIGN IN\"]/..', // EI2\n",
    "    submit: '//android.widget.TextView[@text=\"SIGN IN\"]/..', // EI1\n",
  );
  edit(po, '    submit: "~login_sign_in", // EI2\n', '    submit: "~login_sign_in", // EI1\n');
  git("commit", "-q", "-am", "dup on the base");
  git("switch", "-q", "-c", "feat2");
  const before = run("--check-conventions", "--changed", "feat");
  assert.match(
    before.stderr,
    /⚠️ +app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:7 \[locator-ei-duplicate\] EI1 on LoginPage\.submit is also the tag of LoginPage\.email/,
  );
  // The branch edits only the ios entry (line 12): still that locator, so an error.
  edit(po, '    submit: "~login_sign_in", // EI1\n', '    submit: "~login_submit", // EI1\n');
  const after = run("--check-conventions", "--changed", "feat");
  assert.match(
    after.stderr,
    /❌ app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:7 \[locator-ei-duplicate\]/,
  );
  assert.equal(after.status, 1);
});

test("a changed manual case brings its test and is listed; an untracked data file is unread", () => {
  const tc = path.join(app, "apps", "X", "test-artifacts", "ST-1", "test-cases", "ST-1-TC02.md");
  fs.appendFileSync(tc, "\nOne more note.\n");
  fs.writeFileSync(path.join(app, "apps", "X", "data", "extra.json"), "{}\n");
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind, c.label]),
    [["modified", "tc", "ST-1-TC02"]],
  );
  assert.deepEqual(
    a.tests.map((t) => t.id),
    ["ST-1-TC02"],
  );
  assert.ok(a.manualTestCases.includes("ST-1-TC02"));
  assert.deepEqual(a.unread, ["app/apps/X/data/extra.json"]);
});

test("usage: an unknown ref, or --changed with --affected, exits 2", () => {
  const bad = run("--changed", "no-such-ref");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /no merge base of "no-such-ref" and HEAD/);
  const both = run("--changed", "base", "--affected", "genericClick");
  assert.equal(both.status, 2);
  assert.match(both.stderr, /not both/);
  const dash = run("--changed=-x");
  assert.equal(dash.status, 2);
});

test("parseDiff: added, changed and removed lines; a removed '-- x' line is not a header", () => {
  const top = path.resolve("/repo");
  const diff = [
    "diff --git a/a.ts b/a.ts",
    "--- a/a.ts",
    "+++ b/a.ts",
    "@@ -3,0 +4,2 @@",
    "+x",
    "+y",
    "@@ -10,2 +11 @@",
    "--- not a header",
    "-z",
    "+w",
    "@@ -20 +20,0 @@",
    "-gone",
    "diff --git a/new.md b/new.md",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/new.md",
    "@@ -0,0 +1 @@",
    "+hi",
    "diff --git a/old.ts b/old.ts",
    "deleted file mode 100644",
    "--- a/old.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-bye",
  ].join("\n");
  const [a, n, o] = parseDiff(diff, top);
  assert.equal(a.file, path.join(top, "a.ts"));
  assert.deepEqual(a.lines, [4, 5, 11]);
  assert.deepEqual([...a.added], [4, 5]);
  assert.deepEqual(a.removedAfter, [20]);
  assert.equal(a.deleted, false);
  assert.deepEqual([n.file, n.isNew, [...n.added]], [path.join(top, "new.md"), true, [1]]);
  assert.deepEqual([o.file, o.deleted], [path.join(top, "old.ts"), true]);
  assert.deepEqual(o.removedText, ["bye"]);
  assert.deepEqual(a.removedText, ["-- not a header", "z", "gone"]);
});

test("parseDiff: a path with a space ends in a tab; a C-quoted path is decoded", () => {
  const top = path.resolve("/repo");
  const diff = [
    "diff --git a/sub dir/my file.ts b/sub dir/my file.ts",
    "--- a/sub dir/my file.ts\t",
    "+++ b/sub dir/my file.ts\t",
    "@@ -1 +1 @@",
    "-a",
    "+b",
    'diff --git "a/q\\"x.ts" "b/q\\"x.ts"',
    '--- "a/q\\"x.ts"',
    '+++ "b/q\\"x.ts"',
    "@@ -1 +1 @@",
    "-a",
    "+b",
  ].join("\n");
  const [sp, q] = parseDiff(diff, top);
  assert.equal(sp.file, path.join(top, "sub dir", "my file.ts"));
  assert.equal(q.file, path.join(top, 'q"x.ts'));
  assert.equal(unquoteC("a\\tb\\303\\251"), "a\tbé");
});

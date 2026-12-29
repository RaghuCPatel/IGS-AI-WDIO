// igs-impact-map --changed against a real git repo (the small fixture app), part 2: removed
// tests and Zephyr keys, binary and space-named files, structure lines, one ID on two items, and
// the cases from the M7 review. Split from impact-map.changed.test.mjs for its size (IGS review
// AR-165, AR165-029).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { gitChanges, structureLines } from "../scripts/impact-map/changes.mjs";

import {
  lines,
  dir,
  app,
  po,
  spec,
  git,
  run,
  edit,
  write,
  changed,
  affectedTests,
  LOGIN,
} from "./changedRepo.mjs";

test("deleted tests are listed as removed (every title form); a removal is never dropped", () => {
  git("switch", "-q", "-c", "feat");
  edit(
    spec,
    '  it("[ST-1-TC02]: Fills the email.", async () => {\n    getPass();\n    await executeFill();\n  });\n\n',
    "",
  );
  const forms = path.join(app, "apps", "X", "test", "specs", "forms", "forms.spec.ts");
  edit(
    forms,
    '  it("T2113: Fills the form. @X", async () => {\n    await executeFill();\n  });\n\n',
    "",
  );
  edit(po, "    this.pw = this.L.password;\n", "");
  git("commit", "-q", "-am", "remove");
  const a = changed();
  assert.deepEqual(a.removedTests, [
    { id: "ST-1-TC02", file: "app/apps/X/test/specs/login/login.spec.ts" },
    { id: "T2113", file: "app/apps/X/test/specs/forms/forms.spec.ts" },
  ]);
  // Each removal is either an item's change or listed for a person — never silently lost.
  const placed = (file) =>
    a.changed.some((c) => c.file === file) ||
    a.notTracked.some((u) => u.file === file && u.removedAfter.length);
  assert.ok(placed("app/apps/X/test/specs/login/login.spec.ts"), JSON.stringify(a));
  assert.ok(placed(LOGIN), JSON.stringify(a));
  const text = run("--changed", "base");
  assert.match(text.stdout, /Tests the branch removed \(2\)[^\n]*\n {2}ST-1-TC02/);
});

test("a Zephyr key before the MTC-ID keeps the test; its removal is listed; a prefixed key is not a title", () => {
  const before = affectedTests("LoginPage.clickSubmit");
  assert.ok(before.includes("ST-1-TC01"), JSON.stringify(before));
  const convBefore = run("--check-conventions").stderr.match(/conventions: .*/)?.[0];
  git("switch", "-q", "-c", "feat");
  edit(spec, 'it("[ST-1-TC01]: Logs in."', 'it("[T101] [ST-1-TC01]: Logs in."');
  git("commit", "-q", "-am", "zephyr key");
  // The test keeps its MTC-ID, so it reaches the same tests, and conventions stay as they were.
  assert.deepEqual(affectedTests("LoginPage.clickSubmit"), before);
  const conv = run("--check-conventions");
  assert.equal(conv.stderr.match(/conventions: .*/)?.[0], convBefore, conv.stderr);
  assert.doesNotMatch(conv.stderr, /Logs in/);
  // Removing the prefixed test lists it by MTC-ID.
  git("switch", "-q", "-c", "feat2");
  edit(spec, '  it("[T101] [ST-1-TC01]: Logs in."', '  it.skip("removed"');
  git("commit", "-q", "-am", "remove");
  const r = run("--changed", "feat", "--json");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).removedTests, [
    { id: "ST-1-TC01", file: "app/apps/X/test/specs/login/login.spec.ts" },
  ]);
  // The key keeps its project prefix: not the kit's title form, so the title has no test case ID.
  git("switch", "-q", "feat");
  spawnSync("git", ["branch", "-D", "feat2"], { cwd: app });
  edit(spec, 'it("[ST-1-TC02]: Fills the email."', 'it("[ST-T102] [ST-1-TC02]: Fills the email."');
  const bad = run("--check-conventions");
  assert.match(bad.stderr, /\[test-mtc-id\] test title has no test case ID[^\n]*"\[ST-T102\]/);
  git("checkout", "--", spec);
});

test("binary, empty and space-named files are kept; paths don't depend on diff prefix settings", () => {
  git("config", "diff.noprefix", "true");
  git("config", "diff.mnemonicPrefix", "true");
  try {
    git("switch", "-q", "-c", "feat");
    fs.writeFileSync(
      path.join(app, "apps", "X", "data", "img.png"),
      Buffer.from([0, 1, 2, 0, 255]),
    );
    fs.writeFileSync(path.join(app, "apps", "X", "data", "empty.json"), "");
    write(
      path.join(app, "apps", "X", "pageObjects", "my page", "HelpPage.ts"),
      lines(
        'import { UI } from "utilities/ui";',
        'const HELP = "~help";',
        "export class HelpPage {",
        "  constructor() {}",
        "",
        "  async open(): Promise<void> {",
        "    await UI.genericClick($(HELP));",
        "  }",
        "}",
      ),
    );
    edit(
      po,
      "    await UI.genericClick($(this.L.submit));\n",
      "    await UI.genericClick($(this.L.submit));\n    void 0;\n",
    );
    git("add", "-A");
    git("commit", "-q", "-m", "files");
    const a = changed();
    assert.deepEqual(
      a.changed.map((c) => [c.change, c.file]),
      [
        ["modified", LOGIN],
        ["added", "app/apps/X/pageObjects/my page/HelpPage.ts"],
      ],
    );
    assert.match(a.changed[1].label, /open/);
    assert.deepEqual(a.unread, ["app/apps/X/data/empty.json", "app/apps/X/data/img.png"]);
    // In the new file, the import, class header, constructor and closing braces are structure
    // (not listed); its top-level constant, which no item holds, still is.
    assert.deepEqual(a.notTracked, [
      { file: "app/apps/X/pageObjects/my page/HelpPage.ts", lines: [2], removedAfter: [] },
    ]);
  } finally {
    git("config", "--unset", "diff.noprefix");
    git("config", "--unset", "diff.mnemonicPrefix");
  }
});

test("structureLines hides only structure: code on a structure line stays listed", () => {
  const file = path.join(dir, "Structure.ts");
  const src = [
    'import { UI } from "utilities/ui";', // 1 hidden
    "import {", // 2 hidden (multi-line import)
    "  getPlatform,", // 3 hidden
    '} from "utilities/platform";', // 4 hidden
    "/* note */", // 5 hidden
    "export class S extends B {", // 6 hidden
    "  private name: string;", // 7 hidden
    "  constructor(name: string) {", // 8 hidden
    "    super(name);", // 9 hidden
    "    this.name = name;", // 10 hidden
    "  }", // 11 hidden
    '  constructor(p) { this.btn = $("~x"); }', // 12 listed: a body on the line
    "    super(x); sideEffect();", // 13 listed: a second statement
    'import("./dyn").then((m) => m.run());', // 14 listed: a dynamic import runs code
    "/* c */ launch();", // 15 listed: code after the comment
    "default: break;", // 16 listed: not a field
    "}", // 17 hidden
  ];
  fs.writeFileSync(file, `${src.join("\n")}\n`);
  try {
    const hidden = structureLines(file);
    const listed = src.map((_, i) => i + 1).filter((l) => !hidden.has(l));
    assert.deepEqual(listed, [12, 13, 14, 15, 16]);
  } finally {
    fs.rmSync(file);
  }
});

test("two Page Objects of one name: a warning; an error once the branch adds one, or touches the older", () => {
  const other = path.join(app, "apps", "X", "pageObjects", "other", "LoginPage.ts");
  write(
    other,
    lines(
      'import { UI } from "utilities/ui";',
      "",
      'const OTHER_LOCATORS = { mail: "~mail" };',
      "",
      "export class LoginPage {",
      "  async tapMail(): Promise<void> {",
      "    await UI.genericClick($(OTHER_LOCATORS.mail));",
      "  }",
      "}",
    ),
  );
  const plain = run("--check-conventions");
  assert.match(
    plain.stderr,
    /⚠️ +app\/apps\/X\/pageObjects\/other\/LoginPage\.ts:5 \[page-object-name\]/,
  );
  const withDiff = run("--check-conventions", "--changed", "base");
  assert.match(
    withDiff.stderr,
    /❌ app\/apps\/X\/pageObjects\/other\/LoginPage\.ts:5 \[page-object-name\]/,
  );
  assert.equal(withDiff.status, 1);

  // Already on the base: a branch that touches only the OLDER class's line is blocked too.
  git("switch", "-q", "-c", "feat");
  git("add", "-A");
  git("commit", "-q", "-m", "dup on the base");
  git("switch", "-q", "-c", "feat2");
  const before = run("--check-conventions", "--changed", "feat");
  assert.doesNotMatch(before.stderr, /❌[^\n]*\[page-object-name\]/, "untouched: a warning");
  edit(po, "export class LoginPage {\n", "export class LoginPage { // touched\n");
  const older = run("--check-conventions", "--changed", "feat");
  assert.match(
    older.stderr,
    /❌ app\/apps\/X\/pageObjects\/other\/LoginPage\.ts:5 \[page-object-name\]/,
  );
  assert.equal(older.status, 1);
});

test("two locators with one Page.key, or a locator and a method of one name: errors once touched", () => {
  // A second table in LoginPage.ts read by the same class: `email` again, and a key `fillEmail`
  // that clashes with the method of that name.
  edit(
    po,
    "export class LoginPage {\n",
    lines(
      "const MORE_LOCATORS = {",
      '  email: "~more_email",',
      '  fillEmail: "~fill",',
      "};",
      "",
      "export class LoginPage {",
      "  get more() {",
      "    return [$(MORE_LOCATORS.email), $(MORE_LOCATORS.fillEmail)];",
      "  }",
    ),
  );
  const plain = run("--check-conventions");
  assert.match(plain.stderr, /⚠️ +[^\n]*\[locator-id\] locator ID LoginPage\.email/);
  assert.match(plain.stderr, /⚠️ +[^\n]*\[page-member-clash\] LoginPage\.fillEmail/);
  const withDiff = run("--check-conventions", "--changed", "base");
  assert.match(withDiff.stderr, /❌ [^\n]*\[locator-id\] locator ID LoginPage\.email/);
  assert.match(withDiff.stderr, /❌ [^\n]*\[page-member-clash\] LoginPage\.fillEmail/);
  assert.equal(withDiff.status, 1);
});

// Review of M7 (pr-review, fresh session, 2026-10-16: merge with fixes) — tooling 0.7.1.

test("removing one platform's entry changes that locator, not the file's top-level code", () => {
  git("switch", "-q", "-c", "feat");
  edit(po, '    password: "~login_password", // EI3\n', "");
  git("commit", "-q", "-am", "drop the ios entry");
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind, c.label]),
    [["modified", "loc", "LoginPage.password · EI3"]],
  );
  assert.deepEqual(
    a.tests.map((t) => t.id),
    affectedTests("LoginPage.password"),
  );
  assert.deepEqual(a.notTracked, []);
});

test("a removed key with no entry left, or a removed constant, still changes the top-level code", () => {
  git("switch", "-q", "-c", "feat");
  edit(po, '    password: "(//android.widget.EditText)[2]", // EI3\n', "");
  edit(po, '    password: "~login_password", // EI3\n', "");
  git("commit", "-q", "-am", "drop the key");
  const a = changed();
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind]),
    [["modified", "mod"]],
    JSON.stringify(a.changed),
  );
});

test("a multi-line platform entry: a change on its middle line names that locator", () => {
  git("switch", "-q", "-c", "feat");
  edit(
    po,
    '    email: "~login_email", // EI1\n',
    '    email:\n      "~login" +\n      "_email", // EI1\n',
  );
  git("commit", "-q", "-am", "split the ios email selector");
  git("switch", "-q", "-c", "feat2");
  edit(po, '      "~login" +\n', '      "~log_in" +\n');
  const a = changed("feat");
  assert.deepEqual(
    a.changed.map((c) => [c.change, c.kind, c.label]),
    [["modified", "loc", "LoginPage.email · EI1"]],
  );
});

test("a locator with two different tags is checked under each of them", () => {
  // AdminPage's MIXED.toast carries EI6 (android) and EI7 (ios). Give submit's ios entry EI7:
  // submit is now EI2 / EI7, and EI7 is toast's second tag.
  edit(po, '    submit: "~login_sign_in", // EI2\n', '    submit: "~login_sign_in", // EI7\n');
  const plain = run("--check-conventions");
  assert.match(
    plain.stderr,
    /⚠️ +app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:7 \[locator-ei-duplicate\] EI7 on LoginPage\.submit is also the tag of AdminPage\.toast/,
  );
  const withDiff = run("--check-conventions", "--changed", "base");
  assert.match(
    withDiff.stderr,
    /❌ app\/apps\/X\/pageObjects\/login\/LoginPage\.ts:7 \[locator-ei-duplicate\] EI7/,
  );
  assert.equal(withDiff.status, 1);
});

test("deleting the earlier twin of a duplicate is not a touch: the rest stays a warning", () => {
  // On the base, help (EI1) duplicates email's tag; the branch removes email's android entry.
  git("switch", "-q", "-c", "feat");
  edit(
    po,
    '    password: "(//android.widget.EditText)[2]", // EI3\n  },\n',
    '    password: "(//android.widget.EditText)[2]", // EI3\n    help: "~help", // EI1\n  },\n',
  );
  git("commit", "-q", "-am", "dup on the base");
  git("switch", "-q", "-c", "feat2");
  edit(po, "    email: '//*[@content-desc=\"Email\"]', // EI1\n", "");
  const r = run("--check-conventions", "--changed", "feat");
  // email now starts below help (its ios entry), so the pair is reported at email.
  assert.match(r.stderr, /⚠️ +[^\n]*\[locator-ei-duplicate\] EI1 on LoginPage\.(help|email)/);
  assert.doesNotMatch(r.stderr, /❌[^\n]*locator-ei-duplicate/);
});

test("a key removed from both platforms of one table is not credited to another table's same key", () => {
  // Re-review of M7 (tooling 0.7.2): MORE_LOCATORS also has `password`; the branch removes
  // LOCATORS.password from both platforms — the top-level code changes, not MORE's locator.
  git("switch", "-q", "-c", "feat");
  edit(
    po,
    "export class LoginPage {\n",
    lines(
      "const MORE_LOCATORS = {",
      '  password: "~more_password",',
      "};",
      "",
      "export class LoginPage {",
      "  get more() {",
      "    return $(MORE_LOCATORS.password);",
      "  }",
    ),
  );
  git("commit", "-q", "-am", "a second table");
  git("switch", "-q", "-c", "feat2");
  edit(po, '    password: "(//android.widget.EditText)[2]", // EI3\n', "");
  edit(po, '    password: "~login_password", // EI3\n', "");
  const gone = changed("feat");
  assert.deepEqual(
    gone.changed.map((c) => [c.change, c.kind]),
    [["modified", "mod"]],
    JSON.stringify(gone.changed),
  );
  // One platform only: still LOCATORS.password (its android entry, line 8), not MORE's.
  git("switch", "-q", "--discard-changes", "feat2");
  edit(po, '    password: "~login_password", // EI3\n', "");
  const one = changed("feat");
  assert.deepEqual(
    one.changed.map((c) => [c.change, c.kind, c.line]),
    [["modified", "loc", 8]],
    JSON.stringify(one.changed),
  );
});

test("changed files keep the caller's spelling of the repo path, not git's (8.3 name, link)", () => {
  // git resolves a junction/symlink (like an 8.3 short name or drive-letter case) to its own
  // spelling; the changed paths must still equal the scanner's, which keeps the caller's.
  const link = path.join(dir, "linked");
  fs.symlinkSync(app, link, "junction");
  try {
    git("switch", "-q", "-c", "feat");
    edit(po, "    await UI.genericClick($(this.L.submit));\n", "    void 0;\n");
    const { changes } = gitChanges(link, "base");
    assert.deepEqual(
      changes.map((c) => c.file),
      [path.join(link, "apps", "X", "pageObjects", "login", "LoginPage.ts")],
    );
  } finally {
    if (fs.existsSync(link)) fs.unlinkSync(link); // only the link; rmSync refuses a junction (CW-031)
  }
});

// Runs the rendered WebdriverIO audit gate in throwaway git repos to prove how "changed" mode
// picks its files (decision A11): staged first; else working-tree changes including new
// untracked files; else the branch diff vs $REVIEW_BASE, origin/HEAD, origin/master or
// origin/main — and with no base it exits 2 instead of passing on nothing.
// Run: npm test -w @igs/mobile-kit (needs git and bash on PATH).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.join(import.meta.dirname, "..");
const SYNC = path.join(ROOT, "bin", "sync-kit.mjs");

/** Render `examples/<name>.framework.config.json` and return the gate script's text. */
const renderGate = (name) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gate-render-"));
  execFileSync(process.execPath, [
    SYNC,
    "--config",
    path.join(ROOT, "examples", `${name}.framework.config.json`),
    "--out",
    out,
  ]);
  const text = fs.readFileSync(path.join(out, "audit", "scripts", "automation-review.sh"), "utf8");
  fs.rmSync(out, { recursive: true, force: true });
  return text;
};

const gates = {
  webdriverio: { script: renderGate("igs-mobile"), utilities: "utilities" },
};

/** A git repo with the gate and one committed business function. */
const makeRepo = (runner) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `gate-${runner}-`));
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "master");
  git("config", "user.name", "probe");
  git("config", "user.email", "probe@example.invalid");
  git("config", "commit.gpgsign", "false");
  fs.mkdirSync(path.join(dir, "audit", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "audit", "scripts", "automation-review.sh"),
    gates[runner].script,
  );
  fs.mkdirSync(path.join(dir, "apps", "X", "businessFunction"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "apps", "X", "businessFunction", "a.ts"),
    "export const a = 1;\n",
  );
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  return { dir, git };
};
const write = (dir, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const gate = (dir, env = {}, mode = "changed") => {
  const r = spawnSync("bash", ["audit/scripts/automation-review.sh", mode], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, REVIEW_BASE: "", ...env },
  });
  const reviewed = Number(/Files under review: (\d+)/.exec(r.stdout)?.[1] ?? 0);
  return { status: r.status, reviewed, out: r.stdout + r.stderr };
};
// C9.2: case-variants of the canonical tags (igs-mobile example config:
// @SampleApp plus @smoke/@P0/@P1/@P2) are flagged; the exact form, a longer word and a
// suppressed line are not.
test("webdriverio: C9.2 flags case-variants of the config's canonical tags only", () => {
  const { dir } = makeRepo("webdriverio");
  const spec = (name, title) =>
    write(dir, `apps/X/test/specs/${name}.spec.ts`, `it("${title}", () => {});\n`);
  spec("ok", "logs in @SampleApp @smoke @P0");
  spec("longer", "a longer word is another tag @smokey @SampleAppX");
  spec("app", "wrong app casing @sampleapp");
  spec("type", "wrong type casing @SampleApp @Smoke");
  spec("mixed", "one right, one wrong @SampleApp @p1");
  write(
    dir,
    "apps/X/test/specs/allowed.spec.ts",
    `it("legacy title @SMOKE", () => {}); // audit-allow: C9.2 — imported legacy title\n`,
  );
  const r = gate(dir);
  const block = r.out.split(/\n(?=🔴|🟠|={5,})/).find((b) => b.includes("[C9.2]")) ?? "";
  assert.match(block, /C9\.2\] SHOULD FIX .*\(3 hit\(s\)\)/, r.out);
  for (const name of ["app", "type", "mixed"]) assert.match(block, new RegExp(`${name}\\.spec`));
  for (const name of ["ok", "longer", "allowed"]) {
    assert.doesNotMatch(block, new RegExp(`/${name}\\.spec`));
  }
  assert.match(r.out, /suppress/i);
});

/** The block a check printed (empty if it found nothing). */
const checkBlock = (out, id) =>
  out.split(/\n(?=🔴|🟠|ℹ️|-{5,})/).find((b) => b.includes(`[${id}]`)) ?? "";

// U1 review (2026-10-06): mobile code sleeps with `driver.pause()` as often as
// `browser.pause()` — both are hard sleeps.
test("webdriverio: C4.1 blocks driver.pause() as well as browser.pause()", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "apps/X/businessFunction/sleep.ts", "await driver.pause(2000);\n");
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  // One file under review: the hit still names it (grep -H).
  assert.match(checkBlock(r.out, "C4.1"), /apps\/X\/businessFunction\/sleep\.ts:1:/);
});

// R10: a Page Object logs only through UICommands' description — no console.* and no log.*.
test("webdriverio: C7.1b blocks log.* in a Page Object, not in a Business Function", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "apps/X/pageObjects/LoginPage.ts", 'log.info("clicked");\n');
  write(dir, "apps/X/businessFunction/flow.ts", 'log.info("generated id");\n');
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C7.1b");
  assert.match(block, /LoginPage\.ts/);
  assert.doesNotMatch(block, /flow\.ts/);
});

// C11.5: log output reaches the Allure report — a secret's value never goes to a log call; the
// word inside a plain string is fine.
test("webdriverio: C11.5 warns on a secret value passed to a log call, not on the word", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/businessFunction/login.ts",
    [
      "log.info(`Signing in with ${input.password}`);",
      "log.debug('token', authToken);",
      "console.log({ password });",
      'log.info("Password field visible");',
      "log.info(`User ${input.username} signed in`);",
    ].join("\n") + "\n",
  );
  const block = checkBlock(gate(dir).out, "C11.5");
  assert.match(block, /C11\.5\] SHOULD FIX .*\(3 hit\(s\)\)/, block);
  for (const line of [1, 2, 3]) assert.match(block, new RegExp(`login\\.ts:${line}:`));
  for (const line of [4, 5]) assert.doesNotMatch(block, new RegExp(`login\\.ts:${line}:`));
});

test("webdriverio: C7.1 warns on console.debug too", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "apps/X/businessFunction/dbg.ts", "console.debug(x);\n");
  assert.match(checkBlock(gate(dir).out, "C7.1"), /dbg\.ts/);
});

// C1.3 must recognise every assertCommands wrapper (incl. assertTextContains and the soft
// asserts), and only count real it( calls.
test("webdriverio: C1.3 accepts any assert*/softAssert* wrapper, flags a spec with none", () => {
  const { dir } = makeRepo("webdriverio");
  const spec = (name, body) =>
    write(
      dir,
      `apps/X/test/specs/${name}.spec.ts`,
      `it("T1001 x @SampleApp", async () => {\n${body}\n});\n`,
    );
  spec("contains", "  await assertTextContains(r.toast, 'Saved', 'toast');");
  spec("soft", "  await softAssertToBe(r.count, 2, 'rows');");
  spec("none", "  await executeFlow();");
  write(dir, "apps/X/test/specs/helper.spec.ts", "await submit();\nawait browser.waitUntil(ok);\n");
  const block = checkBlock(gate(dir).out, "C1.3");
  assert.match(block, /none\.spec/);
  for (const name of ["contains", "soft", "helper"])
    assert.doesNotMatch(block, new RegExp(`${name}\\.spec`));
});

// C1.6 (decision A13): a committed self-healing "heal" mode blocks — in a configureSelfHealing
// call or in CI/env config — while "suggest" (and a longer word) passes.
test("webdriverio: C1.6 blocks a committed heal mode, passes suggest", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "utilities/healing.ts", `configureSelfHealing({ mode: "heal" });\n`);
  write(dir, "buildspec.yml", "env:\n  variables:\n    IGS_SELF_HEALING_MODE: heal\n");
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /C1\.6\] MUST FIX — Self-healing mode .*\n.*utilities\/healing\.ts/);
  assert.match(r.out, /C1\.6\] MUST FIX — IGS_SELF_HEALING_MODE=heal.*\n.*buildspec\.yml/);
});

test("webdriverio: C1.6 passes suggest and off in code and CI config", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "utilities/healing.ts", `configureSelfHealing({ mode: "suggest" });\n`);
  write(
    dir,
    "buildspec.yml",
    "env:\n  variables:\n    IGS_SELF_HEALING_MODE: suggest\n    X: healthy\n",
  );
  write(dir, ".env.ci", "IGS_SELF_HEALING_MODE=healthcheck\n");
  const r = gate(dir);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /C1\.6/);
});
// C1.7: an empty-string fallback in a spec is a warning; a non-empty one and a non-spec are not.
test("webdriverio: C1.7 warns on empty-string fallbacks in specs only", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/test/specs/a.spec.ts",
    [
      `const m = row.message ?? "";`,
      `const n = row.name || '';`,
      `const o = row.other ?? "n/a";`,
      `it("t", async () => { await assertToBe(m, n, "t"); });`,
      "",
    ].join("\n"),
  );
  write(dir, "apps/X/businessFunction/c.ts", `export const c = x ?? "";\n`);
  const r = gate(dir);
  assert.equal(r.status, 0, r.out);
  const block = r.out.split(/\n(?=🔴|🟠|={5,})/).find((b) => b.includes("[C1.7]")) ?? "";
  assert.match(block, /C1\.7\] SHOULD FIX .*\(2 hit\(s\)\)/, r.out);
  assert.doesNotMatch(block, /"n\/a"|businessFunction/);
});
test("webdriverio: C3.1 blocks addValue/clearValue in a spec", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "apps/X/test/specs/raw.spec.ts", "await el.addValue('x');\nawait el.clearValue();\n");
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  assert.match(checkBlock(r.out, "C3.1"), /\(2 hit\(s\)\)/);
});

// An audit-allow marker suppresses exactly its own check: `C7.1b` must not silence `C7.1`.
test("webdriverio: audit-allow matches the exact check id, not a prefix of another", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/businessFunction/log.ts",
    "console.log(x); // audit-allow: C7.1b — wrong id\n",
  );
  assert.match(checkBlock(gate(dir).out, "C7.1"), /log\.ts/);
});

// C2.1 blocks (owner decision 2026-10-06, U5): a `return false` inside a catch block turns a
// thrown WebdriverIO error into a quiet boolean — a false pass. Each hit names its file:line.
test("webdriverio: C2.1 blocks return false inside a catch block, naming file:line", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/pageObjects/SavePage.ts",
    [
      "async clickSave(): Promise<boolean> {",
      "  try {",
      "    await UICommands.genericClick(this.save);",
      "    return true;",
      "  } catch (err) {",
      "    if (err) {",
      "      log(err);",
      "    }",
      "    return false;",
      "  }",
      "}",
      "async other() { try { await x(); } catch { return false; } }",
      "",
    ].join("\n"),
  );
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C2.1");
  assert.match(block, /MUST FIX .*\(2 hit\(s\)\)/, r.out);
  assert.match(block, /SavePage\.ts:9: +return false;/);
  assert.match(block, /SavePage\.ts:12:/);
});

test("webdriverio: C2.1 ignores return false outside a catch, and rethrowing catches", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/pageObjects/GatePage.ts",
    [
      "async isSaveVisible(): Promise<boolean> {",
      "  if (!this.ready) return false; // a visibility gate, not a swallowed error",
      "  try {",
      "    await x();",
      "  } catch (err) {",
      "    throw new Error(`save failed: ${err}`);",
      "  }",
      "  return false;",
      "}",
      "",
    ].join("\n"),
  );
  const r = gate(dir);
  assert.equal(r.status, 0, r.out);
  assert.equal(checkBlock(r.out, "C2.1"), "");
});

// C2.1: a catch block that returns false and also throws (false for the one expected timeout,
// rethrow the rest) is not a swallow, with or without braces around the return. A `throw` in the
// try block on the same line does not excuse the catch. Red on kit 0.20.1 (4 hits).
test("webdriverio: C2.1 skips a catch block that rethrows", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/pageObjects/DialogPage.ts",
    [
      "export class DialogPage {",
      "  async swallows(): Promise<boolean> {",
      "    try {",
      "      await this.save();",
      "      return true;",
      "    } catch {",
      "      return false;",
      "    }",
      "  }",
      "  async rethrows(): Promise<boolean> {",
      "    try {",
      "      await this.waitShown();",
      "      return true;",
      "    } catch (error) {",
      "      if (isTimeout(error)) return false;",
      "      throw error;",
      "    }",
      "  }",
      "  async rethrowsBraced(): Promise<boolean> {",
      "    try {",
      "      await this.waitShown();",
      "      return true;",
      "    } catch (error) {",
      "      if (isTimeout(error)) {",
      "        return false;",
      "      }",
      "      throw error;",
      "    }",
      "  }",
      '  async tryThrows() { try { throw new Error("x"); } catch { return false; } }',
      "}",
      "",
    ].join("\n"),
  );
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C2.1");
  assert.match(block, /MUST FIX .*\(2 hit\(s\)\)/, r.out);
  assert.match(block, /DialogPage\.ts:7: +return false;/);
  assert.match(block, /DialogPage\.ts:30:/);
});

// C2.1: a `throw` or a brace inside a `//` or `/* */` comment does not count — a swallow whose
// comment says "throw" is still a hit, and a `}` in a comment does not end the block. Red on kit
// 0.20.1 (the block comment's `}` closed the catch: 1 hit).
test("webdriverio: C2.1 ignores throw and braces inside comments", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/pageObjects/PanelPage.ts",
    [
      "export class PanelPage {",
      "  async a(): Promise<boolean> {",
      "    try {",
      "      return await this.open();",
      "    } catch {",
      "      // we do not throw here {",
      "      return false;",
      "    }",
      "  }",
      "  async b(): Promise<boolean> {",
      "    try {",
      "      return await this.open();",
      "    } catch {",
      "      /* never throw:",
      "         the caller decides } */",
      "      return false;",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n"),
  );
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C2.1");
  assert.match(block, /MUST FIX .*\(2 hit\(s\)\)/, r.out);
  assert.match(block, /PanelPage\.ts:7:/);
  assert.match(block, /PanelPage\.ts:16:/);
});

// A `/*` inside a string (a glob) does not open a comment that hides the lines after it.
test("webdriverio: C2.1 is not blinded by a glob string", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/businessFunction/glob.ts",
    [
      'const specs = "apps/*/specs/*.spec.ts";',
      "try {",
      "  await x(specs);",
      "} catch {",
      "  return false;",
      "}",
      "/** Doc. */",
      "",
    ].join("\n"),
  );
  const block = checkBlock(gate(dir).out, "C2.1");
  assert.match(block, /glob\.ts:5:/);
});

// The one case where 0.21.0 reports MORE than 0.20.1: a `}` inside a multi-line `/* */` comment
// made the old scan close the catch early, hiding a real swallow after it. Now it is a hit (and
// the "throw" in the comment does not excuse it). Missed on kit 0.20.1 (0 hits).
test("webdriverio: C2.1 reports a swallow that a brace in a comment used to hide", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/businessFunction/hidden.ts",
    "try { a() } catch (e) {\n  /* multi\n     } throw\n  */\n  return false\n}\n",
  );
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C2.1");
  assert.match(block, /MUST FIX .*\(1 hit\(s\)\)/, r.out);
  assert.match(block, /hidden\.ts:5:/);
});

// `}catch` with no space: brace counting starts at the `catch` keyword, not at the `}` before it,
// so the block closes on its own line — the swallow is a hit, and a later `return false` outside
// any catch is not. On 0.21.0's first cut the block never closed (the hit was held and lost).
test("webdriverio: C2.1 handles }catch with no space", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/businessFunction/tight.ts",
    "try{a()}catch(e){ return false }\nfunction g(){ return false }\nfunction h(){ throw new Error() }\n",
  );
  write(dir, "apps/X/businessFunction/tight2.ts", "try{a()}catch(e){ return false }\n");
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C2.1");
  assert.match(block, /MUST FIX .*\(2 hit\(s\)\)/, r.out);
  assert.match(block, /tight\.ts:1:/);
  assert.match(block, /tight2\.ts:1:/);
  assert.doesNotMatch(block, /tight\.ts:2:/);
});

test("webdriverio: C2.1 honours audit-allow on the return false line", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/businessFunction/optional.ts",
    "try { await dismissPromo(); } catch {\n  return false; // audit-allow: C2.1 — optional promo, absence is fine\n}\n",
  );
  const r = gate(dir);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Suppressed \(audit-allow\): 1/);
});

// C13.6 (R17): @author names the person who directed the session; a model or tool name blocks,
// in any app file, while a person's name (even one containing a model word inside it) passes.
for (const runner of Object.keys(gates)) {
  test(`${runner}: C13.6 blocks a model named as @author, passes a person`, () => {
    const { dir } = makeRepo(runner);
    write(
      dir,
      "apps/X/businessFunction/m.ts",
      "/**\n * Does m.\n * @author Claude Haiku 4.5\n */\n",
    );
    write(dir, "apps/X/pageObjects/XPage.ts", "/**\n * Does p.\n * @author GitHub Copilot\n */\n");
    write(
      dir,
      "apps/X/businessFunction/p.ts",
      "/**\n * Does p.\n * @author Raghu P\n * @author Opusova Jane\n */\n",
    );
    const r = gate(dir);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /C13\.6\] MUST FIX .*\(2 hit\(s\)\)/);
    assert.match(r.out, /m\.ts:3:/);
    assert.match(r.out, /XPage\.ts:3:/);
    assert.doesNotMatch(r.out, /p\.ts:/);
  });
}

// A BLOCK violation (C1.1: asserting a self-reported success flag).
const violation = `export const v = String(loginResult.success);\n`;

for (const runner of Object.keys(gates)) {
  test(`${runner}: a staged file is reviewed`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, "apps/X/businessFunction/b.ts", "export const b = 2;\n");
    git("add", "-A");
    const r = gate(dir);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.reviewed, 1);
  });

  test(`${runner}: a new untracked file is reviewed — and a violation in it blocks`, () => {
    const { dir } = makeRepo(runner);
    write(dir, "apps/X/businessFunction/new.ts", violation);
    const r = gate(dir);
    assert.equal(r.status, 1, r.out);
    assert.equal(r.reviewed, 1);
    assert.match(r.out, /C1\.1/);
  });

  test(`${runner}: clean tree, no base anywhere → exit 2, never a PASS on nothing`, () => {
    const { dir } = makeRepo(runner);
    const r = gate(dir);
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /No base ref/);
    assert.doesNotMatch(r.out, /REVIEW_RESULT: PASS/);
  });

  test(`${runner}: REVIEW_BASE that doesn't exist → exit 2`, () => {
    const { dir } = makeRepo(runner);
    const r = gate(dir, { REVIEW_BASE: "origin/no-such-branch" });
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /'origin\/no-such-branch' not found/);
  });

  test(`${runner}: REVIEW_BASE → the branch diff is reviewed`, () => {
    const { dir, git } = makeRepo(runner);
    const base = git("rev-parse", "HEAD").trim();
    write(dir, "apps/X/businessFunction/c.ts", violation);
    git("add", "-A");
    git("commit", "-q", "-m", "change");
    const r = gate(dir, { REVIEW_BASE: base });
    assert.equal(r.status, 1, r.out);
    assert.equal(r.reviewed, 1);
  });

  test(`${runner}: no REVIEW_BASE → the remote default branch (origin/HEAD)`, () => {
    const { dir, git } = makeRepo(runner);
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), "gate-remote-"));
    execFileSync("git", ["init", "-q", "--bare", "-b", "master", remote]);
    git("remote", "add", "origin", remote);
    git("push", "-q", "origin", "master");
    git("remote", "set-head", "origin", "master");
    git("checkout", "-q", "-b", "story/x");
    write(dir, "apps/X/businessFunction/d.ts", "export const d = 4;\n");
    git("add", "-A");
    git("commit", "-q", "-m", "story change");
    const r = gate(dir);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.reviewed, 1);
  });

  // "all" mode: tracked and new files, never gitignored ones (e.g. a local session-state file),
  // and never a tracked file deleted from the tree.
  test(`${runner}: all mode skips gitignored files, reviews new ones`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, ".gitignore", "apps/*/session/\n");
    git("add", "-A");
    git("commit", "-q", "-m", "ignore session state");
    write(dir, "apps/X/session/state.json", "{}\n");
    write(dir, "apps/X/businessFunction/e.ts", "export const e = 5;\n");
    fs.rmSync(path.join(dir, "apps/X/businessFunction/a.ts"));
    const r = gate(dir, {}, "all");
    assert.equal(r.status, 0, r.out);
    assert.equal(r.reviewed, 1, r.out);
    assert.doesNotMatch(r.out, /🔴 \[C5\.5\]/);
  });

  test(`${runner}: usage run data is warned about, alone or tracked; rates.json is not (C11.4)`, () => {
    const { dir, git } = makeRepo(runner);
    write(dir, ".igs-usage/rates.json", "{}\n");
    write(dir, ".igs-usage/usage.jsonl", '{"operation":"o","model":"m"}\n');
    // Only the log is new: the gate must not exit early with "no reviewable files".
    const r = gate(dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /🟠 \[C11\.4\] SHOULD FIX/);
    assert.match(r.out, /\.igs-usage\/usage\.jsonl/);
    assert.doesNotMatch(r.out, /\.igs-usage\/rates\.json/);
    write(dir, "apps/X/.igs-usage/usage.jsonl", "{}\n"); // a nested one, too
    git("add", "-A");
    git("commit", "-q", "-m", "logs committed");
    const all = gate(dir, {}, "all");
    assert.equal(all.status, 0, all.out); // a warning, never a block
    assert.match(all.out, /C11\.4/);
    assert.match(all.out, /apps\/X\/\.igs-usage\/usage\.jsonl/);
    // Gitignored and untracked: nothing to say.
    const clean = makeRepo(runner);
    write(clean.dir, ".gitignore", ".igs-usage/*\n!.igs-usage/rates.json\n");
    write(clean.dir, ".igs-usage/usage.jsonl", "{}\n");
    write(clean.dir, ".igs-usage/rates.json", "{}\n");
    assert.doesNotMatch(gate(clean.dir).out, /C11\.4/);
  });
}
// The gate's C5.5 (committed session state) stays off until SESSION_STATE_GLOB is set, so it has
// no test here.

// Kit 0.33.0: a second project in a subfolder of the same git repo (the web project in web/)
// runs its own gate from there. The gate reviews that folder's files only — not the root
// project's — in changed and all modes, and the web render's C8.1 flags fragile web locators.
test("webdriverio web: a gate in a subfolder reviews only that project; C8.1 flags fragile locators", () => {
  const { dir, git } = makeRepo("webdriverio");
  const web = path.join(dir, "web");
  write(web, "audit/scripts/automation-review.sh", renderGate("igs-web"));
  write(web, "apps/W/businessFunction/b.ts", "export const b = 2;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "web project");
  // A change in each project: the root one must not reach the web gate, and the other way round.
  write(dir, "apps/X/businessFunction/rootOnly.ts", "await browser.pause(1000);\n");
  write(
    web,
    "apps/W/pageObjects/ProbePage.ts",
    'const LOCATORS = { row: "div.css-1x2y3z > span:nth-child(3)", cell: "(//td)[4]" };\n',
  );
  const r = gate(web);
  assert.equal(r.reviewed, 1, r.out);
  assert.equal(checkBlock(r.out, "C4.1"), "", r.out);
  assert.match(checkBlock(r.out, "C8.1"), /apps\/W\/pageObjects\/ProbePage\.ts:1:/, r.out);
  const all = gate(web, {}, "all");
  assert.equal(all.reviewed, 2, all.out);
  const root = gate(dir);
  assert.equal(root.reviewed, 1, root.out);
  assert.equal(root.status, 1, root.out); // the root's own C4.1 hit
  assert.equal(checkBlock(root.out, "C8.1"), "", root.out); // mobile render: no C8.1 scan
});

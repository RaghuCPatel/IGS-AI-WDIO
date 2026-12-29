// Runs the rendered WebdriverIO audit gate in throwaway git repos: what its individual checks block
// or warn on (C1.x, C2.1, C3.1, C4.1, C7.x, C9.2, C11.5, audit-allow). How "changed" mode picks
// its files, and C13.6, are in audit-gate.modes.test.mjs (split for size, IGS review AR-165,
// AR165-029). Run: npm test -w @igs/mobile-kit (needs git and bash on PATH).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { makeRepo, write, gate, renderGate } from "./auditGateRepo.mjs";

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

// C2.1: the promise short forms hide the same failures as a catch block that returns false.
test("webdriverio: C2.1 blocks .catch(() => false), also over several lines", () => {
  const { dir } = makeRepo("webdriverio");
  write(
    dir,
    "apps/X/pageObjects/Banner.ts",
    [
      "export const a = (w: Promise<void>) => w.then(() => true).catch(() => false);",
      "export const b = (w: Promise<void>) =>",
      "  w.then(() => true).catch(",
      "    (error: unknown) => false,",
      "  );",
      "export const c = (w: Promise<boolean>) => w.catch(async e => { return false; });",
      "// never .catch(() => false)",
      "export const d = (w: Promise<void>) => w.catch(() => falseValue);",
      "export const e = (w: Promise<boolean>) => w.catch(rethrowUnlessTimeout);",
      "export const f = (w: Promise<boolean>) => w.catch(() => false); // audit-allow: C2.1 — why",
      "",
    ].join("\n"),
  );
  write(dir, "apps/X/pageObjects/Next.ts", "export const g = 1;\n");
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  const block = checkBlock(r.out, "C2.1");
  assert.deepEqual(
    [...block.matchAll(/(\w+\.ts):(\d+):/g)].map((m) => `${m[1]}:${m[2]}`),
    ["Banner.ts:1", "Banner.ts:4", "Banner.ts:6"],
    r.out,
  );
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

// AR165-031: C5.5 checks the session-state paths framework.config.json names
// (audit.sessionStateGlob; the capture-mobile example names `(^|/)\.state/`); a repo that names
// none is told it is unchecked. C10.3 warns on a spec with no beforeEach that resets the app.
test("webdriverio: C5.5 blocks a staged session-state file the config names", () => {
  const { dir } = makeRepo("webdriverio");
  write(dir, "apps/X/.state/vfeToken.json", `{"token":"x"}\n`);
  const r = gate(dir);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /\[C5\.5\] MUST FIX/);
  assert.match(r.out, /apps\/X\/\.state\/vfeToken\.json/);
});

test("webdriverio: C5.5 with no session-state paths set is reported as unchecked, not as a pass", () => {
  const { dir } = makeRepo("webdriverio");
  fs.writeFileSync(
    path.join(dir, "audit", "scripts", "automation-review.sh"),
    renderGate("example-with-options"),
  );
  write(dir, "apps/X/.state/vfeToken.json", `{"token":"x"}\n`);
  const r = gate(dir);
  assert.doesNotMatch(r.out, /\[C5\.5\] MUST FIX/);
  assert.match(r.out, /\[C5\.5\] SKIPPED — no session-state paths set/);
});

test("webdriverio: C10.3 warns on a spec with no beforeEach reset; a spec that resets, or allows it, passes", () => {
  const { dir } = makeRepo("webdriverio");
  const spec = (body) =>
    `describe("x", () => {\n${body}  it("[T1] [X-1-TC01]: y", async () => {});\n});\n`;
  write(dir, "apps/X/test/specs/a/none.spec.ts", spec(""));
  write(
    dir,
    "apps/X/test/specs/a/before.spec.ts",
    spec("  before(async () => { await resetAppUnderTest(); });\n"),
  );
  write(
    dir,
    "apps/X/test/specs/a/reset.spec.ts",
    spec("  beforeEach(async () => { await resetAppUnderTest(); });\n"),
  );
  write(
    dir,
    "apps/X/test/specs/a/shared.spec.ts",
    `// audit-allow: C10.3 the steps build on each other\n${spec("")}`,
  );
  const r = gate(dir);
  assert.equal(r.status, 0, r.out); // a warning, never a block (forward-only)
  const block = checkBlock(r.out, "C10.3");
  assert.match(block, /none\.spec\.ts/);
  assert.match(block, /before\.spec\.ts/); // a shared before() is not a reset per test
  assert.doesNotMatch(block, /reset\.spec\.ts/);
  assert.doesNotMatch(block, /shared\.spec\.ts/);
});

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

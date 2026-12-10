// The run analyzer on a REAL run: the fixture app (fixtures/run-analysis) runs under real
// WebdriverIO + mocha + @wdio/allure-reporter in headless Chrome, then `igs-analyze-run`
// (packages/tooling) reads the results. Guards what hand-made results cannot: the reporter's
// output shape on an upgrade, UICommands' "Locator" / "Called from" attachments, a `$()` selector
// named in steps (not "[object Promise]"), assertion tracing, and that a typed secret appears
// nowhere in allure-results. Needs Chrome; WebdriverIO fetches the matching chromedriver.
// Run: npm test -w @igs/mobile-wdio
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, "fixtures", "run-analysis");
const analyzer = path.join(here, "..", "..", "tooling", "scripts", "analyze-run.mjs");
// `@wdio/cli` exports no `bin/` path: find its package folder from its entry point.
const wdioCli = (() => {
  let dir = path.dirname(createRequire(import.meta.url).resolve("@wdio/cli"));
  while (!fs.existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir);
  return path.join(dir, "bin", "wdio.js");
})();
const SECRET = "S3cret-Passw0rd!";

let out;
let results;
let digest;

before(
  () => {
    out = fs.mkdtempSync(path.join(os.tmpdir(), "run-analysis-"));
    results = path.join(out, "allure-results");
    // cwd = the temp folder, so anything the run writes next to it lands there too.
    const run = spawnSync(process.execPath, [wdioCli, "run", path.join(fixture, "wdio.conf.mjs")], {
      cwd: out,
      env: { ...process.env, RUN_ANALYSIS_OUT: out, RUN_ANALYSIS_FIXTURE: fixture },
      encoding: "utf8",
    });
    assert.ok(
      fs.existsSync(results),
      `fixture run wrote no results:\n${run.stdout}\n${run.stderr}`,
    );
    const r = spawnSync(
      process.execPath,
      [analyzer, "--results", results, "--app", "X", "--out", path.join(out, "reports"), "--json"],
      { cwd: fixture, encoding: "utf8" },
    );
    assert.equal(r.status, 1, r.stderr);
    digest = JSON.parse(r.stdout);
  },
  { timeout: 300_000 },
);
after(() => out && fs.rmSync(out, { recursive: true, force: true }));

const failure = (id) => {
  const f = digest.failures.find((x) => x.id === id);
  assert.ok(f, `${id} in the digest`);
  return f;
};

test("counts: 2 passed, 7 failed or broken", () => {
  assert.equal(digest.summary.total, 9);
  assert.equal(digest.summary.passed, 2);
  assert.equal(digest.summary.failed + digest.summary.broken, 7);
});

test("UI failure: step, Business Function, Page Object and locator", () => {
  const f = failure("ST-1-TC02");
  assert.equal(f.category, "SELECTOR");
  assert.equal(f.priority, "P2");
  assert.equal(f.app, "X");
  assert.equal(f.spec, "apps/X/test/specs/home.spec.ts");
  assert.equal(f.where.manualStep, "Step 1 — Launch the app");
  assert.equal(f.where.surfacedIn, "Page Object");
  assert.equal(f.where.pageObject?.fn, "XPage.clickLaunch");
  assert.equal(f.where.pageObject?.file, "apps/X/pageObjects/XPage.ts");
  assert.equal(f.where.businessFunction?.fn, "executeXOpenApp");
  assert.equal(f.where.locator, "button=LAUNCH");
  assert.deepEqual(f.gaps, []);
});

test("assertions: label, and the Business Function field the value came from", () => {
  for (const [id, check, via] of [
    ["ST-1-TC03", "Dashboard heading", 0],
    ["ST-1-TC04", "Heading via helper", 1],
    ["ST-1-TC05", "Upper-case heading", 0],
    ["T2113", "Settings heading", 0],
  ]) {
    const f = failure(id);
    assert.equal(f.category, "ASSERTION", id);
    assert.equal(f.priority, "P2", `${id}: different checks are not one group`);
    assert.equal(f.where.check, check, id);
    assert.equal(f.where.locator, null, `${id}: a label is not a locator`);
    assert.equal(f.where.valueFrom?.businessFunction, "executeXReadHome", id);
    assert.equal(f.where.valueFrom?.field, "heading", id);
    assert.equal(f.where.valueFrom?.via.length, via, id);
    assert.deepEqual(f.gaps, [], id);
  }
  assert.equal(failure("ST-1-TC03").expected, '"Dashboard"');
  assert.equal(failure("ST-1-TC03").received, '"Home"');
});

test("grouped steps: a value returned from a step is traced; 'Steps 1–2' is a manual step", () => {
  for (const [id, check, step] of [
    ["ST-1-TC07", "Heading after open", "Step 3 — Check the heading again"],
    ["ST-1-TC08", "Heading from the direct return", "Step 3 — Check the heading"],
  ]) {
    const f = failure(id);
    assert.equal(f.where.manualStep, step, id);
    assert.equal(f.where.check, check, id);
    assert.equal(f.where.valueFrom?.businessFunction, "executeXReadHome", id);
    assert.equal(f.where.valueFrom?.field, "heading", id);
    assert.match(
      f.where.valueFrom?.via.join(),
      /^step \(apps\/X\/test\/specs\/home\.spec\.ts:\d+\)$/,
      id,
    );
  }
});

test("steps name the element's selector, never [object Promise]", () => {
  const files = fs.readdirSync(results).map((f) => path.join(results, f));
  const leaking = files.filter((f) => fs.readFileSync(f, "utf8").includes("[object Promise]"));
  assert.deepEqual(leaking, []);
});

test("typed secrets are masked: in step names, and nowhere else in allure-results", () => {
  const signIn = fs
    .readdirSync(results)
    .filter((f) => f.endsWith("-result.json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(results, f), "utf8")))
    .find((r) => String(r.name).includes("ST-1-TC06"));
  const all = (steps = []) => steps.flatMap((s) => [s, ...all(s.steps)]);
  const inputs = all(signIn.steps)
    .map((s) => /\| Input: (.*)$/.exec(s.name)?.[1])
    .filter(Boolean);
  // "Enter password" by its name; "Field 2" because the field is type="password".
  assert.deepEqual(inputs, ["vfe.user@example.com", "******", "******"]);
  const leaking = fs
    .readdirSync(results)
    .filter((f) => fs.readFileSync(path.join(results, f), "utf8").includes(SECRET));
  assert.deepEqual(leaking, [], "the secret is in a result or attachment file");
});

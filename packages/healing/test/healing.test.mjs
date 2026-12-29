// Self-healing for mobile (runner-neutral half), against the built package (CJS + ESM). A fake backend
// stands in for the AI, and the Anthropic backend runs against a fake fetch — no network, no key.
// Run after `npm run build`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const load = (sub) => ({
  cjs: require(path.join(ROOT, "dist", sub + ".js")),
  esmUrl: pathToFileURL(path.join(ROOT, "dist", sub + ".mjs")).href,
});
const healing = load("index");
const anthropic = load("anthropic");
const builds = [
  ["cjs", healing.cjs, anthropic.cjs],
  ["esm", await import(healing.esmUrl), await import(anthropic.esmUrl)],
];
const Anthropic = require("@anthropic-ai/sdk").default ?? require("@anthropic-ai/sdk");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "igs-heal-"));
const lines = (file) =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];

const EVIDENCE = {
  platform: "android",
  screen: "com.igs.capture/.StudyListActivity (Study 12345)",
  failedDescription: "Click - Save button",
  failedLocator: '//android.widget.Button[@text="Save"]',
  candidates: [
    {
      type: "android.widget.Button",
      resourceId: "com.igs.capture:id/save_site",
      accessibilityId: "Save site",
      text: "Save",
      clickable: true,
      enabled: true,
      parent: "android.widget.LinearLayout",
      box: { x: 40, y: 900, width: 300, height: 96 },
    },
    {
      type: "android.widget.EditText",
      resourceId: "com.igs.capture:id/site_name",
      hint: "Enter site name",
    },
    { type: "android.widget.ImageButton", accessibilityId: "Close dialog", clickable: true },
    { type: "android.widget.TextView", text: "Contact jane@example.test" },
    { type: "android.widget.TextView", text: "Subject 998877" },
  ],
};

const reply = (obj) => JSON.stringify({ strategy: "xpath", reasoning: "r", ...obj });

function fakeBackend(replies) {
  const calls = [];
  return {
    calls,
    backend: {
      name: "fake",
      model: "fake-model",
      async complete(request) {
        calls.push(request);
        const next = replies.shift();
        if (next instanceof Error) throw next;
        return { text: next, usage: { input_units: 120, output_units: 30 } };
      },
    },
  };
}

function setup(h, replies, extra = {}) {
  const dir = tmp();
  const usageLogFile = path.join(dir, "usage.jsonl");
  const fake = fakeBackend(replies);
  h.configureSelfHealing({ mode: "suggest", backend: fake.backend, dir, usageLogFile, ...extra });
  return { dir, usageLogFile, ...fake, settings: h.getSelfHealingSettings() };
}

afterEach(() => builds[0][1].resetSelfHealing());

for (const [name, h, a] of builds) {
  test(`${name}: parseHealReply — bare, fenced and prose-wrapped JSON; invalid replies throw`, () => {
    const want = { strategy: "accessibilityId", value: "Save site", reasoning: "r" };
    const r = reply({ strategy: "accessibilityId", value: "Save site" });
    assert.deepEqual(h.parseHealReply(r), want);
    assert.deepEqual(h.parseHealReply("```json\n" + r + "\n```"), want);
    assert.deepEqual(h.parseHealReply("Sure: " + r + " done"), want);
    assert.equal(h.parseHealReply('{"strategy":"text","value":" Save "}').value, "Save");
    assert.equal(h.parseHealReply('{"strategy":"text","value":"x"}').reasoning, "");
    assert.throws(
      () => h.parseHealReply(reply({ strategy: "css", value: "#a" })),
      /unknown strategy "css"/,
    );
    assert.throws(() => h.parseHealReply('{"strategy":"xpath"}'), /no string "value"/);
    assert.throws(() => h.parseHealReply("no json here"), /could not read JSON/);
    assert.throws(() => h.parseHealReply("[1]"), /not a JSON object/);
    assert.ok(h.isNoCandidate(h.parseHealReply(reply({ value: "" }))));
  });

  test(`${name}: isGrounded — values must exist in the snapshot and fit the platform`, () => {
    const ev = h.sanitizeEvidence(EVIDENCE);
    const g = (o, e = ev) => h.isGrounded({ reasoning: "", ...o }, e);
    assert.equal(g({ strategy: "accessibilityId", value: "Save site" }), true);
    assert.equal(g({ strategy: "accessibilityId", value: "Invented" }), false);
    assert.equal(g({ strategy: "resourceId", value: "com.igs.capture:id/save_site" }), true);
    assert.equal(g({ strategy: "resourceId", value: "com.igs.capture:id/nope" }), false);
    assert.equal(g({ strategy: "text", value: "Save" }), true);
    assert.equal(g({ strategy: "text", value: "Sav" }), false); // exact, not a substring
    assert.equal(g({ strategy: "text", value: "Delete" }), false);
    // Checked by the screen, not here: a UiSelector and an XPath can't be matched to attributes.
    assert.equal(g({ strategy: "uiSelector", value: 'new UiSelector().text("x")' }), true);
    assert.equal(g({ strategy: "xpath", value: "//anything" }), true);
    // Strategies that don't exist on the platform are never grounded.
    assert.equal(g({ strategy: "predicate", value: "label == 'Save'" }), false);
    assert.equal(g({ strategy: "classChain", value: "**/XCUIElementTypeButton" }), false);
    const ios = { ...ev, platform: "ios" };
    assert.equal(g({ strategy: "predicate", value: "label == 'Save'" }, ios), true);
    assert.equal(g({ strategy: "classChain", value: "**/XCUIElementTypeButton" }, ios), true);
    assert.equal(g({ strategy: "resourceId", value: "com.igs.capture:id/save_site" }, ios), false);
    assert.equal(g({ strategy: "uiSelector", value: "new UiSelector()" }, ios), false);
  });

  test(`${name}: sanitizing — no emails or long numbers leave the machine`, () => {
    assert.equal(
      h.defaultRedactor("Mail bob.smith@site.org re 20240115"),
      "Mail [email] re ########",
    );
    assert.equal(h.defaultRedactor("Step 3 of 12"), "Step 3 of 12");

    const before = JSON.stringify(EVIDENCE);
    const ev = h.sanitizeEvidence(EVIDENCE);
    assert.equal(JSON.stringify(EVIDENCE), before, "input not mutated");
    const sent = JSON.stringify(ev);
    for (const leak of ["jane@example.test", "12345", "998877"]) {
      assert.ok(!sent.includes(leak), `leaked ${leak}`);
    }
    assert.equal(ev.screen, "com.igs.capture/.StudyListActivity (Study #####)");
    assert.equal(ev.platform, "android");
    assert.equal(ev.candidates[0].box.width, 300); // numbers that aren't text are kept
    assert.equal(
      h.sanitizeEvidence(EVIDENCE, (t) => t.toUpperCase()).screen,
      "COM.IGS.CAPTURE/.STUDYLISTACTIVITY (STUDY 12345)",
    );
  });

  test(`${name}: redaction — secrets are masked, and a repo's redact only adds`, () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
    const masked = h.defaultRedactor(`Bearer abc.def-123 ${jwt} password=Hunter2`);
    for (const leak of ["abc.def-123", jwt, "Hunter2"]) {
      assert.ok(!masked.includes(leak), `leaked ${leak}`);
    }
    const { settings } = setup(h, [], { redact: (t) => t.replace(/Jane Doe/g, "[name]") });
    assert.equal(settings.redact("Jane Doe jane@example.test"), "[name] [email]");
  });

  test(`${name}: settings — off until configured; invalid settings throw`, () => {
    h.resetSelfHealing();
    assert.equal(h.getSelfHealingSettings().mode, "off");
    assert.equal(h.effectiveHealingMode(undefined, {}), "off");
    assert.throws(
      () => h.configureSelfHealing({ mode: "auto" }),
      /mode must be one of off, suggest, heal/,
    );
    assert.throws(() => h.configureSelfHealing({ mode: "suggest" }), /needs a backend/);
    assert.throws(
      () => h.configureSelfHealing({ mode: "off", cacheTtlMs: -1 }),
      /cacheTtlMs must be a number >= 0/,
    );
    h.configureSelfHealing({ mode: "off" });
    assert.equal(h.getSelfHealingSettings().cacheTtlMs, 24 * 60 * 60 * 1000);
  });

  test(`${name}: effective mode — env override, and "heal" never runs in CI`, () => {
    const { settings } = setup(h, []);
    const heal = { ...settings, mode: "heal" };
    assert.equal(h.effectiveHealingMode(heal, {}), "heal");
    assert.equal(h.effectiveHealingMode(heal, { CI: "true" }), "suggest");
    assert.equal(h.effectiveHealingMode(heal, { CI: "1" }), "suggest");
    assert.equal(h.effectiveHealingMode(heal, { CODEBUILD_BUILD_ID: "b:1" }), "suggest");
    // The Device Farm test host sets neither CI nor CODEBUILD_BUILD_ID.
    assert.equal(
      h.effectiveHealingMode(heal, { DEVICEFARM_TEST_PACKAGE_PATH: "/tmp/tests" }),
      "suggest",
    );
    assert.equal(h.effectiveHealingMode(heal, { CI: "false" }), "heal");
    assert.equal(h.effectiveHealingMode(settings, { IGS_SELF_HEALING_MODE: "heal" }), "heal");
    assert.equal(
      h.effectiveHealingMode(settings, { IGS_SELF_HEALING_MODE: "heal", CI: "true" }),
      "suggest",
    );
    assert.equal(h.effectiveHealingMode(settings, { IGS_SELF_HEALING_MODE: "off" }), "off");
    assert.throws(
      () => h.effectiveHealingMode(settings, { IGS_SELF_HEALING_MODE: "yes" }),
      /must be one of/,
    );
    // Asking for healing without a backend stays off.
    assert.equal(
      h.effectiveHealingMode({ ...settings, backend: null }, { IGS_SELF_HEALING_MODE: "heal" }),
      "off",
    );
  });

  test(`${name}: proposeHeal — sanitized request, schema, usage recorded`, async () => {
    const { calls, usageLogFile } = setup(h, [
      reply({ strategy: "accessibilityId", value: "Save site" }),
    ]);
    const p = await h.proposeHeal(EVIDENCE);
    assert.equal(p.ok, true);
    assert.equal(p.source, "ai");
    assert.equal(p.result.value, "Save site");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].system, h.HEAL_SYSTEM_PROMPT);
    assert.deepEqual(calls[0].schema, h.HEAL_RESULT_SCHEMA);
    assert.ok(!calls[0].user.includes("jane@example.test"));
    assert.equal(
      JSON.parse(calls[0].user).screen,
      "com.igs.capture/.StudyListActivity (Study #####)",
    );
    const [u] = lines(usageLogFile);
    assert.equal(u.operation, h.HEAL_USAGE_OPERATION);
    assert.equal(u.phase, h.HEAL_USAGE_PHASE);
    assert.equal(u.model, "fake-model");
    assert.equal(u.input_units, 120);
    assert.equal(u.output_units, 30);
    assert.equal(u.error, null);
  });

  test(`${name}: proposeHeal — a verified heal is reused from the cache without an AI call`, async () => {
    const { calls, settings, dir } = setup(h, [
      reply({ strategy: "accessibilityId", value: "Save site" }),
    ]);
    const first = await h.proposeHeal(EVIDENCE);
    assert.equal(first.source, "ai");
    h.rememberHeal(first.cacheKey, first.result);
    const second = await h.proposeHeal(EVIDENCE);
    assert.equal(second.ok, true);
    assert.equal(second.source, "cache");
    assert.equal(calls.length, 1);
    // skipCache (the cached fix no longer matched the page) asks the backend again.
    await h.proposeHeal(EVIDENCE, undefined, { skipCache: true });
    assert.equal(calls.length, 2);
    // A different step description on the same screen reuses nothing; a different locator, a
    // different platform or a different screen is a different entry.
    assert.notEqual(
      h.healCacheKey("android", "s", "//a", "Click"),
      h.healCacheKey("android", "s", "//b", "Click"),
    );
    assert.notEqual(
      h.healCacheKey("android", "s", "//a", "Click"),
      h.healCacheKey("ios", "s", "//a", "Click"),
    );
    assert.notEqual(
      h.healCacheKey("android", "s1", "//a", "Click"),
      h.healCacheKey("android", "s2", "//a", "Click"),
    );
    await h.proposeHeal({ ...EVIDENCE, platform: "ios" });
    assert.equal(calls.length, 3, "another platform is not served from the cache");
    // Expiry.
    const cache = h.createHealCache(path.join(dir, h.HEAL_CACHE_FILE), settings.cacheTtlMs);
    assert.ok(cache.get(first.cacheKey));
    assert.equal(cache.get(first.cacheKey, Date.now() + settings.cacheTtlMs + 1), null);
  });

  test(`${name}: proposeHeal — cacheTtlMs 0 never caches`, async () => {
    const r = reply({ strategy: "accessibilityId", value: "Save site" });
    const { calls, dir } = setup(h, [r, r], { cacheTtlMs: 0 });
    const first = await h.proposeHeal(EVIDENCE);
    h.rememberHeal(first.cacheKey, first.result);
    assert.equal((await h.proposeHeal(EVIDENCE)).source, "ai");
    assert.equal(calls.length, 2);
    assert.equal(fs.existsSync(path.join(dir, h.HEAL_CACHE_FILE)), false);
  });

  test(`${name}: proposeHeal — no candidate, invented value and backend errors are rejections, never throws`, async () => {
    const { usageLogFile } = setup(h, [
      reply({ value: "", reasoning: "nothing like a save button" }),
      reply({ strategy: "accessibilityId", value: "made-up-id" }),
      new Error("429 rate limited"),
      "not json at all",
    ]);
    const none = await h.proposeHeal(EVIDENCE);
    assert.deepEqual(
      [none.ok, none.reason, none.message],
      [false, "no_candidate", "nothing like a save button"],
    );
    const invented = await h.proposeHeal(EVIDENCE);
    assert.deepEqual([invented.ok, invented.reason], [false, "ungrounded"]);
    assert.match(invented.message, /"made-up-id" does not fit this android screen/);
    const failed = await h.proposeHeal(EVIDENCE);
    assert.deepEqual(
      [failed.ok, failed.reason, failed.message],
      [false, "healer_error", "429 rate limited"],
    );
    const garbage = await h.proposeHeal(EVIDENCE);
    assert.equal(garbage.reason, "healer_error");
    // The failed call is in the usage log with its error.
    assert.deepEqual(
      lines(usageLogFile).map((u) => u.error),
      [null, null, "429 rate limited", null],
    );
  });

  test(`${name}: heal log — one JSON line per event; a write failure never throws`, () => {
    const { dir } = setup(h, []);
    const event = {
      mode: "suggest",
      outcome: "suggested",
      source: "ai",
      platform: "android",
      screen: "s",
      failedDescription: "d",
      failedLocator: "l",
      strategy: "accessibilityId",
      value: "v",
      reasoning: "r",
      backend: "fake",
      model: "m",
      error: null,
      screenshot: null,
    };
    h.recordHealEvent(event);
    const [row] = lines(path.join(dir, h.HEAL_LOG_FILE));
    assert.equal(row.outcome, "suggested");
    assert.ok(!Number.isNaN(Date.parse(row.ts)));
    h.appendHealEvent(dir, event); // a directory: the write fails, and is only logged
  });

  test(`${name}: anthropic backend — request shape, reply, usage`, async () => {
    const requests = [];
    const fetch = async (url, init) => {
      requests.push({
        url: String(url),
        headers: new Headers(init.headers),
        body: JSON.parse(init.body),
      });
      return new Response(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-test",
          content: [
            { type: "text", text: reply({ strategy: "accessibilityId", value: "Save site" }) },
          ],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 812, output_tokens: 64 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const client = new Anthropic({ apiKey: "sk-test-not-real", fetch, maxRetries: 0 });
    const backend = a.createAnthropicHealer({ model: "claude-test", client });
    assert.equal(backend.name, "anthropic");
    assert.equal(backend.model, "claude-test");
    const req = h.buildHealRequest(h.sanitizeEvidence(EVIDENCE));
    const out = await backend.complete(req);
    assert.deepEqual(out.usage, { input_units: 812, output_units: 64 });
    assert.equal(h.parseHealReply(out.text).value, "Save site");
    const [sent] = requests;
    assert.match(sent.url, /\/v1\/messages$/);
    assert.equal(sent.headers.get("x-api-key"), "sk-test-not-real");
    assert.ok(sent.headers.get("anthropic-version"));
    assert.equal(sent.body.model, "claude-test");
    assert.equal(sent.body.system, h.HEAL_SYSTEM_PROMPT);
    assert.deepEqual(sent.body.output_config, {
      format: { type: "json_schema", schema: h.HEAL_RESULT_SCHEMA },
      effort: "low",
    });
    assert.equal(sent.body.messages[0].content, req.user);

    await a.createAnthropicHealer({ model: "claude-test", client, effort: null }).complete(req);
    assert.equal("effort" in requests[1].body.output_config, false);
    assert.throws(() => a.createAnthropicHealer({}), /model is required/);
  });

  test(`${name}: anthropic backend — refusal, truncation and HTTP errors are errors`, async () => {
    const respond =
      (body, status = 200) =>
      async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
    const msg = (stop_reason, text = "{}") => ({
      id: "m",
      type: "message",
      role: "assistant",
      model: "x",
      content: [{ type: "text", text }],
      stop_reason,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const run = (fetch) =>
      a
        .createAnthropicHealer({
          model: "x",
          client: new Anthropic({ apiKey: "k", fetch, maxRetries: 0 }),
        })
        .complete(h.buildHealRequest(EVIDENCE));
    await assert.rejects(run(respond(msg("refusal"))), /declined/);
    await assert.rejects(run(respond(msg("max_tokens"))), /cut off/);
    await assert.rejects(run(respond(msg("end_turn", "  "))), /no text/);
    await assert.rejects(
      run(
        respond({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }, 429),
      ),
      /slow down/,
    );
  });
}

test("the /healing entry point never loads the AI SDK", () => {
  const probe = [
    "require(process.argv[1]);",
    "const loaded = Object.keys(require.cache).filter((k) => k.includes('@anthropic-ai'));",
    "process.stdout.write(String(loaded.length));",
  ].join("");
  const out = execFileSync(process.execPath, ["-e", probe, path.join(ROOT, "dist", "index.js")], {
    encoding: "utf8",
  });
  assert.equal(out, "0");
});

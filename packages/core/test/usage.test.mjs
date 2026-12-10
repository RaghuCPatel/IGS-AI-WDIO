// Usage tracker: recorder, aggregator, server and CLI, against the built package (CJS + ESM).
// Run after `npm run build`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cjs = require(path.join(ROOT, "dist", "usage", "index.js"));
const esm = await import(pathToFileURL(path.join(ROOT, "dist", "usage", "index.mjs")).href);
const BIN = path.join(ROOT, "bin", "igs-usage.mjs");

const RATES = {
  "model-a": { input_rate_per_unit: 0.001, output_rate_per_unit: 0.002 },
  "model-b": { input_rate_per_unit: 0.01, output_rate_per_unit: 0 },
};

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "igs-usage-"));
  return { dir, log: path.join(dir, "logs", "usage.jsonl") };
}

const lines = (file) => fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
const close = (got, want) => assert.ok(Math.abs(got - want) < 1e-12, `${got} ≈ ${want}`);

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: record appends one JSON line per call with the computed cost`, () => {
    const { log } = tmp();
    const rec = u.createUsageRecorder({ logFile: log, rates: RATES });
    rec.record({
      operation: "op1",
      model: "model-a",
      phase: "plan",
      input_units: 100,
      output_units: 50,
    });
    rec.record({
      operation: "op1",
      model: "model-b",
      input_units: 10,
      cache_hit: true,
      error: "boom",
    });
    const [a, b] = lines(log).map((l) => JSON.parse(l));
    assert.deepEqual(Object.keys(a), [
      "ts",
      "operation",
      "model",
      "phase",
      "input_units",
      "output_units",
      "cost",
      "cache_hit",
      "duration_ms",
      "error",
    ]);
    close(a.cost, 100 * 0.001 + 50 * 0.002);
    assert.equal(a.phase, "plan");
    assert.equal(a.error, null);
    assert.ok(!Number.isNaN(Date.parse(a.ts)));
    close(b.cost, 0.1);
    assert.equal(b.phase, null);
    assert.equal(b.cache_hit, true);
    assert.equal(b.error, "boom");
  });

  test(`${name}: a model without a rate records cost null, never a guess`, () => {
    const { log } = tmp();
    const r = u.createUsageRecorder({ logFile: log, rates: RATES }).record({
      operation: "op",
      model: "unpriced",
      input_units: 5,
    });
    assert.equal(r.cost, null);
    assert.equal(JSON.parse(lines(log)[0]).cost, null);
    // Inherited keys are not rates.
    assert.equal(u.computeUsageCost(RATES, "toString", 1, 1), null);
  });

  test(`${name}: invalid entries are rejected`, () => {
    const rec = u.createUsageRecorder({ logFile: tmp().log, rates: RATES });
    assert.throws(() => rec.record({ operation: "", model: "model-a" }), /operation/);
    assert.throws(
      () => rec.record({ operation: "op", model: "model-a", input_units: -1 }),
      /input_units/,
    );
    assert.throws(
      () => rec.record({ operation: "op", model: "model-a", output_units: NaN }),
      /output_units/,
    );
  });

  test(`${name}: a file ending mid-line gets a newline before the next record`, () => {
    const { log } = tmp();
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.writeFileSync(log, '{"operation":"op","model":"model-a","input_un');
    u.createUsageRecorder({ logFile: log, rates: RATES }).record({
      operation: "op2",
      model: "model-a",
    });
    const s = u.summarizeUsage(log);
    assert.equal(s.totals.calls, 1);
    assert.equal(s.skipped_lines, 1);
    assert.equal(s.recent[0].operation, "op2");
  });

  test(`${name}: rate table file — missing is empty, malformed throws`, () => {
    const { dir } = tmp();
    assert.deepEqual(u.loadUsageRates(path.join(dir, "none.json")), {});
    const bad = path.join(dir, "bad.json");
    fs.writeFileSync(bad, '{"m": {"input_rate_per_unit": "1", "output_rate_per_unit": 1}}');
    assert.throws(() => u.loadUsageRates(bad), /"m" needs non-negative numbers/);
    fs.writeFileSync(bad, "{not json");
    assert.throws(() => u.loadUsageRates(bad), /not valid JSON/);
    const good = path.join(dir, "rates.json");
    fs.writeFileSync(good, JSON.stringify(RATES));
    const r = u
      .createUsageRecorder({ logFile: path.join(dir, "u.jsonl"), ratesFile: good })
      .record({ operation: "op", model: "model-b", input_units: 3 });
    close(r.cost, 0.03);
  });

  test(`${name}: track records success with units, and failure with the error (then rethrows)`, async () => {
    const { log } = tmp();
    const rec = u.createUsageRecorder({ logFile: log, rates: RATES });
    const out = await rec.track(
      { operation: "ask", model: "model-a", phase: "author" },
      async () => ({ text: "hi", usage: { in: 10, out: 20 } }),
      (r) => ({ input_units: r.usage.in, output_units: r.usage.out, cache_hit: true }),
    );
    assert.equal(out.text, "hi");
    await assert.rejects(
      rec.track({ operation: "ask", model: "model-a" }, async () => {
        throw new Error("rate limited");
      }),
      /rate limited/,
    );
    const [ok, failed] = lines(log).map((l) => JSON.parse(l));
    assert.equal(ok.input_units, 10);
    assert.equal(ok.output_units, 20);
    assert.equal(ok.cache_hit, true);
    assert.equal(ok.error, null);
    assert.ok(ok.duration_ms >= 0);
    assert.equal(failed.error, "rate limited");
    assert.equal(failed.input_units, 0);
  });

  test(`${name}: track never changes fn's outcome when the log can't be written`, async () => {
    const { dir } = tmp();
    // The log path is a directory, so every append fails.
    const rec = u.createUsageRecorder({ logFile: dir, rates: RATES });
    assert.equal(await rec.track({ operation: "op", model: "model-a" }, () => 42), 42);
  });

  test(`${name}: summarize — totals, three breakdowns, unknown cost excluded and counted`, () => {
    const { log } = tmp();
    const rec = u.createUsageRecorder({ logFile: log, rates: RATES });
    rec.record({
      operation: "plan",
      model: "model-a",
      phase: "p1",
      input_units: 1000,
      output_units: 500,
    });
    rec.record({
      operation: "plan",
      model: "model-b",
      phase: "p1",
      input_units: 100,
      cache_hit: true,
    });
    rec.record({
      operation: "author",
      model: "unpriced",
      phase: "p2",
      input_units: 7,
      output_units: 3,
    });
    rec.record({ operation: "author", model: "model-a", error: "x" });
    fs.appendFileSync(log, 'not json\n[1,2]\n\n{"no":"fields"}\n');

    const s = u.summarizeUsage(log);
    assert.equal(s.totals.calls, 4);
    assert.equal(s.totals.input_units, 1107);
    assert.equal(s.totals.output_units, 503);
    close(s.totals.cost, 1 + 1 + 1 + 0);
    assert.equal(s.totals.unknown_cost_calls, 1);
    assert.equal(s.totals.cache_hits, 1);
    close(s.totals.cache_hit_rate, 0.25);
    assert.equal(s.totals.errors, 1);
    assert.equal(s.skipped_lines, 3);

    assert.deepEqual(Object.keys(s.by_operation).sort(), ["author", "plan"]);
    assert.equal(s.by_operation.plan.calls, 2);
    close(s.by_operation.plan.cost, 3);
    assert.equal(s.by_operation.author.unknown_cost_calls, 1);
    assert.deepEqual(Object.keys(s.by_model).sort(), ["model-a", "model-b", "unpriced"]);
    assert.equal(s.by_model.unpriced.cost, 0);
    assert.equal(s.by_model.unpriced.unknown_cost_calls, 1);
    assert.deepEqual(Object.keys(s.by_phase).sort(), [u.NO_PHASE, "p1", "p2"].sort());
    assert.equal(s.by_phase[u.NO_PHASE].calls, 1);
    // Every breakdown entry has the same shape as the totals.
    assert.deepEqual(Object.keys(s.by_phase.p1), Object.keys(s.totals));
  });

  test(`${name}: summarize — recent is most-recent-first and limit is clamped`, () => {
    const { log } = tmp();
    const rec = u.createUsageRecorder({ logFile: log, rates: RATES });
    for (let i = 1; i <= 5; i++) rec.record({ operation: `op${i}`, model: "model-a" });
    assert.deepEqual(
      u.summarizeUsage(log, { limit: 2 }).recent.map((r) => r.operation),
      ["op5", "op4"],
    );
    assert.equal(u.summarizeUsage(log, { limit: 0 }).recent.length, 0);
    assert.equal(u.summarizeUsage(log, { limit: -3 }).recent.length, 0);
    assert.equal(u.summarizeUsage(log, { limit: NaN }).recent.length, 5);
    assert.equal(u.summarizeUsage(log).totals.calls, 5);
  });

  test(`${name}: summarize — a missing log is an empty summary; odd keys are safe`, () => {
    const { log } = tmp();
    const empty = u.summarizeUsage(log);
    assert.equal(empty.totals.calls, 0);
    assert.equal(empty.totals.cache_hit_rate, 0);
    assert.deepEqual(empty.recent, []);
    u.createUsageRecorder({ logFile: log, rates: RATES }).record({
      operation: "__proto__",
      model: "constructor",
    });
    const s = u.summarizeUsage(log);
    assert.equal(s.by_operation["__proto__"].calls, 1);
    assert.equal(s.by_model.constructor.calls, 1);
    assert.equal({}.calls, undefined); // Object.prototype untouched
    assert.equal(JSON.parse(JSON.stringify(s)).by_model.constructor.calls, 1);
  });

  test(`${name}: the accumulator increments one key of a bucket`, () => {
    const bucket = u.newBreakdown();
    const r = u.parseUsageLine(
      JSON.stringify({ operation: "o", model: "m", input_units: 2, cost: 0.5 }),
    );
    u.accumulateUsage(bucket, "k", r);
    u.accumulateUsage(bucket, "k", { ...r, cost: null });
    assert.equal(bucket.k.calls, 2);
    assert.equal(bucket.k.input_units, 4);
    assert.equal(bucket.k.cost, 0.5);
    assert.equal(bucket.k.unknown_cost_calls, 1);
  });
}

// Runs the dashboard's inline script against a minimal DOM stub (append returns undefined, as the
// real one does) and a canned summary, and returns what it rendered. No browser needed.
async function renderDashboard(summary) {
  class Node {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.textContent = "";
      this.hidden = false;
      this.className = "";
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes) {
      this.children = nodes;
    }
    addEventListener() {}
    get text() {
      return [this.textContent, ...this.children.map((c) => c.text)].join(" ");
    }
  }
  const byId = new Map();
  const document = {
    createElement: (tag) => new Node(tag),
    getElementById: (id) => byId.get(id) ?? byId.set(id, new Node(id)).get(id),
  };
  const fetch = async () => ({ ok: true, json: async () => summary });
  const script = esm.USAGE_DASHBOARD_HTML.match(/<script>([\s\S]*)<\/script>/)[1];
  new Function("document", "fetch", script)(document, fetch);
  await new Promise((r) => setTimeout(r, 0));
  return document;
}

test("dashboard: renders tiles, the unknown-cost note and both tables from one response", async () => {
  const { log } = tmp();
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  rec.record({ operation: "plan", model: "model-a", input_units: 1000, cache_hit: true });
  rec.record({ operation: "author", model: "unpriced", input_units: 5 });
  rec.record({ operation: "author", model: "unpriced", input_units: 5 });
  const doc = await renderDashboard(esm.summarizeUsage(log));
  const error = doc.getElementById("error");
  assert.ok(!error.textContent, `render error: ${error.textContent}`);
  assert.equal(doc.getElementById("tiles").children.length, 5);
  assert.match(doc.getElementById("tiles").text, /Requests 3 3 records/);
  assert.match(doc.getElementById("tiles").text, /Active time <1 m 0 named people/);
  // No prompt-cache units here, so the fourth tile is the cache-hit rate.
  assert.match(doc.getElementById("tiles").text, /Cache-hit rate 33\.3%/);
  const note = doc.getElementById("unknown");
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /^2 records have an unknown cost/);
  const ops = doc.getElementById("by-operation").text;
  assert.match(ops, /By skill \/ operation/);
  assert.match(ops, /plan/);
  assert.match(ops, /author/);
  assert.match(ops, /2 unpriced/);
  assert.match(ops, /Cache hits/, "shown when some record reported a cache hit");
  assert.match(doc.getElementById("by-model").text, /unpriced/);
  assert.equal(doc.getElementById("runs").hidden, true, "no run ids, no runs table");

  const empty = await renderDashboard(esm.summarizeUsage(tmp().log));
  assert.equal(empty.getElementById("unknown").hidden, true);
  assert.match(empty.getElementById("by-model").text, /Nothing recorded for this view/);
});

test("server: GET /usage/summary, the dashboard, 404 and 405", async () => {
  const { log } = tmp();
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  rec.record({ operation: "a", model: "model-a", input_units: 10 });
  rec.record({ operation: "b", model: "unpriced", input_units: 10 });
  const { server, url } = await esm.startUsageServer({ logFile: log, port: 0 });
  try {
    const res = await fetch(new URL("usage/summary?limit=1", url));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const s = await res.json();
    assert.equal(s.totals.calls, 2);
    assert.equal(s.totals.unknown_cost_calls, 1);
    assert.deepEqual(
      s.recent.map((r) => r.operation),
      ["b"],
    );
    for (const k of ["by_operation", "by_model", "by_phase"]) assert.ok(s[k]);

    // Fresh read on every request — no caching.
    rec.record({ operation: "c", model: "model-a" });
    assert.equal((await (await fetch(new URL("usage/summary", url))).json()).totals.calls, 3);

    const page = await fetch(url);
    assert.match(page.headers.get("content-type"), /text\/html/);
    const html = await page.text();
    assert.match(html, /fetch\("usage\/summary\?" \+ query\(\)/);
    assert.match(html, /id="filters"/);
    assert.match(html, /id="refresh"/);
    assert.equal((await fetch(new URL("nope", url))).status, 404);
    assert.equal((await fetch(new URL("usage/summary", url), { method: "POST" })).status, 405);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("cli: record then summary, and bad arguments exit 2", () => {
  const { dir, log } = tmp();
  const rates = path.join(dir, "rates.json");
  fs.writeFileSync(rates, JSON.stringify(RATES));
  const run = (...args) => execFileSync(process.execPath, [BIN, ...args], { encoding: "utf8" });
  const rec = JSON.parse(
    run(
      "record",
      "--operation",
      "cli-op",
      "--model",
      "model-a",
      "--phase",
      "p",
      "--input",
      "10",
      "--output",
      "5",
      "--cache-hit",
      "--log",
      log,
      "--rates",
      rates,
    ),
  );
  close(rec.cost, 0.02);
  assert.equal(rec.cache_hit, true);
  const s = JSON.parse(run("summary", "--log", log, "--limit", "5"));
  assert.equal(s.totals.calls, 1);
  assert.equal(s.by_phase.p.calls, 1);
  const status = (...args) => {
    try {
      execFileSync(process.execPath, [BIN, ...args], { stdio: "pipe" });
      return 0;
    } catch (e) {
      return e.status;
    }
  };
  assert.equal(status("record", "--operation", "x", "--log", log), 2);
  assert.equal(
    status("record", "--operation", "x", "--model", "m", "--input", "abc", "--log", log),
    2,
  );
  assert.equal(status("bogus"), 2);
});

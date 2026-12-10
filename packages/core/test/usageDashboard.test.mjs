// Usage dashboard for skill runs (STATUS.md B13) and its review fixes: the runs list and
// `requests` on both builds, strict date filters, story filters through the endpoint and the CLI,
// no raw branch patterns over HTTP, and the page script (text-only output, local-day dates, the
// error path, the unpriced cost text). Runs against the built package. Run after `npm run build`.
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
const RATES = { "model-a": { input_rate_per_unit: 1, output_rate_per_unit: 1 } };
const tmpLog = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "igs-dash-")), "u.jsonl");

/** Writes raw lines (so a record can have an odd or missing ts) and returns the log path. */
function rawLog(records) {
  const log = tmpLog();
  const base = {
    phase: null,
    input_units: 1,
    output_units: 0,
    cost: 1,
    cache_hit: false,
    duration_ms: 0,
    error: null,
  };
  fs.writeFileSync(
    log,
    records.map((r) => JSON.stringify({ ...base, model: "model-a", ...r })).join("\n") + "\n",
  );
  return log;
}

for (const [name, u] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: runs — requests from sources, first/last by instant, invalid times last`, () => {
    const log = rawLog([
      {
        operation: "plan",
        run_id: "a/plan",
        ts: "2026-10-01T10:00:00.000Z",
        sources: [["m1"], ["m2"]],
      },
      // Same second, other spelling: as text "…00Z" > "…00.000Z"; as an instant they're equal.
      { operation: "plan", run_id: "a/plan", ts: "2026-10-01T10:00:00Z" },
      { operation: "plan", run_id: "a/plan", ts: "2026-10-01T15:30:00+05:30" }, // = 10:00Z
      { operation: "plan", run_id: "a/plan", ts: "2026-10-01T09:00:00Z" },
      { operation: "plan", run_id: "a/plan", ts: "" }, // no time: counted, never first or last
      { operation: "review", run_id: "b/review", ts: "not a time" },
      { operation: "review", run_id: "c/review", ts: "2026-10-02T08:00:00+02:00" }, // = 06:00Z
    ]);
    const s = u.summarizeUsage(log);
    assert.deepEqual(
      s.runs.map((r) => r.run_id),
      ["c/review", "a/plan", "b/review"],
    );
    const plan = s.runs[1];
    assert.equal(plan.first_ts, "2026-10-01T09:00:00Z");
    assert.equal(Date.parse(plan.last_ts), Date.parse("2026-10-01T10:00:00Z"));
    assert.equal(plan.stats.calls, 5);
    assert.equal(plan.stats.requests, 2 + 1 + 1 + 1 + 1);
    assert.equal(s.runs[2].first_ts, "");
    assert.equal(s.runs[2].last_ts, "");
  });

  test(`${name}: dates — only a real calendar day or a zoned ISO date-time`, () => {
    const log = rawLog([
      { operation: "o", ts: "2026-10-01T23:59:59Z" },
      { operation: "o", ts: "2026-10-02T00:00:00Z" },
      { operation: "o", ts: "" },
      { operation: "o", ts: "garbage" },
    ]);
    const calls = (o) => u.summarizeUsage(log, o).totals.calls;
    assert.equal(calls({}), 4);
    // A date-only until includes the whole UTC day; records without a time are left out.
    assert.equal(calls({ until: "2026-10-01" }), 1);
    assert.equal(calls({ since: "2026-10-02" }), 1);
    // A date-time until is exclusive and exact.
    assert.equal(calls({ until: "2026-10-02T00:00:00Z" }), 1);
    assert.equal(calls({ until: "2026-10-02T00:00:00.001Z" }), 2);
    assert.equal(calls({ since: "2026-10-02T05:30:00+05:30" }), 1, "an offset is honoured");
    for (const bad of [
      "1",
      "2026",
      "10/05/2026",
      "2026-02-31",
      "2026-13-01",
      "2026-10-05T10:00:00",
      "yesterday",
    ]) {
      assert.throws(() => u.summarizeUsage(log, { since: bad }), /since must be a date/, bad);
      assert.throws(() => u.resolveSummaryFilters({ until: bad }), /until must be a date/, bad);
    }
  });

  test(`${name}: story filter — escaped, anchored, reported, exclusive with branch`, () => {
    const log = rawLog([
      { operation: "o", run_id: "1/o", branch: "story/PROJ-1-login", ts: "2026-10-01T00:00:00Z" },
      { operation: "o", run_id: "2/o", branch: "story/PROJ-1", ts: "2026-10-01T00:00:00Z" },
      { operation: "o", run_id: "3/o", branch: "story/PROJ-10-other", ts: "2026-10-01T00:00:00Z" },
      { operation: "o", run_id: "4/o", branch: "story/PROJx1-dot", ts: "2026-10-01T00:00:00Z" },
    ]);
    const s = u.summarizeUsage(log, { story: "PROJ-1" });
    assert.equal(s.totals.calls, 2);
    assert.equal(s.story, "PROJ-1");
    assert.equal(s.branch_pattern, "^[^/]+/PROJ-1(-|$)"); // any <prefix>/<KEY> since core 0.13.0
    assert.equal(u.summarizeUsage(log, { story: "PROJ.1" }).totals.calls, 0);
    assert.equal(
      u.summarizeUsage(log, { story: "  " }).totals.calls,
      4,
      "a blank story is no filter",
    );
    assert.throws(
      () => u.summarizeUsage(log, { story: "PROJ-1", branch: "x" }),
      /story or a branch/,
    );
  });
}

test("server: story and dates filter; branch patterns and bad dates are a 400", async () => {
  const log = rawLog([
    { operation: "a", run_id: "1/a", branch: "story/PROJ-1-x", ts: "2026-10-01T10:00:00Z" },
    { operation: "b", run_id: "2/b", branch: "story/PROJ-10-y", ts: "2026-10-03T10:00:00Z" },
  ]);
  const { server, url } = await esm.startUsageServer({ logFile: log, port: 0 });
  try {
    const get = async (q) => {
      const res = await fetch(new URL(`usage/summary?${q}`, url));
      return { status: res.status, body: await res.json() };
    };
    const story = await get("story=PROJ-1");
    assert.deepEqual(
      story.body.runs.map((r) => r.run_id),
      ["1/a"],
      "PROJ-1 must not pick up PROJ-10",
    );
    assert.equal((await get("since=2026-10-02T00:00:00Z")).body.totals.calls, 1);
    for (const bad of [
      "branch=(a*)*b",
      "branch=^story/",
      "since=2026-02-31",
      "since=2026-10-05T10:00:00",
      "until=1",
      `story=${"x".repeat(101)}`,
    ]) {
      const r = await get(bad);
      assert.equal(r.status, 400, bad);
      assert.match(
        r.body.error,
        /branch patterns are not accepted|must be a date|at most 100/,
        bad,
      );
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("cli: --story keeps PROJ-1 apart from PROJ-10; a zoneless date-time exits 2; --branch still works", () => {
  const log = rawLog([
    { operation: "a", run_id: "1/a", branch: "story/PROJ-1-x", ts: "2026-10-01T10:00:00Z" },
    { operation: "b", run_id: "2/b", branch: "story/PROJ-10-y", ts: "2026-10-03T10:00:00Z" },
  ]);
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [BIN, "summary", "--log", log, ...args], { encoding: "utf8" }),
    );
  assert.deepEqual(
    run("--story", "PROJ-1").runs.map((r) => r.run_id),
    ["1/a"],
  );
  assert.equal(run("--branch", "^story/PROJ-10(-|$)").totals.calls, 1);
  const status = (...args) => {
    try {
      execFileSync(process.execPath, [BIN, "summary", "--log", log, ...args], { stdio: "pipe" });
      return 0;
    } catch (e) {
      return e.status;
    }
  };
  assert.equal(status("--since", "2026-10-05T10:00:00"), 2);
  assert.equal(status("--until", "2026-02-31"), 2);
});

// ---- the page script, run against a minimal DOM stub ---------------------------------------

/**
 * Runs the dashboard script with `fetchImpl` and input values preset (as the browser would
 * have them), and returns the stub document plus the URLs the script fetched.
 */
async function runPage(fetchImpl, inputs = {}) {
  class Node {
    constructor() {
      this.children = [];
      this.textContent = "";
      this.hidden = false;
      this.value = "";
      this.listeners = {};
    }
    append(...n) {
      this.children.push(...n);
    }
    replaceChildren(...n) {
      this.children = n;
    }
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    }
    get text() {
      return [this.textContent, ...this.children.map((c) => c.text)].join(" ");
    }
  }
  const nodes = new Map();
  const document = {
    createElement: () => new Node(),
    getElementById: (id) => nodes.get(id) ?? nodes.set(id, new Node()).get(id),
  };
  for (const [id, v] of Object.entries(inputs)) document.getElementById(id).value = v;
  const fetched = [];
  const fetch = async (u) => {
    fetched.push(u);
    return fetchImpl(u);
  };
  const script = esm.USAGE_DASHBOARD_HTML.match(/<script>([\s\S]*)<\/script>/)[1];
  new Function("document", "fetch", script)(document, fetch);
  await new Promise((r) => setTimeout(r, 0));
  return { doc: document, fetched };
}

const ok = (summary) => async () => ({ ok: true, status: 200, json: async () => summary });

test("page: log text is shown as text, never parsed as HTML", async () => {
  const log = tmpLog();
  esm.createUsageRecorder({ logFile: log, rates: RATES }).record({
    operation: '<img src=x onerror="alert(1)">',
    model: "model-a",
    run_id: "r/<b>bold</b>",
    branch: "story/<script>",
  });
  const { doc } = await runPage(ok(esm.summarizeUsage(log)));
  assert.match(doc.getElementById("runs").text, /<img src=x onerror="alert\(1\)">/);
  assert.match(doc.getElementById("runs").text, /story\/<script>/);
  // The script only ever sets textContent / value: no innerHTML or insertAdjacentHTML anywhere.
  assert.doesNotMatch(
    esm.USAGE_DASHBOARD_HTML,
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
  );
});

test("page: From / To are local days; the query carries story, since, until and limit=0", async () => {
  const { fetched } = await runPage(ok(esm.summarizeUsage(tmpLog())), {
    "f-story": " PROJ-12 ",
    "f-from": "2026-10-05",
    "f-to": "2026-10-06",
  });
  const q = new URLSearchParams(fetched[0].split("?")[1]);
  assert.equal(q.get("story"), "PROJ-12");
  assert.equal(q.get("limit"), "0");
  assert.equal(q.get("since"), new Date(2026, 9, 5).toISOString(), "local midnight of From");
  assert.equal(q.get("until"), new Date(2026, 9, 7).toISOString(), "local midnight after To");
});

test("page: a failed request clears the old figures and shows the reason", async () => {
  const bad = await runPage(async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: "since must be a date" }),
  }));
  assert.equal(bad.doc.getElementById("error").hidden, false);
  assert.match(bad.doc.getElementById("error").textContent, /since must be a date/);
  assert.equal(bad.doc.getElementById("tiles").children.length, 0);
  assert.equal(bad.doc.getElementById("runs").hidden, true);

  const notJson = await runPage(async () => ({
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError("Unexpected token <");
    },
  }));
  assert.match(notJson.doc.getElementById("error").textContent, /HTTP 502/);

  const backwards = await runPage(ok(esm.summarizeUsage(tmpLog())), {
    "f-from": "2026-10-06",
    "f-to": "2026-10-05",
  });
  assert.equal(backwards.fetched.length, 0, "no request for an impossible range");
  assert.match(backwards.doc.getElementById("error").textContent, /To is before From/);
});

test("page: unpriced costs read '≥ …', with the count on the tile's sub line", async () => {
  const log = tmpLog();
  const rec = esm.createUsageRecorder({ logFile: log, rates: RATES });
  rec.record({ operation: "a", model: "model-a", input_units: 3, run_id: "r/a" });
  rec.record({ operation: "a", model: "unpriced", input_units: 3, run_id: "r/a" });
  const { doc } = await runPage(ok(esm.summarizeUsage(log, { story: undefined })), {
    "f-story": "",
  });
  const tiles = doc.getElementById("tiles");
  const costTile = tiles.children[1];
  assert.equal(costTile.children[1].textContent, "≥ $3.00");
  assert.match(costTile.children[2].textContent, /^1 unpriced record not in the total$/);
  assert.match(doc.getElementById("runs").text, /≥ \$3\.00 \(1 unpriced\)/);
});

test("page: the meta line names the story and the dates in view", async () => {
  const log = rawLog([
    { operation: "o", run_id: "1/o", branch: "story/PROJ-1-x", ts: "2026-10-05T10:00:00Z" },
  ]);
  const { doc } = await runPage(ok(esm.summarizeUsage(log, { story: "PROJ-1" })), {
    "f-story": "PROJ-1",
    "f-from": "2026-10-01",
  });
  assert.match(doc.getElementById("meta").textContent, /story PROJ-1 · 2026-10-01 to now/);
});

test("page: layout keeps a phone free of sideways scrolling, and dates follow dark mode", () => {
  const css = esm.USAGE_DASHBOARD_HTML;
  assert.match(css, /color-scheme: light dark/);
  assert.match(css, /\.tiles \{[^}]*minmax\(min\(200px, 100%\), 1fr\)/);
  assert.match(css, /\.tables \{[^}]*minmax\(min\(320px, 100%\), 1fr\)/);
  assert.match(css, /\.tile \.value \{[^}]*overflow-wrap: anywhere/);
});

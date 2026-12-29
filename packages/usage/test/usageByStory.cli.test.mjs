// Usage by story through the server, the CLI and the page: the branch-name filter, summary and
// import options, and the dashboard's story rows. Split from usageByStory.test.mjs for its size
// (IGS review AR-165, AR165-029).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { esm, BIN, tmpDir, MIN, rawLog, transcriptDir } from "./usageByStoryFixtures.mjs";

test("server: branch_name filters exactly; an over-long one is a 400", async () => {
  const log = rawLog([
    { operation: "a", branch: "chore/a.b", ts: "2026-10-01T00:00:00Z" },
    { operation: "b", branch: "chore/aXb", ts: "2026-10-01T00:00:00Z" },
  ]);
  const { server, url } = await esm.startUsageServer({ logFile: log, port: 0 });
  try {
    const ok = await fetch(new URL("usage/summary?branch_name=chore%2Fa.b", url));
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.totals.calls, 1);
    assert.equal(body.branch_name, "chore/a.b");
    const long = await fetch(new URL(`usage/summary?branch_name=${"x".repeat(201)}`, url));
    assert.equal(long.status, 400);
    const both = await fetch(new URL("usage/summary?branch_name=x&story=P-1", url));
    assert.equal(both.status, 400);
  } finally {
    server.close();
  }
});

test("cli: summary --branch-name and import-claude-code --user", () => {
  const log = rawLog([
    { operation: "a", branch: "chore/x", ts: "2026-10-01T00:00:00Z" },
    { operation: "b", branch: "chore/y", ts: "2026-10-01T00:00:00Z" },
  ]);
  const out = JSON.parse(
    execFileSync(process.execPath, [BIN, "summary", "--log", log, "--branch-name", "chore/x"], {
      encoding: "utf8",
    }),
  );
  assert.equal(out.totals.calls, 1);

  const dir = transcriptDir([0, 1], "story/P-2");
  const imp = path.join(tmpDir(), "i.jsonl");
  const res = JSON.parse(
    execFileSync(
      process.execPath,
      [BIN, "import-claude-code", "--transcripts", dir, "--log", imp, "--user", "cli@example.com"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ),
  );
  assert.equal(res.user, "cli@example.com");
  const rec = JSON.parse(fs.readFileSync(imp, "utf8").trim().split("\n")[0]);
  assert.equal(rec.user, "cli@example.com");
  assert.equal(rec.active_ms, MIN);
});

// --- the page --------------------------------------------------------------------------------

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

/** Every node under `node` (depth first). */
const walk = (node) => [node, ...node.children.flatMap(walk)];

function storyLog() {
  return rawLog([
    {
      operation: "detail-story",
      run_id: "s2/detail-story",
      branch: "story/PROJ-9-a",
      user: "b@x.com",
      ts: "2026-10-02T09:00:00Z",
      duration_ms: 30 * MIN,
      active_ms: 30 * MIN,
    },
    {
      operation: "plan-manual-tests",
      run_id: "s1/plan-manual-tests",
      branch: "story/PROJ-9-a",
      user: "a@x.com",
      ts: "2026-10-01T10:30:00Z",
      duration_ms: 90 * MIN,
      active_ms: 65 * MIN,
    },
    { operation: "x", run_id: "s3/x", branch: "chore/tidy", ts: "2026-10-03T08:00:00Z" },
    { operation: "y", run_id: "s4/y", ts: "2026-09-30T08:00:00Z" },
  ]);
}

test("page: Stories & branches lists each one; a click opens a story or a branch", async () => {
  const log = storyLog();
  const { doc, fetched } = await runPage(async (url) => {
    const q = new URLSearchParams(url.split("?")[1]);
    const body = esm.summarizeUsage(log, {
      story: q.get("story") ?? undefined,
      branchName: q.get("branch_name") ?? undefined,
    });
    return { ok: true, status: 200, json: async () => body };
  });
  const work = doc.getElementById("work");
  assert.equal(work.hidden, false);
  assert.match(work.text, /Stories & branches/);
  assert.match(work.text, /PROJ-9 b@x\.com, a@x\.com 2 /, "people in log order");
  assert.match(work.text, /1 h 35 m/, "65 + 30 minutes of active time");
  assert.match(work.text, /\(no branch\)/);
  assert.match(doc.getElementById("by-user").text, /By person/);
  assert.match(doc.getElementById("tiles").text, /Active time 1 h 35 m 2 named people/);

  const buttons = walk(work).filter((n) => n.listeners.click);
  assert.equal(buttons.length, 2, "the story and the branch; (no branch) isn't clickable");
  const storyButton = buttons.find((b) => b.textContent === "PROJ-9");
  storyButton.listeners.click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(new URLSearchParams(fetched.at(-1).split("?")[1]).get("story"), "PROJ-9");
  assert.equal(doc.getElementById("f-story").value, "PROJ-9");
  assert.equal(work.hidden, true, "no list inside one story");
  const runs = doc.getElementById("runs");
  assert.match(runs.text, /Timeline/);
  assert.match(runs.text, /Start End Skill Model Person Active time/);
  // Oldest first: plan-manual-tests (started 09:00Z) before detail-story (08:30Z next day).
  assert.ok(runs.text.indexOf("plan-manual-tests") < runs.text.indexOf("detail-story"));
  assert.match(runs.text, /a@x\.com 1 h 05 m/);
  assert.match(runs.text, /"\(no skill\)" is work outside a skill/);

  const branchButton = buttons.find((b) => b.textContent === "chore/tidy");
  branchButton.listeners.click();
  await new Promise((r) => setTimeout(r, 0));
  const q = new URLSearchParams(fetched.at(-1).split("?")[1]);
  assert.equal(q.get("branch_name"), "chore/tidy");
  assert.equal(q.get("story"), null, "opening a branch clears the story");
  assert.match(doc.getElementById("meta").textContent, /branch chore\/tidy/);
});

test("page: a story and a branch together is an error, with no request", async () => {
  const { doc, fetched } = await runPage(async () => ({ ok: true, json: async () => ({}) }), {
    "f-story": "PROJ-9",
    "f-branch": "chore/x",
  });
  assert.equal(fetched.length, 0);
  assert.match(doc.getElementById("error").textContent, /a story or a branch, not both/);
  assert.equal(doc.getElementById("work").hidden, true);
});

test("page: a total with older span-only records reads '≤' and says why", async () => {
  const log = rawLog([
    {
      operation: "o",
      run_id: "r/o",
      branch: "story/P-1",
      ts: "2026-10-01T10:00:00Z",
      duration_ms: 50 * MIN,
    },
    {
      operation: "o",
      run_id: "r2/o",
      branch: "story/P-2",
      ts: "2026-10-01T10:00:00Z",
      active_ms: 5 * MIN,
    },
  ]);
  const { doc } = await runPage(async () => ({
    ok: true,
    json: async () => esm.summarizeUsage(log),
  }));
  const tiles = doc.getElementById("tiles").text;
  assert.match(tiles, /Active time ≤ 55 m/);
  assert.match(tiles, /includes 1 older record timed by their whole span, idle time included/);
  const work = doc.getElementById("work").text;
  assert.match(work, /P-1 \(unknown\) 1 .* ≤ 50 m/);
  assert.match(work, /P-2 \(unknown\) 1 .* 5 m/);
  assert.doesNotMatch(work, /P-2 \(unknown\) 1 .* ≤ 5 m/);
  assert.match(work, /"≤" marks a time that includes older records/);
  assert.match(work, /two sessions open at once both count/);
});

test("page: a cut-off timeline says the earliest runs are the ones not shown", async () => {
  const log = rawLog([
    { operation: "a", run_id: "1/a", branch: "story/P-1", ts: "2026-10-01T10:00:00Z" },
    { operation: "b", run_id: "2/b", branch: "story/P-1", ts: "2026-10-02T10:00:00Z" },
    { operation: "c", run_id: "3/c", branch: "story/P-1", ts: "2026-10-03T10:00:00Z" },
  ]);
  const summary = esm.summarizeUsage(log, { story: "P-1", runsLimit: 2 });
  const { doc } = await runPage(async () => ({ ok: true, json: async () => summary }), {
    "f-story": "P-1",
  });
  assert.match(
    doc.getElementById("runs").text,
    /Most recent 2 of 3 runs; the earliest 1 are not shown/,
  );
});

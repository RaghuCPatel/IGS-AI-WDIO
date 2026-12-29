// Runs the built Zephyr client and helper against a fake Zephyr API (no network): request shape
// and errors, the run-reporting payloads, the test-case upsert (create / update / steps /
// folders), and the helper's run lifecycle, id matching and error swallowing.
// Run: npm test -w @igs/mobile-core
import assert from "node:assert/strict";
import { test } from "node:test";

import { ZephyrClient, ZephyrHelper } from "../dist/zephyr/index.mjs";

const TOKEN = "secret-token-123";

/**
 * A fake Zephyr API. `routes` maps "METHOD /path" (no query) to a handler returning
 * `[status, body]`; anything unrouted answers 200 `{}`. Every request is recorded.
 */
function fakeZephyr(routes = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/v2/, "");
    const body = init.body === undefined ? undefined : JSON.parse(init.body);
    calls.push({
      method: init.method,
      path,
      query: Object.fromEntries(u.searchParams),
      body,
      headers: init.headers,
    });
    const handler = routes[`${init.method} ${path}`];
    const [status, payload] = handler ? handler({ body, query: u.searchParams }) : [200, {}];
    const text =
      payload === undefined ? "" : typeof payload === "string" ? payload : JSON.stringify(payload);
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  };
  return { calls, client: new ZephyrClient(TOKEN, "PROJ", { fetch }) };
}

// ── Client: requests ──────────────────────────────────────────────────────────────────────────

test("requests carry the bearer token and JSON headers; bodies are JSON", async () => {
  const { calls, client } = fakeZephyr();
  await client.createTestCycle({ name: "Run" });
  assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].headers["Content-Type"], "application/json");
  assert.equal(calls[0].body.projectKey, "PROJ");
});

test("a non-2xx answer throws method, path, status and body — never the token", async () => {
  const { client } = fakeZephyr({
    "POST /testcases": () => [400, '{"message":"bad custom field"}'],
  });
  await assert.rejects(client.createTestCase({ name: "x" }), (err) => {
    assert.match(err.message, /^Zephyr API POST \/testcases → HTTP 400: .*bad custom field/);
    assert.ok(!err.message.includes(TOKEN));
    return true;
  });
});

test("an empty body reads as {} and a non-JSON body as text", async () => {
  const { client } = fakeZephyr({
    "PUT /testexecutions/7": () => [204, undefined],
    "GET /testcases": () => [200, "not json"],
  });
  assert.deepEqual(await client.updateTestExecution({ executionId: 7, statusName: "Pass" }), {});
  assert.equal(await client.searchTestCases("T1"), "not json");
});

test("run-reporting payloads are the ones the JavaScript client sent", async () => {
  const { calls, client } = fakeZephyr();
  await client.createTestExecution({
    cycleKey: "PROJ-R1",
    testCaseKey: "PROJ-T1",
    statusName: "Pass",
    accountId: "acc",
  });
  await client.updateTestExecution({ executionId: 5, statusName: "Fail", comment: "boom" });
  await client.searchTestCases("TC 12&3");
  assert.deepEqual(calls[0].body, {
    projectKey: "PROJ",
    testCycleKey: "PROJ-R1",
    testCaseKey: "PROJ-T1",
    statusName: "Pass",
    comment: "",
    executedById: "acc",
    assignedToId: "acc",
  });
  assert.deepEqual([calls[1].method, calls[1].path], ["PUT", "/testexecutions/5"]);
  assert.deepEqual(calls[1].body, {
    statusName: "Fail",
    comment: "boom",
    executedById: null,
    assignedToId: null,
  });
  assert.deepEqual(calls[2].query, { projectKey: "PROJ", text: "TC 12&3", maxResults: "10" });
});

// ── Client: test-case upsert ──────────────────────────────────────────────────────────────────

const EXISTING = {
  id: 9,
  key: "PROJ-T9",
  name: "Old name",
  objective: "<p>old</p>",
  project: { id: 1 },
  status: { id: 2 },
  priority: { id: 3 },
  folder: { id: 4 },
  customFields: { "Test Level": "System", "Scenario Type": "Positive" },
};

test("createTestCase sends projectKey and the given fields, and drops undefined ones", async () => {
  const { calls, client } = fakeZephyr({
    "POST /testcases": () => [201, { id: 1, key: "PROJ-T1" }],
  });
  const res = await client.createTestCase({
    name: "Login",
    objective: undefined,
    priorityName: "High",
  });
  assert.deepEqual(res, { id: 1, key: "PROJ-T1" });
  assert.deepEqual(calls[0].body, { name: "Login", priorityName: "High", projectKey: "PROJ" });
});

test("updateTestCase keeps the nested fields, applies changes, merges custom fields", async () => {
  const { calls, client } = fakeZephyr({ "GET /testcases/PROJ-T9": () => [200, EXISTING] });
  await client.updateTestCase("PROJ-T9", {
    name: "New name",
    precondition: undefined,
    customFields: { "Scenario Type": "Negative" },
  });
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    ["GET /testcases/PROJ-T9", "PUT /testcases/PROJ-T9"],
  );
  assert.deepEqual(calls[1].body, {
    ...EXISTING,
    name: "New name",
    customFields: { "Test Level": "System", "Scenario Type": "Negative" },
  });
});

test("setTestSteps overwrites with inline steps; missing data / result become empty strings", async () => {
  const { calls, client } = fakeZephyr();
  await client.setTestSteps("PROJ-T9", [
    { description: "Open login", expectedResult: "Login screen shows" },
    { description: "Enter user", testData: "jane" },
  ]);
  assert.deepEqual([calls[0].method, calls[0].path], ["POST", "/testcases/PROJ-T9/teststeps"]);
  assert.deepEqual(calls[0].body, {
    mode: "OVERWRITE",
    items: [
      { inline: { description: "Open login", testData: "", expectedResult: "Login screen shows" } },
      { inline: { description: "Enter user", testData: "jane", expectedResult: "" } },
    ],
  });
});

test("ensureFolder finds the folder across pages, or creates it", async () => {
  const pages = {
    0: { values: [{ id: 1, name: "Other" }], isLast: false },
    1: { values: [{ id: 2, name: "SampleApp-Automation" }], isLast: true },
  };
  const { calls, client } = fakeZephyr({
    "GET /folders": ({ query }) => [200, pages[query.get("startAt")]],
    "POST /folders": () => [201, { id: 3, name: "New" }],
  });
  assert.equal(await client.ensureFolder("SampleApp-Automation"), 2);
  assert.deepEqual(calls[1].query, {
    projectKey: "PROJ",
    folderType: "TEST_CASE",
    maxResults: "100",
    startAt: "1",
  });
  assert.equal(await client.ensureFolder("New"), 3);
  assert.deepEqual(calls.at(-1).body, { projectKey: "PROJ", name: "New", folderType: "TEST_CASE" });
});

test("upsert without a key: folder, create, steps — and reports created", async () => {
  const { calls, client } = fakeZephyr({
    "GET /folders": () => [200, { values: [{ id: 2, name: "App-Automation" }], isLast: true }],
    "POST /testcases": () => [201, { id: 10, key: "PROJ-T10" }],
  });
  const res = await client.upsertTestCase({
    name: "Login works",
    objective: "<p>Given…</p>",
    steps: [{ description: "a" }, { description: "b" }],
    folderName: "App-Automation",
    fields: { statusName: "Draft" },
  });
  assert.deepEqual(res, { key: "PROJ-T10", created: true, steps: 2 });
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    ["GET /folders", "POST /testcases", "POST /testcases/PROJ-T10/teststeps"],
  );
  assert.deepEqual(calls[1].body, {
    statusName: "Draft",
    name: "Login works",
    objective: "<p>Given…</p>",
    folderId: 2,
    projectKey: "PROJ",
  });
});

test("upsert with a key: update in place (no folder lookup), overwrite steps", async () => {
  const { calls, client } = fakeZephyr({ "GET /testcases/PROJ-T9": () => [200, EXISTING] });
  const res = await client.upsertTestCase({
    zephyrKey: "PROJ-T9",
    name: "Login works",
    steps: [{ description: "a" }],
    folderName: "App-Automation",
  });
  assert.deepEqual(res, { key: "PROJ-T9", created: false, steps: 1 });
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.path}`),
    ["GET /testcases/PROJ-T9", "PUT /testcases/PROJ-T9", "POST /testcases/PROJ-T9/teststeps"],
  );
  assert.deepEqual(calls[1].body.folder, { id: 4 });
  assert.equal(calls[1].body.objective, "<p>old</p>"); // not given → unchanged
});

test("upsert without steps leaves the steps alone; a failed create rejects", async () => {
  const ok = fakeZephyr({ "POST /testcases": () => [201, { id: 1, key: "PROJ-T1" }] });
  assert.deepEqual(await ok.client.upsertTestCase({ name: "x" }), {
    key: "PROJ-T1",
    created: true,
    steps: 0,
  });
  assert.equal(ok.calls.length, 1);
  const bad = fakeZephyr({ "POST /testcases": () => [400, "invalid option"] });
  await assert.rejects(bad.client.upsertTestCase({ name: "x", steps: [] }), /HTTP 400/);
});

// push-to-zephyr sends the artifact's status and priority (kit 0.18.0). The v2 PUT takes them by
// id (a name is ignored), so an update looks the ids up; a create sends the names.
const IDS = {
  "GET /statuses": ({ query }) => {
    assert.equal(query.get("statusType"), "TEST_CASE");
    return [
      200,
      {
        values: [
          { id: 21, name: "Approved" },
          { id: 23, name: "Deprecated" },
        ],
        isLast: true,
      },
    ];
  },
  "GET /priorities": () => [
    200,
    {
      values: [
        { id: 31, name: "P0" },
        { id: 32, name: "P1" },
      ],
      isLast: true,
    },
  ],
};

test("upsert a new case: status and priority go in by name", async () => {
  const { calls, client } = fakeZephyr({
    "POST /testcases": () => [201, { id: 1, key: "PROJ-T1" }],
  });
  await client.upsertTestCase({ name: "x", status: "Approved", priority: "P1" });
  assert.equal(calls.length, 1); // no id lookups on a create
  assert.equal(calls[0].body.statusName, "Approved");
  assert.equal(calls[0].body.priorityName, "P1");
});

test("upsert with a key: status and priority by id, custom fields merged, ids read once", async () => {
  const { calls, client } = fakeZephyr({ ...IDS, "GET /testcases/PROJ-T9": () => [200, EXISTING] });
  const input = {
    zephyrKey: "PROJ-T9",
    name: "x",
    status: "Deprecated",
    priority: "P0",
    fields: { customFields: { "Scenario Type": "Negative", Automated: "Yes" } },
  };
  await client.upsertTestCase(input);
  await client.upsertTestCase(input);
  const puts = calls.filter((c) => c.method === "PUT");
  assert.deepEqual(puts[0].body.status, { id: 23 });
  assert.deepEqual(puts[0].body.priority, { id: 31 });
  assert.equal(puts[0].body.statusName, undefined);
  assert.deepEqual(puts[0].body.customFields, {
    "Test Level": "System", // not owned by the push → kept
    "Scenario Type": "Negative",
    Automated: "Yes",
  });
  assert.equal(calls.filter((c) => c.path === "/statuses").length, 1);
  assert.equal(calls.filter((c) => c.path === "/priorities").length, 1);
});

test("upsert: an unknown status stops before the PUT; a deprecated case is never created", async () => {
  const { calls, client } = fakeZephyr({ ...IDS, "GET /testcases/PROJ-T9": () => [200, EXISTING] });
  await assert.rejects(
    client.upsertTestCase({ zephyrKey: "PROJ-T9", name: "x", status: "Draft" }),
    /no statuses "Draft" in PROJ \(has: Approved, Deprecated\)/,
  );
  await assert.rejects(
    client.upsertTestCase({ name: "x", status: "Deprecated" }),
    /only ever an update/,
  );
  assert.equal(calls.filter((c) => c.method !== "GET").length, 0);
});

test("missingCustomFields names the fields one existing case does not have", async () => {
  const { calls, client } = fakeZephyr({
    "GET /testcases": () => [
      200,
      { values: [{ ...EXISTING, customFields: { "Scenario Type": null, AC: [] } }] },
    ],
  });
  assert.deepEqual(await client.missingCustomFields(["Scenario Type", "AC", "Test Category"]), [
    "Test Category",
  ]);
  assert.equal(calls[0].query.maxResults, "1");
  const empty = fakeZephyr({ "GET /testcases": () => [200, { values: [] }] });
  await assert.rejects(empty.client.missingCustomFields(["AC"]), /no test case to read/);
});

// ── Client: test-case read (import) ───────────────────────────────────────────────────────────

test("getTestSteps reads every page; inline steps as they are, call-to-test steps by key", async () => {
  const pages = {
    0: {
      values: [
        { inline: { description: "Open the app", testData: null, expectedResult: "Home shown" } },
      ],
      isLast: false,
    },
    1: { values: [{ testCase: { testCaseKey: "PROJ-T9" } }], isLast: true },
  };
  const { calls, client } = fakeZephyr({
    "GET /testcases/PROJ-T1/teststeps": ({ query }) => [200, pages[query.get("startAt")]],
  });
  assert.deepEqual(await client.getTestSteps("PROJ-T1"), [
    { description: "Open the app", testData: "", expectedResult: "Home shown" },
    { description: "Call to test PROJ-T9" },
  ]);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.method === "GET"));
});

test("listTestCasesInFolder lists the folder's cases; a missing folder throws and creates nothing", async () => {
  const { calls, client } = fakeZephyr({
    "GET /folders": () => [200, { values: [{ id: 7, name: "Login" }], isLast: true }],
    "GET /testcases": ({ query }) => [
      200,
      { values: query.get("folderId") === "7" ? [{ ...EXISTING }] : [], isLast: true },
    ],
  });
  const cases = await client.listTestCasesInFolder("Login");
  assert.deepEqual(
    cases.map((c) => c.key),
    [EXISTING.key],
  );
  assert.equal(calls[1].query.projectKey, "PROJ");
  await assert.rejects(client.listTestCasesInFolder("Nope"), /no test-case folder "Nope" in PROJ/);
  assert.ok(calls.every((c) => c.method === "GET"));
});

test("nameOf: status, priority and folder names by id; unknown → undefined; errors rethrow", async () => {
  const { calls, client } = fakeZephyr({
    "GET /statuses": () => [200, { values: [{ id: 1, name: "Approved" }], isLast: true }],
    "GET /priorities": () => [200, { values: [{ id: 4, name: "P1" }], isLast: true }],
    "GET /folders": () => [200, { values: [{ id: 7, name: "Login" }], isLast: true }],
  });
  assert.equal(await client.nameOf("statuses", 1), "Approved");
  assert.equal(await client.nameOf("priorities", 4), "P1");
  assert.equal(await client.nameOf("folders", 7), "Login");
  assert.equal(await client.nameOf("priorities", 99), undefined);
  assert.equal(await client.idOf("statuses", "Approved"), 1);
  assert.equal(calls.filter((c) => c.path === "/statuses").length, 1); // cache shared with idOf
  const down = fakeZephyr({ "GET /priorities": () => [500, "down"] });
  await assert.rejects(down.client.nameOf("priorities", 4), /HTTP 500/);
});

// ── Helper: run reporting ─────────────────────────────────────────────────────────────────────

test("helper: off unless ZEPHYR_ENABLED=true, and off when the token or project is missing", async () => {
  const saved = { ...process.env };
  try {
    delete process.env.ZEPHYR_ENABLED;
    assert.equal(new ZephyrHelper().isEnabled(), false);
    process.env.ZEPHYR_ENABLED = "TRUE";
    delete process.env.ZEPHYR_API_TOKEN;
    process.env.ZEPHYR_PROJECT_KEY = "PROJ";
    assert.equal(new ZephyrHelper().isEnabled(), false);
    process.env.ZEPHYR_API_TOKEN = TOKEN;
    assert.equal(new ZephyrHelper().isEnabled(), true);
  } finally {
    process.env = saved;
  }
  const { calls, client } = fakeZephyr();
  const off = new ZephyrHelper({ enabled: false, client });
  await off.createRunCycle();
  await off.postResult("T1234: x", "passed");
  assert.equal(calls.length, 0);
});

test("helper: test-case ids in titles", () => {
  const h = new ZephyrHelper({ enabled: false });
  assert.equal(h.extractTCId("T2113: Create contact list @SampleApp"), "T2113");
  assert.equal(h.extractTCId("[aut-t3763] Login"), "AUT-T3763");
  assert.equal(h.extractTCId("PROJ-T123 Login"), "PROJ-T123");
  assert.equal(h.extractTCId("TC456 Login"), "TC456");
  assert.equal(h.extractTCId("PT1234 is not an id"), null);
  assert.equal(h.extractTCId("No id here"), null);
  // The kit's titles: the Zephyr key first, then the manual-case id.
  assert.equal(h.extractTCId("[T1234] [PROJ-12-TC04]: Login @App"), "T1234");
  assert.equal(h.extractTCId("[T12] [PROJ-12-TC04]: Login @App"), "T12");
  assert.equal(h.extractTCId("[PROJ-T1234] [PROJ-12-TC04]: Login @App"), "PROJ-T1234");
  // A case not yet in Zephyr (or its key after the id) sends nothing.
  assert.equal(h.extractTCId("[PROJ-12-TC04]: Login @App"), null);
  assert.equal(h.extractTCId("[PROJ-12-TC104]: Login @App"), null);
  assert.equal(h.extractTCId("[PROJ-12-TC04] [T1234]: Login @App"), null);
  // A manual-case id's TC number is never taken for an id, wherever it is.
  assert.equal(h.extractTCId("Login (PROJ-12-TC104)"), null);
});

test("helper: cycle → Not Executed → In Progress → Fail, keys built from the project", async () => {
  const { calls, client } = fakeZephyr({
    "POST /testcycles": () => [201, { id: 1, key: "PROJ-R1" }],
    "POST /testexecutions": () => [201, { id: 77 }],
  });
  const h = new ZephyrHelper({ enabled: true, client, accountId: "acc", cycleName: "Nightly" });
  await h.createRunCycle();
  assert.equal(h.cycleKey, "PROJ-R1");
  assert.match(calls[0].body.name, /^Nightly — \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);

  await h.addAndMarkInProgress("T2113: Create contact");
  await h.postResult("T2113: Create contact", "failed", "toast missing");
  assert.deepEqual(
    calls.slice(1).map((c) => [c.method, c.path, c.body.statusName]),
    [
      ["POST", "/testexecutions", "Not Executed"],
      ["PUT", "/testexecutions/77", "In Progress"],
      ["PUT", "/testexecutions/77", "Fail"],
    ],
  );
  assert.equal(calls[1].body.testCaseKey, "PROJ-T2113");
  assert.equal(calls[3].body.comment, "Automated run FAILED: toast missing");
});

test("helper: a result with no execution yet creates one; ZEPHYR_CYCLE_KEY reuses a cycle", async () => {
  const { calls, client } = fakeZephyr({ "POST /testexecutions": () => [201, { id: 5 }] });
  const h = new ZephyrHelper({ enabled: true, client, cycleKey: "PROJ-R9" });
  await h.createRunCycle();
  await h.postBatchResults([{ title: "PROJ-T100 a", status: "skipped" }]);
  assert.deepEqual(
    calls.map((c) => [c.method, c.path, c.body.testCycleKey, c.body.statusName]),
    [["POST", "/testexecutions", "PROJ-R9", "Not Executed"]],
  );
});

test("helper: TC ids are looked up by search (name match first) and cached", async () => {
  const { calls, client } = fakeZephyr({
    "GET /testcases": () => [
      200,
      {
        values: [
          { key: "PROJ-T1", name: "Other" },
          { key: "PROJ-T2", name: "TC456 Login" },
        ],
      },
    ],
  });
  const h = new ZephyrHelper({ enabled: true, client });
  assert.equal(await h.resolveTestCaseKey("TC456"), "PROJ-T2");
  assert.equal(await h.resolveTestCaseKey("TC456"), "PROJ-T2");
  assert.equal(calls.length, 1);
});

test("helper: API errors are logged, never thrown; no cycle → nothing posted", async () => {
  const { calls, client } = fakeZephyr({ "POST /testcycles": () => [500, "down"] });
  const h = new ZephyrHelper({ enabled: true, client });
  await h.createRunCycle();
  assert.equal(h.cycleKey, null);
  await h.addAndMarkInProgress("T1234: x");
  await h.postResult("T1234: x", "passed");
  assert.equal(calls.length, 1);

  const flaky = fakeZephyr({
    "POST /testcycles": () => [201, { key: "PROJ-R1" }],
    "POST /testexecutions": () => [503, "busy"],
  });
  const h2 = new ZephyrHelper({ enabled: true, client: flaky.client });
  await h2.createRunCycle();
  await h2.addAndMarkInProgress("T1234: x");
  await h2.postResult("T1234: x", "passed");
});

// ── Client: timeouts and retries ──────────────────────────────────────────────────────────────

/** A client whose answers come in order; records each try and each wait. */
function sequence(answers, options = {}) {
  const tries = [];
  const waits = [];
  const fetch = async (url, init) => {
    tries.push(init);
    const answer = answers[Math.min(tries.length - 1, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    const [status, text = "{}", retryAfter = null] = answer;
    return {
      ok: status < 300,
      status,
      text: async () => text,
      headers: { get: () => retryAfter },
    };
  };
  const sleep = async (ms) => void waits.push(ms);
  const client = new ZephyrClient(TOKEN, "PROJ", { fetch, sleep, ...options });
  return { client, tries, waits };
}

test("every try carries a timeout signal", async () => {
  const { client, tries } = sequence([[200]]);
  await client.searchTestCases("T1");
  assert.ok(tries[0].signal instanceof AbortSignal);
});

test("a 429 waits for Retry-After, then succeeds, for a POST too", async () => {
  const { client, tries, waits } = sequence([[429, "", "2"], [201]]);
  await client.createTestCycle({ name: "Run" });
  assert.equal(tries.length, 2);
  assert.deepEqual(waits, [2000]);
});

test("a GET gives up after the retries, with a bounded body", async () => {
  const { client, tries } = sequence([[503, "x".repeat(2000)]]);
  await assert.rejects(client.searchTestCases("T1"), (err) => {
    assert.match(err.message, /HTTP 503: x{500}… \(1500 more characters\)$/);
    return true;
  });
  assert.equal(tries.length, 3);
});

test("a POST is not repeated after a gateway error or a lost response", async () => {
  for (const answer of [[502], new Error("socket hang up")]) {
    const { client, tries } = sequence([answer]);
    await assert.rejects(client.createTestCycle({ name: "Run" }), /Zephyr API POST/);
    assert.equal(tries.length, 1);
  }
});

test("a GET is tried again after a network error", async () => {
  const { client, tries } = sequence([new Error("socket hang up"), [200]]);
  await client.searchTestCases("T1");
  assert.equal(tries.length, 2);
});

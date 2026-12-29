// Unit tests for scripts/lib/http.mjs: timeout, retries with back-off for a GET, error bodies cut
// short. A fake fetch and a fake sleep: no network, no real waiting (B80, MOB-P2-06).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_TIMEOUT_MS,
  fetchWithRetry,
  retryDelayMs,
  timeoutFromEnv,
  truncate,
} from "../scripts/lib/http.mjs";

const URL_ = "https://jira.example.test/rest/api/3/issue/ABC-1";

/** A minimal Response stand-in with a status and optional headers. */
function res(status, headers = {}) {
  const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => h.get(k) ?? null } };
}

/** A fake fetch that answers from a list, one item per call; an Error item is thrown. */
function fakeFetch(answers) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const next = answers[calls.length - 1];
    if (next instanceof Error) throw next;
    return next;
  };
  return { impl, calls };
}

const noSleep = { sleeps: [], sleep: async (ms) => noSleep.sleeps.push(ms) };
const opts = (extra = {}) => ({ sleep: noSleep.sleep, random: () => 0, ...extra });

test("every try carries a timeout signal; a 200 is returned at once", async () => {
  const f = fakeFetch([res(200)]);
  const r = await fetchWithRetry(URL_, { headers: { A: "1" } }, opts({ fetchImpl: f.impl }));
  assert.equal(r.status, 200);
  assert.equal(f.calls.length, 1);
  assert.ok(f.calls[0].init.signal instanceof AbortSignal);
  assert.equal(f.calls[0].init.headers.A, "1");
});

test("a GET is retried on 503 and returns the later 200", async () => {
  const f = fakeFetch([res(503), res(200)]);
  const r = await fetchWithRetry(URL_, {}, opts({ fetchImpl: f.impl }));
  assert.equal(r.status, 200);
  assert.equal(f.calls.length, 2);
});

test("a 404 or 401 is returned as it is, without a retry", async () => {
  for (const status of [404, 401]) {
    const f = fakeFetch([res(status), res(200)]);
    const r = await fetchWithRetry(URL_, {}, opts({ fetchImpl: f.impl }));
    assert.equal(r.status, status);
    assert.equal(f.calls.length, 1);
  }
});

test("after the last retry the last transient response is returned (3 tries by default)", async () => {
  const f = fakeFetch([res(502), res(504), res(429)]);
  const r = await fetchWithRetry(URL_, {}, opts({ fetchImpl: f.impl }));
  assert.equal(r.status, 429);
  assert.equal(f.calls.length, 3);
});

test("a POST is never retried", async () => {
  const f = fakeFetch([res(503), res(200)]);
  const r = await fetchWithRetry(URL_, { method: "POST" }, opts({ fetchImpl: f.impl }));
  assert.equal(r.status, 503);
  assert.equal(f.calls.length, 1);
});

test("timeouts on every try end in an error naming the host and the timeout, not the path", async () => {
  const timeout = Object.assign(new Error("aborted"), { name: "TimeoutError" });
  const f = fakeFetch([timeout, timeout, timeout]);
  await assert.rejects(
    fetchWithRetry(URL_, {}, opts({ fetchImpl: f.impl, timeoutMs: 1234 })),
    (error) => {
      assert.equal(error.message, "Request to jira.example.test timed out after 1234 ms");
      assert.ok(!error.message.includes("ABC-1"));
      return true;
    },
  );
  assert.equal(f.calls.length, 3);
});

test("a network error then a 200 recovers", async () => {
  const f = fakeFetch([new Error("ECONNRESET"), res(200)]);
  const r = await fetchWithRetry(URL_, {}, opts({ fetchImpl: f.impl }));
  assert.equal(r.status, 200);
});

test("Retry-After in seconds is honoured and capped at 30 s; otherwise back-off doubles", () => {
  assert.equal(
    retryDelayMs(0, res(429, { "Retry-After": "2" }), () => 0),
    2000,
  );
  assert.equal(
    retryDelayMs(0, res(429, { "Retry-After": "120" }), () => 0),
    30_000,
  );
  assert.equal(
    retryDelayMs(0, undefined, () => 0),
    1000,
  );
  assert.equal(
    retryDelayMs(1, undefined, () => 0),
    2000,
  );
  assert.equal(
    retryDelayMs(2, res(503), () => 0.999),
    4000 + 249,
  );
});

test("timeoutFromEnv: a positive number is used, anything else gives the default", () => {
  assert.equal(timeoutFromEnv("5000"), 5000);
  for (const bad of [undefined, "", "abc", "0", "-1"]) {
    assert.equal(timeoutFromEnv(bad), DEFAULT_TIMEOUT_MS);
  }
});

test("truncate keeps short text and cuts long text with a note", () => {
  assert.equal(truncate("short"), "short");
  const long = "x".repeat(600);
  const out = truncate(long);
  assert.ok(out.startsWith("x".repeat(500)));
  assert.ok(out.endsWith("… (100 more characters)"));
});

// `@igs/mobile-core/api` (parity M18): the GraphQL client on fetch — request shape,
// returned (never thrown) errors, non-JSON bodies, token redaction, report hook, header getters —
// and the Okta token source — read, save, refresh before expiry, rotation written back, one
// refresher at a time, the token never in an error.
// Run: npm test -w @igs/mobile-core
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  GraphQLClient,
  createOktaTokenSource,
  graphQLErrorCodes,
  graphQLErrorMessages,
  readOktaTokens,
  saveApiToken,
} from "../dist/api/index.mjs";

const TOKEN = "eyJsecret-access-token-0123456789";

/** A fake GraphQL server: answers `[status, text]` from `reply(body)`, records every request. */
function fakeServer(reply = () => [200, JSON.stringify({ data: { ok: true } })]) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    const [status, text] = reply(body, init);
    return { status, text: async () => text };
  };
  return { calls, fetch };
}

/** A report hook that records steps and attachments. */
function recorder() {
  const events = [];
  return {
    events,
    report: {
      step: async (name, body) => {
        events.push(["step", name]);
        return body();
      },
      attach: (name, content, type) => events.push(["attach", name, content, type]),
    },
  };
}

// ── GraphQL client ────────────────────────────────────────────────────────────────────────────

test("execute posts the document, variables and operation name with a bearer token", async () => {
  const { calls, fetch } = fakeServer();
  const client = new GraphQLClient({
    endpoint: "https://api.example/graphql",
    token: TOKEN,
    fetch,
  });
  const res = await client.execute("mutation CreateStudy($t: String) { createStudy(t: $t) }", {
    t: "x",
  });
  assert.equal(calls[0].url, "https://api.example/graphql");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.deepEqual(calls[0].body.variables, { t: "x" });
  assert.match(calls[0].body.query, /createStudy/);
  assert.equal(res.operationName, "CreateStudy");
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { data: { ok: true } });
  assert.equal(res.isJson, true);
});

test("GraphQL errors and non-2xx statuses are returned, never thrown", async () => {
  const errors = [{ message: "Study exists", extensions: { code: "ERR_DUP" } }, { message: "x" }];
  const { fetch } = fakeServer(() => [400, JSON.stringify({ errors })]);
  const client = new GraphQLClient({ endpoint: "https://api.example/graphql", fetch });
  const res = await client.execute("query Q { q }");
  assert.equal(res.statusCode, 400);
  assert.deepEqual(graphQLErrorMessages(res.body), ["Study exists", "x"]);
  assert.deepEqual(graphQLErrorCodes(res.body), ["ERR_DUP"]);
});

test("a non-JSON body keeps its status and raw text", async () => {
  const { fetch } = fakeServer(() => [502, "<html>Bad Gateway</html>"]);
  const client = new GraphQLClient({ endpoint: "https://api.example/graphql", fetch });
  const res = await client.execute("query Q { q }");
  assert.equal(res.statusCode, 502);
  assert.equal(res.isJson, false);
  assert.deepEqual(res.body, {});
  assert.equal(res.rawText, "<html>Bad Gateway</html>");
});

test("the token is redacted from attachments, the raw text and a network error", async () => {
  const { fetch } = fakeServer(() => [200, JSON.stringify({ data: { echo: TOKEN } })]);
  const { events, report } = recorder();
  const client = new GraphQLClient({
    endpoint: "https://api.example/graphql",
    token: async () => TOKEN,
    fetch,
    report,
  });
  const res = await client.execute("query Echo($v: String) { echo(v: $v) }", { v: TOKEN });
  assert.doesNotMatch(res.rawText, new RegExp(TOKEN));
  assert.deepEqual(events[0], ["step", "GraphQL Echo"]);
  const attached = events
    .filter((e) => e[0] === "attach")
    .map((e) => e[2])
    .join("\n");
  assert.match(attached, /\[REDACTED\]/);
  assert.doesNotMatch(attached, new RegExp(TOKEN));

  const failing = new GraphQLClient({
    endpoint: "https://api.example/graphql",
    token: TOKEN,
    fetch: async () => {
      throw new Error(`socket hang up for ${TOKEN}`);
    },
  });
  await assert.rejects(failing.execute("query Q { q }"), (error) => {
    assert.match(error.message, /GraphQL Q: request failed — socket hang up for \[REDACTED\]/);
    return true;
  });
});

test("a header getter is read on every call; an empty token from the source throws", async () => {
  const { calls, fetch } = fakeServer();
  let n = 0;
  const headers = {
    get requestid() {
      n += 1;
      return `id-${n}`;
    },
  };
  const client = new GraphQLClient({ endpoint: "https://api.example/graphql", headers, fetch });
  await client.execute("query Q { q }");
  await client.execute("query Q { q }");
  assert.deepEqual(
    calls.map((c) => c.init.headers.requestid),
    ["id-1", "id-2"],
  );
  const empty = new GraphQLClient({ endpoint: "https://x/graphql", token: () => "", fetch });
  await assert.rejects(empty.execute("query Q { q }"), /empty token/);
  assert.throws(() => new GraphQLClient({ endpoint: "", fetch }), /endpoint is required/);
});

// ── Okta token source ─────────────────────────────────────────────────────────────────────────

const now = () => Math.floor(Date.now() / 1000);
const storage = (expiresAt) =>
  JSON.stringify({
    accessToken: {
      accessToken: TOKEN,
      expiresAt,
      scopes: ["openid", "profile"],
      claims: { cid: "c1" },
    },
    refreshToken: { refreshToken: "refresh-1", tokenUrl: "https://okta.example/token" },
  });
const tempFile = () =>
  path.join(fs.mkdtempSync(path.join(os.tmpdir(), "okta-")), ".state", "apiToken.json");

test("readOktaTokens reads okta-token-storage; a missing value or token throws", () => {
  const saved = readOktaTokens(storage(now() + 3600), "https://app.example");
  assert.equal(saved.accessToken, TOKEN);
  assert.equal(saved.clientId, "c1");
  assert.equal(saved.tokenUrl, "https://okta.example/token");
  assert.deepEqual(saved.scopes, ["openid", "profile"]);
  assert.throws(() => readOktaTokens(null, "https://app.example"), /No okta-token-storage/);
  assert.throws(() => readOktaTokens("{}", "https://app.example"), /holds no access token/);
});

test("a fresh saved token is returned without a refresh", async () => {
  const file = tempFile();
  saveApiToken(file, readOktaTokens(storage(now() + 3600), "https://app.example"));
  let refreshed = 0;
  const source = createOktaTokenSource(file, {
    fetch: async () => {
      refreshed += 1;
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });
  assert.equal(await source(), TOKEN);
  assert.equal(refreshed, 0);
});

test("a token close to expiry is refreshed once and the rotated tokens are written back", async () => {
  const file = tempFile();
  saveApiToken(file, readOktaTokens(storage(now() + 60), "https://app.example"));
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    await new Promise((r) => setTimeout(r, 50));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        access_token: "new-access",
        expires_in: 3600,
        refresh_token: "refresh-2",
      }),
    };
  };
  // Two processes' worth of sources race; the lock lets only one refresh.
  const [a, b] = await Promise.all([
    createOktaTokenSource(file, { fetch })(),
    createOktaTokenSource(file, { fetch })(),
  ]);
  assert.deepEqual([a, b], ["new-access", "new-access"]);
  assert.equal(requests.length, 1);
  const body = new URLSearchParams(requests[0].init.body);
  assert.equal(body.get("grant_type"), "refresh_token");
  assert.equal(body.get("client_id"), "c1");
  assert.equal(body.get("refresh_token"), "refresh-1");
  assert.equal(requests[0].init.headers.Origin, "https://app.example");
  const written = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(written.refreshToken, "refresh-2");
  assert.equal(fs.existsSync(`${file}.lock`), false);
});

test("a failed refresh or a missing file throws class ENVIRONMENT, never the token", async () => {
  const file = tempFile();
  await assert.rejects(
    createOktaTokenSource(file, { signInAgain: "Run npm run api:signin." })(),
    (e) => {
      assert.match(
        e.message,
        /No saved API token .* Run npm run api:signin\. Failure class ENVIRONMENT/,
      );
      return true;
    },
  );
  saveApiToken(file, readOktaTokens(storage(now() - 10), "https://app.example"));
  const fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: "invalid_grant", access_token: TOKEN }),
  });
  await assert.rejects(createOktaTokenSource(file, { fetch })(), (e) => {
    assert.match(e.message, /HTTP 400, invalid_grant/);
    assert.doesNotMatch(e.message, new RegExp(TOKEN));
    assert.doesNotMatch(e.message, /refresh-1/);
    return true;
  });
});

test(
  "the token file is written readable by its owner only",
  { skip: process.platform === "win32" && "Windows has no POSIX file modes" },
  () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "token-mode-"));
    const file = path.join(dir, "state", "token.json");
    saveApiToken(file, { accessToken: "a", expiresAt: 0, scopes: [], origin: "" });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  },
);

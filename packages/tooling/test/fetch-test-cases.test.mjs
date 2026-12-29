// igs-fetch-test-cases: argument checks (no network), the Markdown source renderer, and one
// end-to-end fetch against a local fake Zephyr API — read-only, kept unless --force.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

import { htmlToText, renderTestCaseSource } from "../scripts/lib/test-case-source.mjs";

const script = path.join(import.meta.dirname, "..", "scripts", "fetch-test-cases.mjs");
const config = JSON.stringify({ apps: [{ name: "AppOne" }] });
const env = { ...process.env, ZEPHYR_API_TOKEN: "tok", ZEPHYR_PROJECT_KEY: "PROJ" };

/** A temp repo root holding framework.config.json. */
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-tc-"));
  fs.writeFileSync(path.join(dir, "framework.config.json"), config);
  return dir;
}
const run = (dir, args, extraEnv = {}) =>
  spawnSync("node", [script, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...env, ...extraEnv },
  });

test("fetch-test-cases: bad app, batch, key or project fail before any request", () => {
  const dir = repo();
  const cases = [
    [["PROJ-T1", "--app", "Nope", "--batch", "FEAT-1"], /Unknown --app "Nope"/],
    [["PROJ-T1", "--app", "AppOne", "--batch", "FEAT-login"], /not <PREFIX>-<number>/],
    [["PROJ-1", "--app", "AppOne", "--batch", "FEAT-1"], /Not a Zephyr test-case key.*PROJ-1/],
    [["OTHER-T1", "--app", "AppOne", "--batch", "FEAT-1"], /Not in project PROJ.*OTHER-T1/],
  ];
  for (const [args, re] of cases) {
    const r = run(dir, args, { ZEPHYR_BASE_URL: "http://127.0.0.1:9" });
    assert.equal(r.status, 1, args.join(" "));
    assert.match(r.stderr, re);
  }
  fs.rmSync(dir, { recursive: true });
});

test("fetch-test-cases: usage without keys or folder; missing env names the keys, never values", () => {
  const dir = repo();
  const r = run(dir, ["--app", "AppOne", "--batch", "FEAT-1"]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Valid apps: AppOne/);
  const noEnv = run(dir, ["PROJ-T1", "--app", "AppOne", "--batch", "FEAT-1"], {
    ZEPHYR_API_TOKEN: "",
  });
  assert.equal(noEnv.status, 1);
  assert.match(noEnv.stderr, /Required: ZEPHYR_API_TOKEN, ZEPHYR_PROJECT_KEY/);
  fs.rmSync(dir, { recursive: true });
});

test("htmlToText keeps lines and list items, drops tags, decodes entities", () => {
  assert.equal(
    htmlToText("<p>Open &amp; sign in</p><ul><li>one</li><li>two</li></ul>a<br/>b &lt;x&gt;"),
    "Open & sign in\n- one\n- two\na\nb <x>",
  );
  assert.equal(htmlToText(null), "");
});

test("renderTestCaseSource: header, objective, steps table (pipes escaped), custom fields", () => {
  const md = renderTestCaseSource({
    testCase: {
      key: "PROJ-T5",
      name: "Sign in works",
      objective: "<p>Check sign in</p>",
      precondition: null,
      labels: ["smoke"],
      customFields: { AC: ["AC1", "AC2"], Empty: null, Owner: { accountId: "a1" } },
    },
    steps: [
      { description: "Tap <b>Sign in</b>", testData: "user | pw", expectedResult: "Home<br>shown" },
    ],
    names: { status: "Approved", priority: "P1", folder: "Login" },
    fetchedAt: "2026-11-20T00:00:00.000Z",
  });
  assert.match(md, /^# PROJ-T5 · Sign in works\n/);
  assert.match(
    md,
    /\*\*Status:\*\* Approved {3}· {3}\*\*Priority:\*\* P1 {3}· {3}\*\*Folder:\*\* Login/,
  );
  assert.match(md, /\*\*Labels:\*\* smoke/);
  assert.match(md, /## Precondition\n\n—\n/);
  assert.match(md, /\| 1 \| Tap Sign in \| user \\\| pw \| Home<br>shown \|/);
  assert.match(md, /- \*\*AC:\*\* AC1, AC2/);
  assert.match(md, /- \*\*Owner:\*\* \{"accountId":"a1"\}/);
  assert.doesNotMatch(md, /Empty/);
});

test("fetch-test-cases: fetches by key and by folder, read-only, kept unless --force", async () => {
  const requests = [];
  let name = "Sign in works";
  const routes = {
    "/v2/testcases/PROJ-T5": () => ({
      key: "PROJ-T5",
      name,
      objective: "<p>Check sign in</p>",
      status: { id: 1 },
      priority: { id: 4 },
      folder: { id: 7 },
    }),
    "/v2/testcases/PROJ-T6": () => ({ key: "PROJ-T6", name: "Sign out", status: { id: 1 } }),
    "/v2/testcases/PROJ-T5/teststeps": () => ({
      values: [{ inline: { description: "Tap Sign in", expectedResult: "Home shown" } }],
      isLast: true,
    }),
    "/v2/testcases/PROJ-T6/teststeps": () => ({ values: [], isLast: true }),
    "/v2/testcases": () => ({ values: [{ key: "PROJ-T5" }, { key: "PROJ-T6" }], isLast: true }),
    "/v2/statuses": () => ({ values: [{ id: 1, name: "Approved" }], isLast: true }),
    "/v2/priorities": () => ({ values: [{ id: 4, name: "P1" }], isLast: true }),
    "/v2/folders": () => ({ values: [{ id: 7, name: "Login" }], isLast: true }),
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    requests.push(`${req.method} ${url.pathname}`);
    const route = routes[url.pathname];
    res.writeHead(route ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(route ? route() : { message: "no route" }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/v2`;
  const dir = repo();
  const exec = (args) =>
    promisify(execFile)("node", [script, ...args], {
      cwd: dir,
      env: { ...env, ZEPHYR_BASE_URL: base },
    });
  try {
    const first = await exec(["PROJ-T5", "--app", "AppOne", "--batch", "FEAT-1"]);
    const file = path.join(dir, "apps/AppOne/test-artifacts/FEAT-1/source/PROJ-T5.md");
    const md = fs.readFileSync(file, "utf8");
    assert.match(first.stdout, /wrote .*PROJ-T5\.md \(1 steps\)/);
    assert.match(md, /\*\*Status:\*\* Approved .*\*\*Priority:\*\* P1 .*\*\*Folder:\*\* Login/);
    assert.match(md, /\| 1 \| Tap Sign in \| — \| Home shown \|/);

    const folder = await exec(["--folder", "Login", "--app", "AppOne", "--batch", "FEAT-1"]);
    assert.match(folder.stdout, /kept .*PROJ-T5\.md/);
    assert.match(folder.stdout, /wrote .*PROJ-T6\.md/);

    name = "Sign in works (changed)";
    const again = await exec(["PROJ-T5", "--app", "AppOne", "--batch", "FEAT-1", "--force"]);
    assert.match(again.stdout, /updated .*PROJ-T5\.md \(changed in Zephyr\)/);
    assert.ok(
      requests.every((r) => r.startsWith("GET ")),
      requests.join(", "),
    );

    // A failed request ends with exit code 1 (never a crash code), and says what failed.
    const target = ["--app", "AppOne", "--batch", "FEAT-1"];
    await assert.rejects(exec(["PROJ-T5", "PROJ-T404", "--force", ...target]), (e) => {
      assert.equal(e.code, 1);
      assert.match(e.stdout, /same .*PROJ-T5\.md/);
      assert.match(e.stderr, /PROJ-T404: .*HTTP 404/);
      assert.match(e.stderr, /1 of 2 case\(s\) not fetched/);
      return true;
    });
    delete routes["/v2/folders"];
    await assert.rejects(exec(["--folder", "Login", ...target]), (e) => {
      assert.equal(e.code, 1);
      assert.match(e.stderr, /folders.*HTTP 404/);
      return true;
    });
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true });
  }
});

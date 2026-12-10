// Unit tests for the tool scripts' framework-config behaviour: the valid apps come from the
// repo's framework.config.json, and a missing file or key fails loudly (exit 2).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// fetch-jira-story: the valid apps come from framework.config.json `apps[].name`. No network:
// every case here stops before the fetch.
const fetchScript = path.join(import.meta.dirname, "..", "scripts", "fetch-jira-story.mjs");
const jiraEnv = {
  ...process.env,
  JIRA_HOST: "http://127.0.0.1:9",
  JIRA_EMAIL: "probe@example.invalid",
  JIRA_API_TOKEN: "x",
};
const fetchStory = (config, ...args) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-story-"));
  if (config !== null) fs.writeFileSync(path.join(dir, "framework.config.json"), config);
  const r = spawnSync("node", [fetchScript, ...args], { cwd: dir, encoding: "utf8", env: jiraEnv });
  fs.rmSync(dir, { recursive: true });
  return r;
};
const twoApps = JSON.stringify({ apps: [{ name: "AppOne" }, { name: "AppTwo" }] });

test("fetch-jira-story: an app not in framework.config.json is rejected", () => {
  const r = fetchStory(twoApps, "KEY-1", "--app", "AppThree");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Unknown --app "AppThree"\. Valid apps: AppOne, AppTwo/);
});

test("fetch-jira-story: usage lists the configured apps", () => {
  const r = fetchStory(twoApps);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Valid apps: AppOne, AppTwo/);
});

test("fetch-jira-story: missing or empty apps fails with exit 2", () => {
  for (const config of [null, "{}", JSON.stringify({ apps: [] }), JSON.stringify({ apps: [{}] })]) {
    const r = fetchStory(config, "KEY-1", "--app", "AppOne");
    assert.equal(r.status, 2, String(config));
  }
});

#!/usr/bin/env node
/**
 * Zephyr test-case fetcher (read-only) for igs-import-test-cases: fetches existing Zephyr Scale
 * test cases — by key, or every case in one test-case folder — and writes each one, word for
 * word, as a Markdown source file in the batch's folder:
 *
 *   apps/<App>/test-artifacts/<BATCH-ID>/source/<KEY>.md
 *
 * Usage: npx igs-fetch-test-cases <KEY>... --app <App> --batch <BATCH-ID> [--force]
 *    or: npx igs-fetch-test-cases --folder "<Zephyr folder name>" --app <App> --batch <BATCH-ID>
 *
 * <BATCH-ID> is <PREFIX>-<number> (e.g. FEAT-1), so the batch's case IDs (FEAT-1-TC01) are the
 * form the impact map, the audit and the Zephyr reporter read. An existing source file is kept
 * unless --force. Nothing is ever written to Zephyr.
 *
 * Requires in .env: ZEPHYR_API_TOKEN, ZEPHYR_PROJECT_KEY (every key must be in that project).
 * ZEPHYR_BASE_URL overrides the API address (tests, proxies).
 */
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

import { log } from "@igs/mobile-core/log";
import { ZephyrClient } from "@igs/mobile-core/zephyr";

import { readFrameworkApps } from "./lib/framework-config.mjs";
import { renderTestCaseSource } from "./lib/test-case-source.mjs";

dotenv.config();

const BATCH_RE = /^[A-Z][A-Z0-9]*-\d+$/;
const KEY_RE = /^[A-Z][A-Z0-9_]*-T\d+$/;
const args = process.argv.slice(2);
const FLAGS_WITH_VALUE = new Set(["--app", "--batch", "--folder"]);

/** The value after a named flag (`--app X`), or undefined if the flag wasn't passed. */
function flagValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/** Print usage and exit 1. */
function usage(apps) {
  log.error("Usage: npx igs-fetch-test-cases <KEY>... --app <App> --batch <BATCH-ID> [--force]");
  log.info(
    '   or: npx igs-fetch-test-cases --folder "<Zephyr folder>" --app <App> --batch <BATCH-ID>',
  );
  log.info("   <BATCH-ID>: <PREFIX>-<number>, e.g. FEAT-1 (case IDs become FEAT-1-TC01)");
  log.info("   Writes apps/<App>/test-artifacts/<BATCH-ID>/source/<KEY>.md (read-only copies)");
  log.info(`   Valid apps: ${apps.join(", ")}`);
  process.exit(1);
}

const apps = readFrameworkApps();
const app = flagValue("--app");
const batch = flagValue("--batch");
const folder = flagValue("--folder");
const force = args.includes("--force");
const keys = args.filter((a, i) => !a.startsWith("-") && !FLAGS_WITH_VALUE.has(args[i - 1]));

if (!app || !batch || (!keys.length && !folder)) usage(apps);
if (!apps.includes(app)) {
  log.error(`Unknown --app "${app}". Valid apps: ${apps.join(", ")}`);
  process.exit(1);
}
if (!BATCH_RE.test(batch)) {
  log.error(`--batch "${batch}" is not <PREFIX>-<number> (e.g. FEAT-1).`);
  process.exit(1);
}
const badKeys = keys.filter((k) => !KEY_RE.test(k));
if (badKeys.length) {
  log.error(`Not a Zephyr test-case key (<PROJ>-T<number>): ${badKeys.join(", ")}`);
  process.exit(1);
}

const token = process.env.ZEPHYR_API_TOKEN;
const project = process.env.ZEPHYR_PROJECT_KEY;
if (!token || !project) {
  log.error("Missing Zephyr configuration in .env. Required: ZEPHYR_API_TOKEN, ZEPHYR_PROJECT_KEY");
  process.exit(1);
}
const otherProject = keys.filter((k) => !k.startsWith(`${project}-T`));
if (otherProject.length) {
  log.error(`Not in project ${project} (ZEPHYR_PROJECT_KEY): ${otherProject.join(", ")}`);
  process.exit(1);
}

const zephyr = new ZephyrClient(token, project, {
  ...(process.env.ZEPHYR_BASE_URL && { baseUrl: process.env.ZEPHYR_BASE_URL }),
});
const outDir = path.join("apps", app, "test-artifacts", batch, "source");

/** Fetch one case with its steps and names, and write (or keep) its source file. */
async function fetchOne(key) {
  const file = path.join(outDir, `${key}.md`);
  if (fs.existsSync(file) && !force) return `kept     ${file} (exists; --force to re-fetch)`;
  const testCase = await zephyr.getTestCase(key);
  const steps = await zephyr.getTestSteps(key);
  const idOf = (field) =>
    testCase[field] && typeof testCase[field].id === "number" ? testCase[field].id : undefined;
  const nameOf = async (kind, field) =>
    idOf(field) === undefined ? undefined : zephyr.nameOf(kind, idOf(field));
  const names = {
    status: await nameOf("statuses", "status"),
    priority: await nameOf("priorities", "priority"),
    folder: await nameOf("folders", "folder"),
  };
  const text = renderTestCaseSource({
    testCase,
    steps,
    names,
    fetchedAt: new Date().toISOString(),
  });
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(file, text);
  if (before === undefined) return `wrote    ${file} (${steps.length} steps)`;
  const same = (t) => t.replace(/\*\*Fetched:\*\* \S+/, "");
  return same(before) === same(text) ? `same     ${file}` : `updated  ${file} (changed in Zephyr)`;
}

/** Fetch every asked-for case; throws at the end if any of them could not be fetched. */
async function fetchAll() {
  const all = [...keys];
  if (folder) {
    for (const c of await zephyr.listTestCasesInFolder(folder))
      if (!all.includes(c.key)) all.push(c.key);
    log.info(`Folder "${folder}": ${all.length - keys.length} case(s).`);
  }
  let failed = 0;
  for (const key of all) {
    try {
      log.info(await fetchOne(key));
    } catch (e) {
      failed++;
      log.error(`${key}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (failed) throw new Error(`${failed} of ${all.length} case(s) not fetched.`);
  log.info(`Done: ${all.length} case(s) in ${outDir}.`);
}

// After a request, set the exit code and let Node end by itself (as igs-fetch-jira-story does):
// process.exit() while fetch's sockets are closing can crash Node on Windows (0xC0000409).
try {
  await fetchAll();
} catch (e) {
  log.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}

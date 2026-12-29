#!/usr/bin/env node
/**
 * AWS Device Farm Runner
 * Packages tests, uploads app + test bundle + testspec, and schedules a run.
 * Runs from a machine with the AWS CLI, or from GitHub Actions (.github/workflows/devicefarm.yml).
 *
 * Usage:
 *   npm run test:devicefarm:aws              # schedule, print the console URL
 *   npm run test:devicefarm:aws -- --wait    # schedule and wait for the result
 *
 * Platform: PLATFORM=android (default) or ios. Each platform has its own build, device pool and
 * test spec:
 *   android  ANDROID_APP_PATH (.apk), AWS_DEVICE_FARM_DEVICE_POOL_ARN,     testspec.yaml
 *   ios      IOS_APP_PATH (.ipa),     AWS_DEVICE_FARM_IOS_DEVICE_POOL_ARN, testspec.ios.yaml
 * The device pool is set up once in AWS (which devices, how many); a run names only its ARN.
 *
 * Billing: DEVICEFARM_BILLING_METHOD=METERED (default, pay-as-you-go per device minute) or
 * UNMETERED (only with a purchased device slot; a slot run sent as METERED is billed per minute).
 *
 * Test selection (optional, the same names as a local run): TC_SPEC (one spec file, repo-relative)
 * and TC_GREP (a test-title filter, brackets literal). They travel in the bundle as
 * devicefarm-run.json with the platform, which config/wdio.devicefarm.conf.ts reads; secrets
 * never go in it.
 * The result is written to reports/devicefarm-run.json and, in GitHub Actions, the job summary.
 * With --wait, the run's Allure results are fetched into allure-results/ (scripts/devicefarm-artifacts.ts).
 */

import { execSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { fileURLToPath } from "url";
import "dotenv/config";

import { log } from "@igs/mobile-core/log";

import { ANDROID_APP, IOS_APP } from "../config/app.config";

import { type AllureFetch, fetchAllureResults } from "./devicefarm-artifacts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

type DeviceFarmPlatform = "android" | "ios";

/** What differs between an Android and an iOS run. */
const PLATFORMS = {
  android: {
    label: "Android",
    poolEnv: "AWS_DEVICE_FARM_DEVICE_POOL_ARN",
    appEnv: "ANDROID_APP_PATH",
    appFile: ANDROID_APP.file,
    appType: "ANDROID_APP",
    testspec: "testspec.yaml",
  },
  ios: {
    label: "iOS",
    poolEnv: "AWS_DEVICE_FARM_IOS_DEVICE_POOL_ARN",
    appEnv: "IOS_APP_PATH",
    appFile: IOS_APP.file,
    appType: "IOS_APP",
    testspec: "testspec.ios.yaml",
  },
} as const;

const PLATFORM_NAME = (process.env.PLATFORM || "android").trim().toLowerCase();
if (PLATFORM_NAME !== "android" && PLATFORM_NAME !== "ios") {
  log.error(`❌ PLATFORM must be android or ios, not "${process.env.PLATFORM}".`);
  process.exit(1);
}
const PLATFORM_KEY: DeviceFarmPlatform = PLATFORM_NAME;
const PLATFORM = PLATFORMS[PLATFORM_KEY];

const BILLING_METHOD = (process.env.DEVICEFARM_BILLING_METHOD || "METERED").trim().toUpperCase();
if (BILLING_METHOD !== "METERED" && BILLING_METHOD !== "UNMETERED") {
  log.error(
    `❌ DEVICEFARM_BILLING_METHOD must be METERED or UNMETERED, not "${process.env.DEVICEFARM_BILLING_METHOD}".`,
  );
  process.exit(1);
}

const PROJECT_ARN = process.env.AWS_DEVICE_FARM_PROJECT_ARN;
const DEVICE_POOL_ARN = process.env[PLATFORM.poolEnv];
const REGION = "us-west-2";
const APP_PATH = path.resolve(ROOT, PLATFORM.appFile);
const TESTSPEC_PATH = path.join(ROOT, PLATFORM.testspec);
const BUNDLE_PATH = path.join(ROOT, "test_bundle.zip");
/** Platform and test selection for the device host (non-secret run options only). */
const RUN_OPTIONS_FILE = "devicefarm-run.json";
const RUN_OPTIONS_PATH = path.join(ROOT, RUN_OPTIONS_FILE);
const REPORT_PATH = path.join(ROOT, "reports", "devicefarm-run.json");

type RunOptions = { PLATFORM: DeviceFarmPlatform; TC_SPEC?: string; TC_GREP?: string };

/**
 * Runs a command and returns its output. `shown` is what the log writes instead of the command,
 * for one that carries a credential (the pre-signed upload URL).
 */
function run(cmd: string, shown = cmd, cwd = ROOT): string {
  log.info(`▶ ${shown}`);
  return execSync(cmd, { encoding: "utf8", cwd, stdio: ["pipe", "pipe", "pipe"] }).trim();
}

function awsCmd(args: string): string {
  return run(`aws devicefarm ${args} --region ${REGION} --output json`);
}

function waitForUpload(arn: string): boolean {
  log.info("⏳ Waiting for upload to complete...");
  for (let i = 0; i < 60; i++) {
    const result = JSON.parse(awsCmd(`get-upload --arn "${arn}"`));
    const status = result.upload.status;
    if (status === "SUCCEEDED") return true;
    if (status === "FAILED") throw new Error(`Upload failed: ${result.upload.message}`);
    execSync(process.platform === "win32" ? "timeout /t 5 /nobreak >nul" : "sleep 5", {
      stdio: "ignore",
    });
  }
  throw new Error("Upload timed out");
}

function upload(name: string, type: string): string {
  log.info(`📤 Creating upload: ${name} (${type})`);
  const result = JSON.parse(
    awsCmd(`create-upload --project-arn "${PROJECT_ARN}" --name "${name}" --type ${type}`),
  );
  const uploadArn = result.upload.arn;
  const url = result.upload.url;

  // Upload file via curl
  const filePath =
    type === PLATFORM.appType
      ? APP_PATH
      : type === "APPIUM_NODE_TEST_PACKAGE"
        ? BUNDLE_PATH
        : TESTSPEC_PATH;

  log.info(`📁 Uploading ${path.basename(filePath)}...`);
  run(`curl -s -T "${filePath}" "${url}"`, `curl -s -T "${filePath}" <pre-signed upload URL>`);
  waitForUpload(uploadArn);
  log.info(`✅ Upload complete: ${uploadArn}`);
  return uploadArn;
}

/** Write devicefarm-run.json: the platform, plus TC_SPEC / TC_GREP when set. */
function writeRunOptions(): RunOptions {
  const options: RunOptions = { PLATFORM: PLATFORM_KEY };
  const spec = process.env.TC_SPEC?.trim();
  const grep = process.env.TC_GREP?.trim();
  if (spec) {
    if (!fs.existsSync(path.join(ROOT, spec))) throw new Error(`TC_SPEC not found: ${spec}`);
    options.TC_SPEC = spec.split(path.sep).join("/");
  }
  if (grep) options.TC_GREP = grep;
  fs.writeFileSync(RUN_OPTIONS_PATH, `${JSON.stringify(options, null, 2)}\n`);
  const filtered = Boolean(options.TC_SPEC || options.TC_GREP);
  log.info(
    `🎯 ${PLATFORM.label}, test selection: ${filtered ? JSON.stringify(options) : "every spec of the app"}`,
  );
  return options;
}

// Saved API tokens (the *Token*.json files in apps/<App>/.state/): secrets, never packed into the
// test bundle.
const TOKEN_EXCLUDES = ["apps/*/.state/*Token*.json", "*/.state/*Token*.json"];

/** A path in the archive that is a saved API token file. */
const TOKEN_FILE_PATTERN = /\/\.state\/[^/]*Token[^/]*\.json$/;

/**
 * The token files a built bundle holds (none, unless an exclude failed).
 * @returns The archive paths of any API token file in test_bundle.zip
 */
function bundledTokenFiles(): string[] {
  const listing = run(
    process.platform === "win32" ? "tar -t -f test_bundle.zip" : "unzip -Z1 test_bundle.zip",
  );
  return listing.split(/\r?\n/).filter((entry) => TOKEN_FILE_PATTERN.test(entry));
}

function packageTests() {
  log.info("📦 Packaging test bundle...");
  if (fs.existsSync(BUNDLE_PATH)) fs.unlinkSync(BUNDLE_PATH);
  const items = [
    // node_modules intentionally excluded — they are Windows-built and would fail on Device Farm's host.
    // The testspec runs `npm ci` on the Device Farm host, then builds the shared workspace
    // packages, so their sources ship in the bundle.
    "packages",
    "tsconfig.base.json",
    "package.json",
    "package-lock.json",
    "apps",
    "config",
    "utilities",
    "tsconfig.json",
    PLATFORM.testspec,
    RUN_OPTIONS_FILE,
  ];
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "devicefarm-"));
  for (const item of items) {
    const from = path.join(ROOT, item);
    if (fs.existsSync(from))
      fs.cpSync(from, path.join(stage, item), {
        recursive: true,
        filter: (source) => !/[\\/](node_modules|dist)$/.test(source),
      });
  }
  const existing = fs.readdirSync(stage);
  // Device Farm requires a proper PKZIP archive.
  // On Linux / macOS (incl. GitHub Actions) use `zip -rq`; on Windows fall back to `tar -a`.
  // -q (quiet) suppresses per-file output to prevent ENOBUFS on large node_modules.
  // Saved API tokens under apps/<App>/.state/ are secrets and never leave this machine.
  const zipCmd =
    process.platform === "win32"
      ? `tar -a -c -f "${BUNDLE_PATH}" ${TOKEN_EXCLUDES.map((g) => `--exclude="${g}"`).join(" ")} ${existing.join(" ")}`
      : `zip -rq "${BUNDLE_PATH}" ${existing.join(" ")} ${TOKEN_EXCLUDES.map((g) => `-x "${g}"`).join(" ")}`;
  run(zipCmd, zipCmd, stage);
  fs.rmSync(stage, { recursive: true, force: true });
  const leaked = bundledTokenFiles();
  if (leaked.length > 0) {
    fs.unlinkSync(BUNDLE_PATH);
    throw new Error(
      `The test bundle held API token files (${leaked.join(", ")}); it was deleted, nothing was uploaded.`,
    );
  }
  log.info(
    `✅ Created: test_bundle.zip (${(fs.statSync(BUNDLE_PATH).size / 1024 / 1024).toFixed(1)} MB)`,
  );
}

type DeviceFarmRun = {
  arn: string;
  status: string;
  result: string;
  deviceMinutes?: { total: number };
  counters?: { passed: number; failed: number; skipped: number };
};

function scheduleRun(appArn: string, testPackageArn: string, testSpecArn: string): DeviceFarmRun {
  log.info("🚀 Scheduling Device Farm run...");
  const result = JSON.parse(
    awsCmd(
      `schedule-run --project-arn "${PROJECT_ARN}" --app-arn "${appArn}" --device-pool-arn "${DEVICE_POOL_ARN}" --name "IGS-${PLATFORM.label}-${new Date().toISOString().slice(0, 16)}" --test type=APPIUM_NODE,testPackageArn="${testPackageArn}",testSpecArn="${testSpecArn}" --configuration billingMethod=${BILLING_METHOD}`,
    ),
  );
  return result.run;
}

/** Record the run: reports/devicefarm-run.json and, in GitHub Actions, the job summary. */
function writeRunReport(
  runArn: string,
  consoleUrl: string,
  selection: RunOptions,
  finalRun?: DeviceFarmRun,
  allure?: AllureFetch,
) {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  const report = {
    platform: PLATFORM_KEY,
    billingMethod: BILLING_METHOD,
    runArn,
    consoleUrl,
    selection,
    status: finalRun?.status ?? "SCHEDULED",
    result: finalRun?.result ?? null,
    counters: finalRun?.counters ?? null,
    deviceMinutes: finalRun?.deviceMinutes?.total ?? null,
    allure: allure ?? null,
  };
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);

  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryFile) return;
  const scope = [
    selection.TC_SPEC ? `spec \`${selection.TC_SPEC}\`` : "every spec",
    selection.TC_GREP ? `grep \`${selection.TC_GREP}\`` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const lines = [
    `## AWS Device Farm run (${PLATFORM.label})`,
    "",
    `- Run: [open in the Device Farm console](${consoleUrl})`,
    `- Billing: ${BILLING_METHOD}`,
    `- Selection: ${scope}`,
  ];
  if (finalRun) {
    const c = finalRun.counters;
    lines.push(
      `- Result: **${finalRun.result}**`,
      `- Passed ${c?.passed ?? 0} · Failed ${c?.failed ?? 0} · Skipped ${c?.skipped ?? 0}`,
      `- Device minutes: ${Math.round(finalRun.deviceMinutes?.total ?? 0)}`,
      `- Allure results fetched: ${allure?.files ?? 0} files from ${allure?.zips ?? 0} of ${allure?.jobs ?? 0} job(s)${allure?.warnings.length ? ` (${allure.warnings.join("; ")})` : ""}`,
    );
  } else {
    lines.push("- Scheduled without waiting: the result is in the console.");
  }
  lines.push("", "Logs, video and the WebdriverIO output are the run's artifacts in the console.");
  fs.appendFileSync(summaryFile, `${lines.join("\n")}\n`);
}

function waitForRun(runArn: string): DeviceFarmRun {
  log.info("⏳ Waiting for run to complete (this may take several minutes)...");
  for (let i = 0; i < 120; i++) {
    const result = JSON.parse(awsCmd(`get-run --arn "${runArn}"`));
    const status = result.run.status;
    const resultVal = result.run.result;
    process.stdout.write(`\r  Status: ${status} | Result: ${resultVal || "PENDING"}   `);
    if (status === "COMPLETED") {
      process.stdout.write("\n"); // ends the status line above
      return result.run;
    }
    execSync(process.platform === "win32" ? "timeout /t 30 /nobreak >nul" : "sleep 30", {
      stdio: "ignore",
    });
  }
  throw new Error("Run timed out after 60 minutes");
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
async function main() {
  log.step("AWS Device Farm - IGS Test Runner");

  // Validate env
  if (!PROJECT_ARN) {
    log.error(
      "❌ AWS_DEVICE_FARM_PROJECT_ARN is not set. In GitHub Actions: the repository variable AWS_DEVICE_FARM_PROJECT_ARN (GITHUB-SETUP.md R8). Locally: add AWS_DEVICE_FARM_PROJECT_ARN=<arn> to your .env file.",
    );
    process.exit(1);
  }
  if (!DEVICE_POOL_ARN) {
    log.error(
      `❌ ${PLATFORM.poolEnv} is not set (the ${PLATFORM.label} device pool). In GitHub Actions: the repository variable ${PLATFORM.poolEnv} (GITHUB-SETUP.md R8). Locally: add ${PLATFORM.poolEnv}=<arn> to your .env file.`,
    );
    process.exit(1);
  }
  if (!fs.existsSync(APP_PATH)) {
    log.error(`❌ ${PLATFORM.label} build not found: ${APP_PATH} (set ${PLATFORM.appEnv})`);
    process.exit(1);
  }
  log.info(`Platform: ${PLATFORM.label} · billing: ${BILLING_METHOD}`);

  // Step 1: Package (with the platform and test selection)
  const selection = writeRunOptions();
  packageTests();

  // Step 2: Upload app
  const appArn = upload(path.basename(APP_PATH), PLATFORM.appType);

  // Step 3: Upload test bundle
  const testPackageArn = upload("test_bundle.zip", "APPIUM_NODE_TEST_PACKAGE");

  // Step 4: Upload testspec
  const testSpecArn = upload(PLATFORM.testspec, "APPIUM_NODE_TEST_SPEC");

  // Step 5: Schedule run
  const runInfo = scheduleRun(appArn, testPackageArn, testSpecArn);
  log.info(`✅ Run scheduled: ${runInfo.arn}`);
  const projectId = PROJECT_ARN.split(":").pop();
  const runId = runInfo.arn.split(":").pop();
  const consoleUrl = `https://us-west-2.console.aws.amazon.com/devicefarm/home?region=us-west-2#/projects/${projectId}/runs/${runId}`;
  log.info(`🔗 Console: ${consoleUrl}`);

  // Step 6: Wait for completion (optional)
  const waitFlag = process.argv.includes("--wait");
  if (waitFlag) {
    const finalRun = waitForRun(runInfo.arn);
    log.info(`📊 Result: ${finalRun.result}`);
    log.info(`⏱️ Duration: ${Math.round(finalRun.deviceMinutes?.total || 0)} device minutes`);
    log.info(`✅ Passed: ${finalRun.counters?.passed || 0}`);
    log.info(`❌ Failed: ${finalRun.counters?.failed || 0}`);
    log.info(`⚠️ Skipped: ${finalRun.counters?.skipped || 0}`);
    const allure = await fetchAllureResults(runInfo.arn, ROOT, awsCmd);
    log.info(
      `📄 Allure results: ${allure.files} files from ${allure.zips} of ${allure.jobs} job(s)`,
    );
    for (const w of allure.warnings) log.warn(`⚠️ ${w}`);
    writeRunReport(runInfo.arn, consoleUrl, selection, finalRun, allure);
    if (finalRun.result !== "PASSED") process.exit(1);
  } else {
    writeRunReport(runInfo.arn, consoleUrl, selection);
    log.info(
      "💡 Run started in the background. To wait for the result: npm run test:devicefarm:aws -- --wait",
    );
  }
}

main().catch((err) => {
  log.error(`❌ Error: ${err.message}`);
  process.exit(1);
});

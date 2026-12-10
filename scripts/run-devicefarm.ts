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
 * Test selection (optional, the same names as a local run): TC_SPEC (one spec file, repo-relative)
 * and TC_GREP (a test-title filter, brackets literal). They travel in the bundle as
 * devicefarm-run.json, which config/wdio.devicefarm.conf.ts reads; secrets never go in it.
 * The result is written to reports/devicefarm-run.json and, in GitHub Actions, the job summary.
 */

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import "dotenv/config";

import { ANDROID_APP } from "../config/app.config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PROJECT_ARN = process.env.AWS_DEVICE_FARM_PROJECT_ARN;
const DEVICE_POOL_ARN = process.env.AWS_DEVICE_FARM_DEVICE_POOL_ARN;
const REGION = "us-west-2";
const APK_PATH = path.resolve(ROOT, ANDROID_APP.file);
const TESTSPEC_PATH = path.join(ROOT, "testspec.yaml");
const BUNDLE_PATH = path.join(ROOT, "test_bundle.zip");
/** Test selection for the device host (non-secret run options only). */
const RUN_OPTIONS_FILE = "devicefarm-run.json";
const RUN_OPTIONS_PATH = path.join(ROOT, RUN_OPTIONS_FILE);
const REPORT_PATH = path.join(ROOT, "reports", "devicefarm-run.json");

type RunOptions = { TC_SPEC?: string; TC_GREP?: string };

function run(cmd: string): string {
  console.log(`  ▶ ${cmd}`);
  return execSync(cmd, { encoding: "utf8", cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] }).trim();
}

function awsCmd(args: string): string {
  return run(`aws devicefarm ${args} --region ${REGION} --output json`);
}

function waitForUpload(arn: string): boolean {
  console.log("  ⏳ Waiting for upload to complete...");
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
  console.log(`\n📤 Creating upload: ${name} (${type})`);
  const result = JSON.parse(
    awsCmd(`create-upload --project-arn "${PROJECT_ARN}" --name "${name}" --type ${type}`),
  );
  const uploadArn = result.upload.arn;
  const url = result.upload.url;

  // Upload file via curl
  const filePath =
    type === "ANDROID_APP"
      ? APK_PATH
      : type === "APPIUM_NODE_TEST_PACKAGE"
        ? BUNDLE_PATH
        : TESTSPEC_PATH;

  console.log(`  📁 Uploading ${path.basename(filePath)}...`);
  run(`curl -s -T "${filePath}" "${url}"`);
  waitForUpload(uploadArn);
  console.log(`  ✅ Upload complete: ${uploadArn}`);
  return uploadArn;
}

/** Write devicefarm-run.json when TC_SPEC / TC_GREP is set; remove a stale one otherwise. */
function writeRunOptions(): RunOptions {
  const options: RunOptions = {};
  const spec = process.env.TC_SPEC?.trim();
  const grep = process.env.TC_GREP?.trim();
  if (spec) {
    if (!fs.existsSync(path.join(ROOT, spec))) throw new Error(`TC_SPEC not found: ${spec}`);
    options.TC_SPEC = spec.split(path.sep).join("/");
  }
  if (grep) options.TC_GREP = grep;
  if (fs.existsSync(RUN_OPTIONS_PATH)) fs.unlinkSync(RUN_OPTIONS_PATH);
  if (Object.keys(options).length > 0) {
    fs.writeFileSync(RUN_OPTIONS_PATH, `${JSON.stringify(options, null, 2)}\n`);
    console.log(`\n🎯 Test selection: ${JSON.stringify(options)}`);
  } else {
    console.log("\n🎯 Test selection: every spec of the app");
  }
  return options;
}

function packageTests() {
  console.log("\n📦 Packaging test bundle...");
  if (fs.existsSync(BUNDLE_PATH)) fs.unlinkSync(BUNDLE_PATH);
  const items = [
    // node_modules intentionally excluded — they are Windows-built and would fail on Device Farm's Linux host.
    // testspec.yaml runs `npm ci` on the Device Farm host to install platform-correct packages,
    // then builds the shared workspace packages, so their sources ship in the bundle.
    "packages",
    "tsconfig.base.json",
    "apps",
    "config",
    "utilities",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "testspec.yaml",
    RUN_OPTIONS_FILE,
  ];
  const existing = items.filter((i) => fs.existsSync(path.join(ROOT, i)));
  // Device Farm requires a proper PKZIP archive.
  // On Linux / macOS (incl. GitHub Actions) use `zip -rq`; on Windows fall back to `tar -a`.
  // -q (quiet) suppresses per-file output to prevent ENOBUFS on large node_modules.
  const zipCmd =
    process.platform === "win32"
      ? `tar -a -c -f test_bundle.zip ${existing.join(" ")}`
      : `zip -rq test_bundle.zip ${existing.join(" ")}`;
  run(zipCmd);
  console.log(
    `  ✅ Created: test_bundle.zip (${(fs.statSync(BUNDLE_PATH).size / 1024 / 1024).toFixed(1)} MB)`,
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
  console.log("\n🚀 Scheduling Device Farm run...");
  const result = JSON.parse(
    awsCmd(
      `schedule-run --project-arn "${PROJECT_ARN}" --app-arn "${appArn}" --device-pool-arn "${DEVICE_POOL_ARN}" --name "IGS-${new Date().toISOString().slice(0, 16)}" --test type=APPIUM_NODE,testPackageArn="${testPackageArn}",testSpecArn="${testSpecArn}"`,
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
) {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  const report = {
    runArn,
    consoleUrl,
    selection,
    status: finalRun?.status ?? "SCHEDULED",
    result: finalRun?.result ?? null,
    counters: finalRun?.counters ?? null,
    deviceMinutes: finalRun?.deviceMinutes?.total ?? null,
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
    "## AWS Device Farm run",
    "",
    `- Run: [open in the Device Farm console](${consoleUrl})`,
    `- Selection: ${scope}`,
  ];
  if (finalRun) {
    const c = finalRun.counters;
    lines.push(
      `- Result: **${finalRun.result}**`,
      `- Passed ${c?.passed ?? 0} · Failed ${c?.failed ?? 0} · Skipped ${c?.skipped ?? 0}`,
      `- Device minutes: ${Math.round(finalRun.deviceMinutes?.total ?? 0)}`,
    );
  } else {
    lines.push("- Scheduled without waiting: the result is in the console.");
  }
  lines.push("", "Logs, video and the WebdriverIO output are the run's artifacts in the console.");
  fs.appendFileSync(summaryFile, `${lines.join("\n")}\n`);
}

function waitForRun(runArn: string): DeviceFarmRun {
  console.log("  ⏳ Waiting for run to complete (this may take several minutes)...");
  for (let i = 0; i < 120; i++) {
    const result = JSON.parse(awsCmd(`get-run --arn "${runArn}"`));
    const status = result.run.status;
    const resultVal = result.run.result;
    process.stdout.write(`\r  Status: ${status} | Result: ${resultVal || "PENDING"}   `);
    if (status === "COMPLETED") {
      console.log("\n");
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
  console.log("═══════════════════════════════════════════════════");
  console.log("  AWS Device Farm - IGS Test Runner");
  console.log("═══════════════════════════════════════════════════");

  // Validate env
  if (!PROJECT_ARN) {
    console.error("❌ AWS_DEVICE_FARM_PROJECT_ARN is not set.");
    console.error(
      "   In GitHub Actions: the repository variable AWS_DEVICE_FARM_PROJECT_ARN (GITHUB-SETUP.md R8)",
    );
    console.error("   Locally: add AWS_DEVICE_FARM_PROJECT_ARN=<arn> to your .env file");
    process.exit(1);
  }
  if (!DEVICE_POOL_ARN) {
    console.error("❌ AWS_DEVICE_FARM_DEVICE_POOL_ARN is not set.");
    console.error(
      "   In GitHub Actions: the repository variable AWS_DEVICE_FARM_DEVICE_POOL_ARN (GITHUB-SETUP.md R8)",
    );
    console.error("   Locally: add AWS_DEVICE_FARM_DEVICE_POOL_ARN=<arn> to your .env file");
    process.exit(1);
  }
  if (!fs.existsSync(APK_PATH)) {
    console.error(`❌ APK not found: ${APK_PATH}`);
    process.exit(1);
  }

  // Step 1: Package (with the test selection, if any)
  const selection = writeRunOptions();
  packageTests();

  // Step 2: Upload app
  const appArn = upload(path.basename(APK_PATH), "ANDROID_APP");

  // Step 3: Upload test bundle
  const testPackageArn = upload("test_bundle.zip", "APPIUM_NODE_TEST_PACKAGE");

  // Step 4: Upload testspec
  const testSpecArn = upload("testspec.yaml", "APPIUM_NODE_TEST_SPEC");

  // Step 5: Schedule run
  const runInfo = scheduleRun(appArn, testPackageArn, testSpecArn);
  console.log(`  ✅ Run scheduled: ${runInfo.arn}`);
  const projectId = PROJECT_ARN.split(":").pop();
  const runId = runInfo.arn.split(":").pop();
  const consoleUrl = `https://us-west-2.console.aws.amazon.com/devicefarm/home?region=us-west-2#/projects/${projectId}/runs/${runId}`;
  console.log(`  🔗 Console: ${consoleUrl}`);

  // Step 6: Wait for completion (optional)
  const waitFlag = process.argv.includes("--wait");
  if (waitFlag) {
    const finalRun = waitForRun(runInfo.arn);
    console.log(`  📊 Result: ${finalRun.result}`);
    console.log(`  ⏱️  Duration: ${Math.round(finalRun.deviceMinutes?.total || 0)} device minutes`);
    console.log(`  ✅ Passed: ${finalRun.counters?.passed || 0}`);
    console.log(`  ❌ Failed: ${finalRun.counters?.failed || 0}`);
    console.log(`  ⚠️  Skipped: ${finalRun.counters?.skipped || 0}`);
    writeRunReport(runInfo.arn, consoleUrl, selection, finalRun);
    if (finalRun.result !== "PASSED") process.exit(1);
  } else {
    writeRunReport(runInfo.arn, consoleUrl, selection);
    console.log("\n  💡 Run started in background. Add --wait flag to wait for results.");
    console.log("     npm run test:devicefarm:aws -- --wait");
  }
}

main().catch((err) => {
  console.error(`\n❌ Error: ${err.message}`);
  process.exit(1);
});

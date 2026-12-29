/**
 * The Allure results of a finished AWS Device Farm run (IGS review AR165-032).
 *
 * On the device host, config/wdio.devicefarm.conf.ts writes Allure results into
 * $DEVICEFARM_LOG_DIR/allure-results; Device Farm keeps that folder as each job's "Customer
 * Artifacts" zip (testspec.yaml / testspec.ios.yaml: `artifacts: - $DEVICEFARM_LOG_DIR`). This
 * downloads the zip of every job (one per device) and merges every `allure-results` folder in it
 * into `<root>/allure-results`, so the Allure report and the run analysis can be built as for a
 * local run. Called by scripts/run-devicefarm.ts after a run it waited for (`--wait`).
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/** What the merge found, for the run record and the job summary. */
export type AllureFetch = { jobs: number; zips: number; files: number; warnings: string[] };

type Artifact = { name?: string; type?: string; extension?: string; url?: string };

/** Unzips `zip` into `dir`: `unzip` (Linux, macOS), else `tar` (bsdtar reads zip; Windows 10+). */
function unzip(zip: string, dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  try {
    execFileSync("unzip", ["-o", "-q", zip, "-d", dir], { stdio: "ignore" });
  } catch {
    // Windows' own tar.exe (bsdtar) reads zip; a GNU tar first on PATH (Git Bash) reads neither
    // zip nor "C:\…" paths, so name the system one.
    const tar =
      process.platform === "win32"
        ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    execFileSync(tar, ["-xf", zip, "-C", dir], { stdio: "ignore" });
  }
}

/** Every folder named `allure-results` under `dir`. */
export function findAllureDirs(dir: string): string[] {
  const found: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = path.join(dir, e.name);
    if (e.name === "allure-results") found.push(p);
    else found.push(...findAllureDirs(p));
  }
  return found;
}

/**
 * Copies the files of each folder into `target`. Allure result files have unique (UUID) names, so
 * the devices' results merge; a name already there is kept, not overwritten.
 * @returns the number of files copied
 */
export function mergeAllureDirs(dirs: string[], target: string): number {
  fs.mkdirSync(target, { recursive: true });
  let copied = 0;
  for (const dir of dirs) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isFile()) continue;
      const to = path.join(target, e.name);
      if (fs.existsSync(to)) continue;
      fs.copyFileSync(path.join(dir, e.name), to);
      copied++;
    }
  }
  return copied;
}

/**
 * Downloads every job's Customer Artifacts of the run and merges their Allure results into
 * `<root>/allure-results`. Never throws: a run whose results cannot be fetched still has its
 * Device Farm result; the problem is returned as a warning.
 * @param runArn - the finished run
 * @param root - the repo root (allure-results/ goes there)
 * @param aws - runs `aws devicefarm <args>` and returns its JSON output
 */
export async function fetchAllureResults(
  runArn: string,
  root: string,
  aws: (args: string) => string,
): Promise<AllureFetch> {
  const out: AllureFetch = { jobs: 0, zips: 0, files: 0, warnings: [] };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "devicefarm-artifacts-"));
  try {
    const jobs: Array<{ arn: string; name?: string }> =
      JSON.parse(aws(`list-jobs --arn "${runArn}"`)).jobs ?? [];
    out.jobs = jobs.length;
    const dirs: string[] = [];
    for (const [i, job] of jobs.entries()) {
      const artifacts: Artifact[] =
        JSON.parse(aws(`list-artifacts --arn "${job.arn}" --type FILE`)).artifacts ?? [];
      const customer = artifacts.filter((a) => a.type === "CUSTOMER_ARTIFACT" && a.url);
      if (customer.length === 0) {
        out.warnings.push(`job ${job.name ?? i + 1}: no Customer Artifacts`);
        continue;
      }
      for (const [j, a] of customer.entries()) {
        const response = await fetch(a.url!);
        if (!response.ok) {
          out.warnings.push(`job ${job.name ?? i + 1}: download HTTP ${response.status}`);
          continue;
        }
        const zip = path.join(work, `job-${i}-${j}.${a.extension || "zip"}`);
        fs.writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
        const dir = path.join(work, `job-${i}-${j}`);
        unzip(zip, dir);
        out.zips++;
        dirs.push(...findAllureDirs(dir));
      }
    }
    if (dirs.length === 0) out.warnings.push("no allure-results folder in the Customer Artifacts");
    out.files = mergeAllureDirs(dirs, path.join(root, "allure-results"));
  } catch (error) {
    out.warnings.push(`fetching the Allure results failed: ${(error as Error).message}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return out;
}

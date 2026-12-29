/**
 * The run plan: which spec files a run covers, the local or cloud targets, and how one spec's tests
 * or several spec files are split across devices. Used by createWdioConfig (createWdioConfig.ts).
 * Moved out of it for its size (IGS review AR-165, AR165-029), unchanged.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { log } from "@igs/mobile-core/log";

import type { Platform } from "../platform";

import type { RunPlan, Target, WdioConfigOptions, WdioRunContext } from "./createWdioConfig";
import { detectAndroidDevices, detectIosDevices, type PlatformSelection } from "./devices";
import {
  dealRoundRobin,
  extractTests,
  findSpecFiles,
  grepForTokens,
  splitEvenly,
} from "./testSplit";

const platformOf = (caps: WebdriverIO.Capabilities): Platform =>
  String((caps as { platformName?: string }).platformName ?? "").toLowerCase() === "ios"
    ? "ios"
    : "android";

/** Value of a `--name value` or `--name=value` CLI flag, if present. */
export function cliValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index >= 0) return argv[index + 1];
  const joined = argv.find((arg) => arg.startsWith(`${name}=`));
  return joined === undefined ? undefined : joined.slice(name.length + 1);
}

/**
 * The spec files this run covers: TC_SPEC (relative to `rootDir`), else a CLI `--spec` file
 * (relative to the working directory, as WDIO resolves it), else the glob.
 */
export function activeSpecFiles(options: WdioConfigOptions, ctx: WdioRunContext): string[] {
  if (ctx.env.TC_SPEC) return [path.resolve(options.rootDir, ctx.env.TC_SPEC)];
  const cli = cliValue(ctx.argv, "--spec");
  if (cli && !/[*?]/.test(cli)) {
    const file = path.resolve(ctx.cwd, cli);
    if (fs.existsSync(file)) return [file];
  }
  return findSpecFiles(options.rootDir, options.specs);
}

export function localTargets(
  options: WdioConfigOptions,
  selection: PlatformSelection,
  ctx: WdioRunContext,
): Target[] {
  const devices = [
    ...(selection !== "ios" ? detectAndroidDevices(ctx.run, ctx.env) : []),
    ...(selection !== "android" ? detectIosDevices(ctx.run, ctx.env) : []),
  ];
  return devices.map((device) => {
    const build =
      device.platform === "ios" ? options.capabilities.ios : options.capabilities.android;
    return {
      // One session at a time per physical device: with several specs on one device, WDIO
      // would otherwise start the next spec on it while the first is still running.
      capabilities: {
        ...build(device),
        platformName: device.platform === "ios" ? "iOS" : "Android",
        "wdio:maxInstances": 1,
      } as WebdriverIO.Capabilities,
      platform: device.platform,
      label: { model: device.model, udid: device.udid, version: device.version },
    };
  });
}

export function cloudTargets(options: WdioConfigOptions, selection: PlatformSelection): Target[] {
  const chosen = options.capabilities.cloud.filter(
    (caps) => selection === "both" || platformOf(caps) === selection,
  );
  if (chosen.length === 0) {
    throw new Error(`createWdioConfig: no BrowserStack capability for PLATFORM=${selection}`);
  }
  return chosen.map((caps) => {
    const c = caps as Record<string, unknown>;
    const device = String(c["appium:deviceName"] ?? "unnamed device");
    if (!c["appium:app"]) {
      throw new Error(
        `createWdioConfig: BrowserStack capability "${device}" has no appium:app — set the app URL before a cloud run`,
      );
    }
    return {
      capabilities: caps,
      platform: platformOf(caps),
      label: {
        model: device,
        udid: "BrowserStack",
        version: String(c["appium:platformVersion"] ?? ""),
      },
    };
  });
}

/** What {@link plan} needs to know about the run. */
type PlanInput = {
  targets: Target[];
  specFiles: string[];
  parallel: boolean;
  cloud: boolean;
  testId: RegExp;
  /** TC_GREP as a mocha grep. */
  filter: string | undefined;
  /** A CLI `--mochaOpts.grep` was given (WDIO applies it over every worker's grep). */
  cliGrep: boolean;
};

/**
 * Decide which target runs what. Every target runs every spec unless all of these hold: PARALLEL,
 * a local run (BrowserStack devices are a coverage matrix: each runs everything), more than one
 * target, and no CLI `--mochaOpts.grep` (WDIO would replace each worker's grep with it). Then,
 * with several spec files, each platform's devices share the files round-robin (each file runs
 * once per platform); with one spec file, each platform's devices share its tests evenly through
 * mocha grep. A device left with nothing to run is not started.
 */
export function plan(input: PlanInput): RunPlan {
  const { targets, specFiles } = input;
  const none: RunPlan = { targets, grep: targets.map(() => null), specFiles };
  if (!input.parallel || targets.length <= 1 || specFiles.length === 0) return none;
  if (input.cloud) {
    log.info("BrowserStack: every device runs every spec (a device matrix is never split)");
    return none;
  }
  if (input.cliGrep) {
    log.warn(
      "--mochaOpts.grep replaces each device's grep, so work is not split; use TC_GREP to filter and split",
    );
    return none;
  }

  const byPlatform = (["android", "ios"] as const)
    .map((platform) => targets.filter((t) => t.platform === platform))
    .filter((group) => group.length > 0);
  const kept: Target[] = [];
  const grep: (string | null)[] = [];

  if (specFiles.length > 1) {
    for (const group of byPlatform) {
      dealRoundRobin(specFiles, group.length).forEach((files, i) => {
        if (files.length === 0) return;
        kept.push({
          ...group[i],
          capabilities: {
            ...group[i].capabilities,
            "wdio:specs": files,
          } as WebdriverIO.Capabilities,
        });
        grep.push(null);
      });
    }
    return { targets: kept, grep, specFiles };
  }

  const all = extractTests(fs.readFileSync(specFiles[0], "utf8"), input.testId);
  // An invalid filter isn't fatal here: mocha reports it when it applies the grep.
  const filterRegex = (() => {
    try {
      return input.filter ? new RegExp(input.filter) : undefined;
    } catch {
      return undefined;
    }
  })();
  // TC_GREP is matched against the whole title, as mocha would; each device's grep then names
  // only the chosen tests.
  const tests = filterRegex ? all.filter((t) => filterRegex.test(t.title)) : all;
  if (tests.length === 0) {
    log.warn(
      `No tests to split in ${path.basename(specFiles[0])}; every device runs the whole spec`,
    );
    return none;
  }
  const untagged = tests.filter((t) => !t.tagged).length;
  if (untagged > 0) {
    log.warn(
      `${untagged} test(s) without a ${input.testId} ID in ${path.basename(specFiles[0])} are matched by their full title`,
    );
  }
  for (const group of byPlatform) {
    splitEvenly(tests, group.length).forEach((chunk, i) => {
      if (chunk.length === 0) return;
      kept.push(group[i]);
      grep.push(grepForTokens(chunk.map((t) => t.key)));
    });
  }
  return { targets: kept, grep, specFiles };
}

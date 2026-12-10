/**
 * WebdriverIO config factory for the mobile app repos: device detection, splitting work across
 * devices, local Appium or BrowserStack, Allure environment and per-test console logs. Everything
 * app-specific (app binaries, identity capabilities, the BrowserStack device list, the spec glob,
 * the test-ID format, timeouts) is a required option; the app repo keeps its own `wdio.conf.ts`.
 *
 * Run switches (env vars, unchanged from the original config): EXECUTION_ENV (local | cloud;
 * unset or blank = local),
 * PLATFORM (android | ios | both; local default = what's connected), PARALLEL (true), TC_SPEC
 * (one spec file), TC_GREP (test filter), ZEPHYR_ENABLED (true), BROWSERSTACK_USERNAME /
 * BROWSERSTACK_ACCESS_KEY (cloud). CLI `--spec <file>` and `--mochaOpts.grep` work too.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { log } from "@igs/mobile-core/log";
import allureReporter from "@wdio/allure-reporter";
import { SoftAssertionService } from "expect-webdriverio";

import type { Platform } from "../platform";
import { attachBrowserScreenshot } from "../screenshots";
import { ZephyrReporter } from "../zephyrReporter";

import { createConsoleCapture } from "./consoleCapture";
import {
  detectAndroidDevices,
  detectIosDevices,
  resolvePlatform,
  runCommand,
  type CommandRunner,
  type DetectedDevice,
  type PlatformSelection,
} from "./devices";
import {
  dealRoundRobin,
  extractTests,
  findSpecFiles,
  grepForTokens,
  splitEvenly,
  userGrep,
} from "./testSplit";

/** Options for {@link createWdioConfig}. Every field is required: each app repo states its own. */
export type WdioConfigOptions = {
  /** Absolute path of the app repo's root; specs, tsconfig and `allure-results` resolve from here. */
  rootDir: string;
  /** Repo-relative spec glob, e.g. `apps/**\/test/specs/**\/*.spec.ts` (`**` and `*` only). */
  specs: string;
  /**
   * The test-ID token in each `it()` title, used to split one spec's tests across devices, e.g.
   * `/\[TC\d+\]/` for titles like "[TC001] Login works". The matched text is grepped literally.
   */
  testId: RegExp;
  /** The app's capabilities. `platformName` is set by the factory for local devices. */
  capabilities: {
    /** Capabilities for one connected (or env-named) Android device. */
    android: (device: DetectedDevice) => WebdriverIO.Capabilities;
    /** Capabilities for one connected (or env-named) iOS device. */
    ios: (device: DetectedDevice) => WebdriverIO.Capabilities;
    /** BrowserStack devices; each needs `platformName` and a non-empty `appium:app`. */
    cloud: WebdriverIO.Capabilities[];
  };
  /** Timeouts in ms: one mocha test, and WebdriverIO's `waitforTimeout`. */
  timeouts: { test: number; waitfor: number };
  /** Local Appium. */
  local: {
    /** Port the Appium service starts on. */
    appiumPort: number;
    /**
     * Before the run, stop a leftover Appium process holding `appiumPort` (macOS / Linux only;
     * only processes whose command line contains "appium" are stopped).
     */
    freeStaleAppiumPort: boolean;
  };
};

/** Where the factory reads its inputs; the defaults are the real process. Tests pass fakes. */
export type WdioRunContext = {
  env: NodeJS.ProcessEnv;
  argv: string[];
  run: CommandRunner;
  platform: NodeJS.Platform;
  /** Working directory a CLI `--spec` is resolved against (as WDIO does). */
  cwd: string;
};

/** One target of the run: its capabilities plus what the report shows for it. */
type Target = {
  capabilities: WebdriverIO.Capabilities;
  platform: Platform;
  label: { model: string; udid: string; version: string };
};

/** What the launcher decided, handed to every worker through {@link PLAN_ENV}. */
type RunPlan = {
  targets: Target[];
  /** Mocha grep per target index (`null` = no grep of its own). */
  grep: (string | null)[];
  specFiles: string[];
};

/** Env var through which the launcher hands its plan to the workers it starts. */
export const PLAN_ENV = "IGS_WDIO_RUN_PLAN";

const BROWSERSTACK = { hostname: "hub.browserstack.com", port: 443, path: "/wd/hub" } as const;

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

function requireOptions(options: WdioConfigOptions): void {
  const missing = [
    ["rootDir", options?.rootDir],
    ["specs", options?.specs],
    ["testId", options?.testId],
    ["capabilities.android", options?.capabilities?.android],
    ["capabilities.ios", options?.capabilities?.ios],
    ["capabilities.cloud", options?.capabilities?.cloud],
    ["timeouts.test", options?.timeouts?.test],
    ["timeouts.waitfor", options?.timeouts?.waitfor],
    ["local.appiumPort", options?.local?.appiumPort],
    ["local.freeStaleAppiumPort", options?.local?.freeStaleAppiumPort],
  ]
    .filter(([, value]) => value === undefined || value === null)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `createWdioConfig: ${missing.join(", ")} required (no defaults; each repo states its own)`,
    );
  }
  if (!path.isAbsolute(options.rootDir)) {
    throw new Error(`createWdioConfig: rootDir must be absolute (got "${options.rootDir}")`);
  }
}

/**
 * The spec files this run covers: TC_SPEC (relative to `rootDir`), else a CLI `--spec` file
 * (relative to the working directory, as WDIO resolves it), else the glob.
 */
function activeSpecFiles(options: WdioConfigOptions, ctx: WdioRunContext): string[] {
  if (ctx.env.TC_SPEC) return [path.resolve(options.rootDir, ctx.env.TC_SPEC)];
  const cli = cliValue(ctx.argv, "--spec");
  if (cli && !/[*?]/.test(cli)) {
    const file = path.resolve(ctx.cwd, cli);
    if (fs.existsSync(file)) return [file];
  }
  return findSpecFiles(options.rootDir, options.specs);
}

function localTargets(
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

function cloudTargets(options: WdioConfigOptions, selection: PlatformSelection): Target[] {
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
function plan(input: PlanInput): RunPlan {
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

/** Allure "Environment" entries: the execution mode, platform and every target. */
function allureEnvironment(cloud: boolean, selection: PlatformSelection, targets: Target[]) {
  return {
    Execution: cloud ? "BrowserStack" : "Local Appium",
    Platform: selection,
    ...Object.fromEntries(
      targets.map((t, i) => [
        `Device_${i + 1}`,
        `${t.label.model}  |  UDID: ${t.label.udid}  |  ${t.label.version}`,
      ]),
    ),
  };
}

/** Stop a leftover Appium process on `port` (macOS / Linux); anything else on the port is left alone. */
function freeAppiumPort(port: number, ctx: WdioRunContext): void {
  if (ctx.platform === "win32") {
    // Expected on every Windows run, so debug level: a warning on each run was noise.
    log.debug(`freeStaleAppiumPort: not supported on Windows; port ${port} left as it is`);
    return;
  }
  let pids: string[] = [];
  try {
    pids = ctx
      // Only the process listening on the port, not clients connected to it (e.g. Appium Inspector).
      .run(`lsof -ti tcp:${port} -sTCP:LISTEN`)
      .split(/\s+/)
      .filter((pid) => /^\d+$/.test(pid));
  } catch {
    return; // nothing listening
  }
  for (const pid of pids) {
    try {
      const commandLine = ctx.run(`ps -p ${pid} -o args=`);
      if (!/appium/i.test(commandLine)) {
        log.warn(`Port ${port} is held by PID ${pid}, which is not Appium; not stopping it`);
        continue;
      }
      ctx.run(`kill -9 ${pid}`);
      log.info(`Stopped a leftover Appium process (PID ${pid}) on port ${port}`);
    } catch {
      /* already gone */
    }
  }
}

/** The launcher's plan, or the one it handed down when this is a worker. */
function resolvePlan(options: WdioConfigOptions, ctx: WdioRunContext, cloud: boolean) {
  const inWorker = Boolean(ctx.env.WDIO_WORKER_ID);
  const handed = ctx.env[PLAN_ENV];
  if (inWorker && handed) {
    return {
      selection: (ctx.env.PLATFORM ?? "android") as PlatformSelection,
      runPlan: JSON.parse(handed) as RunPlan,
    };
  }
  const selection: PlatformSelection = cloud
    ? ((): PlatformSelection => {
        const forced = ctx.env.PLATFORM;
        if (!forced) return "both";
        if (forced === "android" || forced === "ios" || forced === "both") return forced;
        throw new Error(`PLATFORM must be android, ios or both (got "${forced}")`);
      })()
    : resolvePlatform(ctx.run, ctx.env);
  const targets = cloud ? cloudTargets(options, selection) : localTargets(options, selection, ctx);
  const runPlan = plan({
    targets,
    specFiles: activeSpecFiles(options, ctx),
    parallel: ctx.env.PARALLEL === "true",
    cloud,
    testId: options.testId,
    filter: userFilter(ctx),
    cliGrep: cliValue(ctx.argv, "--mochaOpts.grep") !== undefined,
  });
  // Workers inherit the launcher's env: they reuse this plan instead of detecting again.
  ctx.env.PLATFORM = selection;
  ctx.env[PLAN_ENV] = JSON.stringify(runPlan);
  return { selection, runPlan };
}

/**
 * TC_GREP as a mocha grep. A CLI `--mochaOpts.grep` is not read here: WDIO applies it over the
 * config as typed (no bracket escaping), in the launcher and in every worker.
 */
function userFilter(ctx: WdioRunContext): string | undefined {
  return ctx.env.TC_GREP ? userGrep(ctx.env.TC_GREP) : undefined;
}

/**
 * Build the repo's WebdriverIO config. Call it from `config/wdio.conf.ts` after loading `.env`:
 *
 *   export const config = createWdioConfig({ rootDir, specs, testId, capabilities, timeouts, local });
 *
 * To add hooks of your own, wrap the returned ones (call the shared hook first).
 */
export function createWdioConfig(
  options: WdioConfigOptions,
  context: Partial<WdioRunContext> = {},
): WebdriverIO.Config {
  requireOptions(options);
  const ctx: WdioRunContext = {
    env: context.env ?? process.env,
    argv: context.argv ?? process.argv,
    run: context.run ?? runCommand,
    platform: context.platform ?? process.platform,
    cwd: context.cwd ?? process.cwd(),
  };
  // Unset or blank (`EXECUTION_ENV=` copied from .env.example) is a local run, as before the factory.
  const mode = ctx.env.EXECUTION_ENV?.trim() || "local";
  if (mode !== "local" && mode !== "cloud") {
    throw new Error(`EXECUTION_ENV must be local or cloud (got "${mode}")`);
  }
  const cloud = mode === "cloud";
  if (cloud && (!ctx.env.BROWSERSTACK_USERNAME || !ctx.env.BROWSERSTACK_ACCESS_KEY)) {
    throw new Error(
      "EXECUTION_ENV=cloud needs BROWSERSTACK_USERNAME and BROWSERSTACK_ACCESS_KEY (set them in .env)",
    );
  }

  const { selection, runPlan } = resolvePlan(options, ctx, cloud);
  const parallel = ctx.env.PARALLEL === "true";
  const capabilities = runPlan.targets.map((t) => t.capabilities);
  const workerIndex = ctx.env.WDIO_WORKER_ID
    ? Number.parseInt(ctx.env.WDIO_WORKER_ID.split("-")[0], 10)
    : -1;
  const workerGrep = workerIndex >= 0 ? (runPlan.grep[workerIndex] ?? undefined) : undefined;
  const grep = workerGrep ?? userFilter(ctx);
  const allureResults = path.join(options.rootDir, "allure-results");
  const capture = createConsoleCapture();
  let current: Target | undefined;

  if (workerIndex < 0) {
    log.info(
      `${cloud ? "BrowserStack" : "Local Appium"} | PLATFORM=${selection} | PARALLEL=${parallel} | targets: ${capabilities.length} | specs: ${runPlan.specFiles.length}`,
    );
    runPlan.targets.forEach((t, i) => {
      const files = (t.capabilities as { "wdio:specs"?: string[] })["wdio:specs"];
      const work = runPlan.grep[i]
        ? `tests ${runPlan.grep[i]}`
        : files
          ? `specs ${files.map((s) => path.basename(s)).join(", ")}`
          : "everything";
      log.info(
        `  [${i + 1}] ${t.label.model} (${t.platform}) ${t.label.udid} ${t.label.version} → ${work}`,
      );
    });
  }

  const services = [
    cloud
      ? ["browserstack", { browserstackLocal: false }]
      : ["appium", { args: { port: options.local.appiumPort }, command: "appium" }],
    [SoftAssertionService, {}],
  ] as WebdriverIO.Config["services"];

  return {
    runner: "local",
    tsConfigPath: path.join(options.rootDir, "tsconfig.json"),
    hostname: cloud ? BROWSERSTACK.hostname : "localhost",
    port: cloud ? BROWSERSTACK.port : options.local.appiumPort,
    path: cloud ? BROWSERSTACK.path : "/",
    protocol: cloud ? "https" : "http",
    ...(cloud ? { user: ctx.env.BROWSERSTACK_USERNAME, key: ctx.env.BROWSERSTACK_ACCESS_KEY } : {}),
    specs: runPlan.specFiles,
    exclude: [],
    maxInstances: parallel ? Math.max(1, capabilities.length) : 1,
    capabilities,
    logLevel: "warn",
    bail: 0,
    waitforTimeout: options.timeouts.waitfor,
    connectionRetryTimeout: 120000,
    connectionRetryCount: 3,
    services,
    framework: "mocha",
    reporters: [
      "spec",
      [
        "allure",
        {
          outputDir: allureResults,
          // WebdriverIO's own command steps attach each request body: a typed password would be
          // in the report (elementSendKeys) whatever UICommands masks. UICommands' steps name
          // every action, so the command steps add nothing the report needs.
          disableWebdriverStepsReporting: true,
          reportedEnvironmentVars: allureEnvironment(cloud, selection, runPlan.targets),
        },
      ],
      ...(ctx.env.ZEPHYR_ENABLED === "true" ? [[ZephyrReporter, {}]] : []),
    ] as WebdriverIO.Config["reporters"],
    mochaOpts: {
      ui: "bdd",
      timeout: options.timeouts.test,
      ...(grep ? { grep } : {}),
    },
    onPrepare() {
      if (fs.existsSync(allureResults)) {
        fs.rmSync(allureResults, { recursive: true, force: true });
        log.info("Cleaned allure-results for a fresh run");
      }
      if (!cloud && options.local.freeStaleAppiumPort)
        freeAppiumPort(options.local.appiumPort, ctx);
    },
    before() {
      capture.start();
      current = runPlan.targets[workerIndex >= 0 ? workerIndex : 0];
      if (current) {
        log.info(
          `[Session start] worker ${ctx.env.WDIO_WORKER_ID ?? "-"} | ${current.label.model} | ${current.label.udid} | ${current.label.version}`,
        );
      }
    },
    async beforeTest() {
      capture.mark();
      if (!current) return;
      allureReporter.addLabel("device", current.label.model);
      allureReporter.addLabel("udid", current.label.udid);
      allureReporter.addLabel("os_version", current.label.version);
      allureReporter.addArgument("Device", current.label.model);
      allureReporter.addArgument("UDID", current.label.udid);
      allureReporter.addArgument("OS Version", current.label.version);
    },
    async afterTest(test, _context, result) {
      const lines = capture.sinceMark();
      if (lines.length > 0) {
        allureReporter.addAttachment("Console Log", lines.join("\n"), "text/plain");
      }
      if (result.error) await attachBrowserScreenshot(test.title, true);
    },
  } as WebdriverIO.Config;
}

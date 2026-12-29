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
import { configureWaitTimeouts, type WaitTier } from "@igs/mobile-core/timeouts";
import allureReporter from "@wdio/allure-reporter";

import type { Platform } from "../platform";
import { registerWdioLogContext, setWdioLogTest } from "../logContext";
import { attachBrowserScreenshot } from "../screenshots";
import { RetrySafeSoftAssertionService } from "../softAssertions";
import { ZephyrReporter } from "../zephyrReporter";
import { createConsoleCapture } from "./consoleCapture";
import {
  resolvePlatform,
  runCommand,
  type CommandRunner,
  type DetectedDevice,
  type PlatformSelection,
} from "./devices";
import { userGrep } from "./testSplit";

import { activeSpecFiles, cliValue, cloudTargets, localTargets, plan } from "./runPlan";

// Split for size (AR165-029): which devices run which specs and tests is in runPlan.ts.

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
  /**
   * Named wait limits (`@igs/mobile-core/timeouts`) in ms, e.g. `{ long: 45000 }` for a slower
   * device. Tiers not given keep their default (short 5 s, standard 10 s, extended 15 s, slow 20 s,
   * long 30 s). Applied in every worker, since each one loads the config. A timeout passed to a call
   * still wins. Unset = the defaults, as before. Since 0.15.0.
   */
  waitTimeouts?: Partial<Record<WaitTier, number>>;
  /**
   * How many more times a failed test runs (mocha `retries`): 0 to 3. Each attempt runs the
   * `beforeEach` hooks again, not `before`. A test that passes on a retry is reported apart, as
   * flaky (`igs-analyze-run`), never as a plain pass; Zephyr gets one execution with the last
   * attempt's result. A spec that must not repeat (e.g. one that counts towards an account
   * lockout) sets `this.retries(0)` in its `describe`. Unset = 0, no retries, as before. Since 0.16.0.
   */
  retries?: number;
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
export type Target = {
  capabilities: WebdriverIO.Capabilities;
  platform: Platform;
  label: { model: string; udid: string; version: string };
};

/** What the launcher decided, handed to every worker through {@link PLAN_ENV}. */
export type RunPlan = {
  targets: Target[];
  /** Mocha grep per target index (`null` = no grep of its own). */
  grep: (string | null)[];
  specFiles: string[];
};

/** Env var through which the launcher hands its plan to the workers it starts. */
export const PLAN_ENV = "IGS_WDIO_RUN_PLAN";

const BROWSERSTACK = { hostname: "hub.browserstack.com", port: 443, path: "/wd/hub" } as const;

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
  let pids: string[];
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
  // Every worker loads this config, so the tiers are set in each one (a bad value fails here).
  configureWaitTimeouts(options.waitTimeouts);
  const retries = options.retries ?? 0;
  if (!Number.isInteger(retries) || retries < 0 || retries > 3) {
    throw new Error(
      `createWdioConfig: retries must be a whole number from 0 to 3 (got ${retries})`,
    );
  }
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
    [RetrySafeSoftAssertionService, {}],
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
      ...(retries > 0 ? { retries } : {}),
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
      // Log lines carry this worker and the running test's ID (CW-013).
      registerWdioLogContext({ testId: options.testId, workerId: ctx.env.WDIO_WORKER_ID });
      current = runPlan.targets[workerIndex >= 0 ? workerIndex : 0];
      if (current) {
        log.info(
          `[Session start] worker ${ctx.env.WDIO_WORKER_ID ?? "-"} | ${current.label.model} | ${current.label.udid} | ${current.label.version}`,
        );
      }
    },
    async beforeTest(test) {
      capture.mark();
      setWdioLogTest(test.title);
      if (!current) return;
      allureReporter.addLabel("device", current.label.model);
      allureReporter.addLabel("udid", current.label.udid);
      allureReporter.addLabel("os_version", current.label.version);
      allureReporter.addArgument("Device", current.label.model);
      allureReporter.addArgument("UDID", current.label.udid);
      allureReporter.addArgument("OS Version", current.label.version);
    },
    async afterTest(test, _context, result) {
      setWdioLogTest(undefined);
      const lines = capture.sinceMark();
      if (lines.length > 0) {
        allureReporter.addAttachment("Console Log", lines.join("\n"), "text/plain");
      }
      if (result.error) await attachBrowserScreenshot(test.title, true);
    },
  } as WebdriverIO.Config;
}

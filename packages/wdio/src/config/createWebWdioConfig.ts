/**
 * WebdriverIO config factory for web app repos: a web app in a local desktop browser (Chrome,
 * Edge or Firefox), no Appium. The mobile factory's reporting is kept as it is — Allure with the
 * environment, per-test console logs, a failure screenshot, the Zephyr reporter and soft
 * assertions — so a web run's report reads like a mobile one. Everything app-specific (base URL,
 * spec glob, test-ID format, timeouts, window size) is a required option; the repo keeps its own
 * `wdio.conf.ts`.
 *
 * WebdriverIO 9 finds an installed browser, or downloads one, and starts the matching driver
 * itself: no driver service to configure.
 *
 * Run switches (env vars): BROWSER (chrome | edge | firefox, or a comma list such as
 * `chrome,firefox` to run every spec in each; default chrome), HEADLESS (true | false; default
 * true when CI is set, else false), WORKERS (spec files run at once per browser; default 1),
 * TC_SPEC (one spec file), TC_GREP (test filter), ZEPHYR_ENABLED (true). CLI `--spec <file>` and
 * `--mochaOpts.grep` work too. EXECUTION_ENV=cloud is not supported for web yet (it throws).
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { log } from "@igs/mobile-core/log";
import allureReporter from "@wdio/allure-reporter";
import { browser } from "@wdio/globals";
import { SoftAssertionService } from "expect-webdriverio";

import { attachBrowserScreenshot } from "../screenshots";
import { ZephyrReporter } from "../zephyrReporter";

import { createConsoleCapture } from "./consoleCapture";
import { type WdioRunContext } from "./createWdioConfig";
import { cliValue } from "./runPlan";
import { findSpecFiles, userGrep } from "./testSplit";

/** The desktop browsers a web run can use. */
export type WebBrowserName = "chrome" | "edge" | "firefox";

/** Options for {@link createWebWdioConfig}. Every field without `?` is required. */
export type WebWdioConfigOptions = {
  /** Absolute path of the repo's root; specs, tsconfig and `allure-results` resolve from here. */
  rootDir: string;
  /** Repo-relative spec glob, e.g. `apps/**\/test/specs/**\/*.spec.ts` (`**` and `*` only). */
  specs: string;
  /**
   * The web app's base URL (usually read from the env catalog or `.env`): `genericOpenUrl("/x")`
   * opens `<baseUrl>/x`. Must be an absolute http(s) URL.
   */
  baseUrl: string;
  /** Timeouts in ms: one mocha test, WebdriverIO's `waitforTimeout`, and a page load. */
  timeouts: { test: number; waitfor: number; pageLoad: number };
  /** The browser window size; the same in headed and headless runs, so layouts match. */
  window: { width: number; height: number };
  /** Extra capabilities per browser, merged over the factory's (a download folder, a proxy…). */
  capabilities?: Partial<Record<WebBrowserName, WebdriverIO.Capabilities>>;
};

const BROWSER_NAMES: Record<WebBrowserName, string> = {
  chrome: "chrome",
  edge: "MicrosoftEdge",
  firefox: "firefox",
};

function requireOptions(options: WebWdioConfigOptions): void {
  const missing = [
    ["rootDir", options?.rootDir],
    ["specs", options?.specs],
    ["baseUrl", options?.baseUrl],
    ["timeouts.test", options?.timeouts?.test],
    ["timeouts.waitfor", options?.timeouts?.waitfor],
    ["timeouts.pageLoad", options?.timeouts?.pageLoad],
    ["window.width", options?.window?.width],
    ["window.height", options?.window?.height],
  ]
    .filter(([, value]) => value === undefined || value === null || value === "")
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `createWebWdioConfig: ${missing.join(", ")} required (no defaults; each repo states its own)`,
    );
  }
  if (!path.isAbsolute(options.rootDir)) {
    throw new Error(`createWebWdioConfig: rootDir must be absolute (got "${options.rootDir}")`);
  }
  if (!/^https?:\/\/[^/\s]+/.test(options.baseUrl)) {
    throw new Error(
      `createWebWdioConfig: baseUrl must be an absolute http(s) URL (got "${options.baseUrl}")`,
    );
  }
}

/** BROWSER as a list of browsers; throws on a name the factory doesn't know. */
export function parseBrowsers(value: string | undefined): WebBrowserName[] {
  const names = (value?.trim() || "chrome")
    .split(",")
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  const unknown = names.filter((n) => !(n in BROWSER_NAMES));
  if (unknown.length > 0) {
    throw new Error(`BROWSER must be chrome, edge or firefox (got "${unknown.join(", ")}")`);
  }
  return [...new Set(names)] as WebBrowserName[];
}

/** HEADLESS as a boolean: `true` / `false`, else headless only when CI is set. */
export function parseHeadless(env: NodeJS.ProcessEnv): boolean {
  const v = env.HEADLESS?.trim().toLowerCase();
  if (v === "true") return true;
  if (v === "false") return false;
  if (v) throw new Error(`HEADLESS must be true or false (got "${env.HEADLESS}")`);
  return Boolean(env.CI);
}

/** WORKERS as a positive integer (default 1). */
function parseWorkers(env: NodeJS.ProcessEnv): number {
  const raw = env.WORKERS?.trim();
  if (!raw) return 1;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1)
    throw new Error(`WORKERS must be a whole number ≥ 1 (got "${raw}")`);
  return n;
}

/** The capabilities for one browser: window size, headless flag, then the repo's own extras. */
export function browserCapabilities(
  name: WebBrowserName,
  headless: boolean,
  window: { width: number; height: number },
  extra: WebdriverIO.Capabilities = {},
): WebdriverIO.Capabilities {
  const size = `--window-size=${window.width},${window.height}`;
  const chromium = [...(headless ? ["--headless=new"] : []), size];
  const base: Record<string, unknown> = { browserName: BROWSER_NAMES[name] };
  if (name === "chrome") base["goog:chromeOptions"] = { args: chromium };
  if (name === "edge") base["ms:edgeOptions"] = { args: chromium };
  if (name === "firefox") {
    base["moz:firefoxOptions"] = {
      args: [
        ...(headless ? ["-headless"] : []),
        `-width=${window.width}`,
        `-height=${window.height}`,
      ],
    };
  }
  return { ...base, ...extra } as WebdriverIO.Capabilities;
}

/** The spec files this run covers: TC_SPEC, else a CLI `--spec` file, else the glob. */
function activeSpecFiles(options: WebWdioConfigOptions, ctx: WdioRunContext): string[] {
  if (ctx.env.TC_SPEC) return [path.resolve(options.rootDir, ctx.env.TC_SPEC)];
  const cli = cliValue(ctx.argv, "--spec");
  if (cli && !/[*?]/.test(cli)) {
    const file = path.resolve(ctx.cwd, cli);
    if (fs.existsSync(file)) return [file];
  }
  return findSpecFiles(options.rootDir, options.specs);
}

/**
 * Build a web repo's WebdriverIO config. Call it from `config/wdio.conf.ts` after loading `.env`:
 *
 *   export const config = createWebWdioConfig({ rootDir, specs, baseUrl, timeouts, window });
 *
 * To add hooks of your own, wrap the returned ones (call the shared hook first).
 */
export function createWebWdioConfig(
  options: WebWdioConfigOptions,
  context: Partial<WdioRunContext> = {},
): WebdriverIO.Config {
  requireOptions(options);
  const ctx = {
    env: context.env ?? process.env,
    argv: context.argv ?? process.argv,
    cwd: context.cwd ?? process.cwd(),
  };
  const mode = ctx.env.EXECUTION_ENV?.trim() || "local";
  if (mode !== "local") {
    throw new Error(
      `createWebWdioConfig: EXECUTION_ENV=${mode} is not supported for web runs yet (local browsers only)`,
    );
  }
  const browsers = parseBrowsers(ctx.env.BROWSER);
  const headless = parseHeadless(ctx.env);
  const workers = parseWorkers(ctx.env);
  const specFiles = activeSpecFiles(options, ctx as WdioRunContext);
  const grep = ctx.env.TC_GREP ? userGrep(ctx.env.TC_GREP) : undefined;
  const allureResults = path.join(options.rootDir, "allure-results");
  const capture = createConsoleCapture();
  // The page-load limit is a W3C capability, so every session gets it — also one started by
  // `browser.reloadSession()` (a repo's resetBrowserState) — not a call made once per worker.
  const capabilities = browsers.map((name) => ({
    timeouts: { pageLoad: options.timeouts.pageLoad },
    ...browserCapabilities(name, headless, options.window, options.capabilities?.[name]),
    "wdio:maxInstances": workers,
  })) as WebdriverIO.Capabilities[];

  if (!ctx.env.WDIO_WORKER_ID) {
    log.info(
      `Local browser | BROWSER=${browsers.join(",")} | HEADLESS=${headless} | WORKERS=${workers} | specs: ${specFiles.length} | ${options.baseUrl}`,
    );
  }

  return {
    runner: "local",
    tsConfigPath: path.join(options.rootDir, "tsconfig.json"),
    specs: specFiles,
    exclude: [],
    maxInstances: workers * browsers.length,
    capabilities,
    logLevel: "warn",
    bail: 0,
    baseUrl: options.baseUrl,
    waitforTimeout: options.timeouts.waitfor,
    connectionRetryTimeout: 120000,
    connectionRetryCount: 3,
    services: [[SoftAssertionService, {}]] as WebdriverIO.Config["services"],
    framework: "mocha",
    reporters: [
      "spec",
      [
        "allure",
        {
          outputDir: allureResults,
          // As in the mobile factory: WebdriverIO's own command steps would attach typed values.
          disableWebdriverStepsReporting: true,
          reportedEnvironmentVars: {
            Execution: "Local browser",
            Browsers: browsers.join(", "),
            Headless: String(headless),
            "Base URL": options.baseUrl,
          },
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
    },
    async before() {
      capture.start();
      const caps = browser.capabilities as Record<string, unknown>;
      log.info(
        `[Session start] worker ${ctx.env.WDIO_WORKER_ID ?? "-"} | ${String(caps.browserName)} ${String(caps.browserVersion ?? "")}`,
      );
    },
    async beforeTest() {
      capture.mark();
      const caps = browser.capabilities as Record<string, unknown>;
      const name = String(caps.browserName ?? "browser");
      const version = String(caps.browserVersion ?? "");
      allureReporter.addLabel("browser", name);
      allureReporter.addLabel("browser_version", version);
      allureReporter.addArgument("Browser", `${name} ${version}`.trim());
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

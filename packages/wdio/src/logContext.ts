/**
 * Log line context for WebdriverIO runs (IGS review CW-013; the Playwright twin is web-common's
 * `@igs/web-playwright/logContext`): every `log.*` line written while a test runs carries
 * the worker and the test's ID, e.g. `[w1-0 TC007]`, so parallel devices' lines can be told apart
 * and traced to their test. `createWdioConfig` registers it in each worker (`before`) and keeps the
 * running test's title (`beforeTest` / `afterTest`); a repo with its own config can do the same.
 */
import { type LogContextProvider, setLogContextProvider } from "@igs/mobile-core/log";

// One WebdriverIO worker is one process running one test at a time, so a module variable holds
// the running test's title.
let runningTitle: string | undefined;

/**
 * Records the title of the test now running (`beforeTest`), or clears it (`afterTest`).
 * @param title - the `it()` title, or undefined when no test is running
 */
export function setWdioLogTest(title: string | undefined): void {
  runningTitle = title;
}

/**
 * The test's ID in its title: the text the app's `testId` pattern matches, without its square
 * brackets (`[TC007] Login works` with `/\[TC\d+\]/` → `TC007`), else the title's first 40
 * characters.
 * @param title - an `it()` title
 * @param testId - the app's test-ID pattern (`createWdioConfig`'s `testId` option)
 * @returns the test ID for a log line
 */
export function wdioTestIdOf(title: string, testId: RegExp): string {
  const once = new RegExp(testId.source, testId.flags.replace("g", ""));
  const match = once.exec(title)?.[0];
  return match ? match.replace(/^\[|\]$/g, "") : title.slice(0, 40);
}

/**
 * A log context provider for a WebdriverIO worker: `w<worker id>` and the running test's ID, or
 * undefined when it has neither.
 * @param options - the app's test-ID pattern and this worker's `WDIO_WORKER_ID` (e.g. `1-0`)
 * @returns the provider to pass to `setLogContextProvider`
 */
export function wdioLogContext(options: { testId: RegExp; workerId?: string }): LogContextProvider {
  return () => {
    const parts = [
      options.workerId ? `w${options.workerId}` : undefined,
      runningTitle ? wdioTestIdOf(runningTitle, options.testId) : undefined,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(" ") : undefined;
  };
}

/**
 * Registers {@link wdioLogContext} with the logger for this worker.
 * @param options - the app's test-ID pattern and this worker's `WDIO_WORKER_ID`
 */
export function registerWdioLogContext(options: { testId: RegExp; workerId?: string }): void {
  setLogContextProvider(wdioLogContext(options));
}

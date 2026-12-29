/**
 * WDIO reporter that posts each test's result to Zephyr Scale as the run goes, through the
 * core `ZephyrHelper` (settings from the environment: `ZEPHYR_ENABLED`, `ZEPHYR_API_TOKEN`,
 * `ZEPHYR_PROJECT_KEY`, …).
 *
 * Per worker: the first test event starts the run cycle (or picks up `ZEPHYR_CYCLE_KEY`); a test
 * start adds its case as Not Executed → In Progress; pass / fail / skip posts the final status.
 * A retried test (mocha `retries`) keeps the one execution: a failed attempt posts nothing, the
 * next attempt's start adds no second one, and only the last attempt's result is posted.
 * WDIO calls reporter hooks without awaiting them, so every post goes into one queue, in event
 * order, and `isSynchronised` stays false until the queue is empty: WDIO then waits for the
 * last posts (up to its `reporterSyncTimeout`) before the worker exits.
 *
 * In an app repo, a one-line file gives WDIO the default export it loads by path:
 *   // reporters/zephyrReporter.ts
 *   export { ZephyrReporter as default } from "@igs/mobile-wdio";
 */
import { log } from "@igs/mobile-core/log";
import { ZephyrHelper } from "@igs/mobile-core/zephyr";
import WDIOReporter from "@wdio/reporter";
import type { TestStats } from "@wdio/reporter";

export type ZephyrReporterOptions = ConstructorParameters<typeof WDIOReporter>[0] & {
  /** A ready helper (tests); otherwise one is built from the environment. */
  helper?: ZephyrHelper;
};

const titleOf = (test: TestStats): string => test.fullTitle ?? test.title;

export class ZephyrReporter extends WDIOReporter {
  private readonly helper: ZephyrHelper;
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private cycleStarted = false;

  constructor(options: ZephyrReporterOptions = {}) {
    const { helper, ...reporterOptions } = options;
    super({ ...reporterOptions, stdout: true });
    this.helper = helper ?? new ZephyrHelper();
  }

  /** False while posts are still queued: WDIO waits for it before ending the worker. */
  get isSynchronised(): boolean {
    return this.pending === 0;
  }

  /** Run `work` after everything queued before it; an error is logged, never thrown. */
  private enqueue(work: () => Promise<void>): void {
    if (!this.helper.isEnabled()) return;
    this.pending++;
    this.queue = this.queue
      .then(async () => {
        if (!this.cycleStarted) {
          this.cycleStarted = true;
          await this.helper.createRunCycle();
        }
        await work();
      })
      .catch((err: unknown) => log.error(`Zephyr reporter: ${String(err)}`))
      .finally(() => {
        this.pending--;
      });
  }

  /** Tests started and not yet finished: a start for one of them is a retry's next attempt. */
  private readonly inProgress = new Set<string>();

  onTestStart(test: TestStats): void {
    const title = titleOf(test);
    if (this.inProgress.has(title)) return; // a retry: its execution is already In Progress
    this.inProgress.add(title);
    this.enqueue(() => this.helper.addAndMarkInProgress(title));
  }

  onTestPass(test: TestStats): void {
    this.inProgress.delete(titleOf(test));
    this.enqueue(() => this.helper.postResult(titleOf(test), "passed"));
  }

  onTestFail(test: TestStats): void {
    this.inProgress.delete(titleOf(test));
    const error = test.error?.message ?? test.errors?.[0]?.message ?? "";
    this.enqueue(() => this.helper.postResult(titleOf(test), "failed", error));
  }

  onTestSkip(test: TestStats): void {
    this.inProgress.delete(titleOf(test));
    this.enqueue(() => this.helper.postResult(titleOf(test), "skipped"));
  }
}

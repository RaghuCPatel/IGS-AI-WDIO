/**
 * Zephyr run reporting: one test cycle per run, and per test an execution that goes
 * Not Executed → In Progress → Pass / Fail. A test is matched to its Zephyr case by the id in
 * its title (`[T2113] [PROJ-12-TC04]: …`, `T2113: …` or `PROJ-T2113 …`; see `extractTCId`; a
 * title that starts with only a manual-case id sends nothing). Reporting never fails a test:
 * every API error is logged and swallowed.
 *
 * Settings (options first, then the environment; never log the token):
 *   ZEPHYR_ENABLED=true · ZEPHYR_API_TOKEN · ZEPHYR_PROJECT_KEY — required to report
 *   ZEPHYR_ACCOUNT_ID — executions are assigned to / executed by this Jira account
 *   ZEPHYR_CYCLE_NAME — cycle name prefix (default "Automation Run")
 *   ZEPHYR_CYCLE_KEY — report into this existing cycle instead of creating one (lets parallel
 *     workers, which each have their own helper, share one cycle)
 */
import { log } from "../log";
import { ZephyrClient } from "./client";

/** WDIO / Mocha test state → Zephyr execution status. */
const STATUS_MAP: Record<string, string> = {
  passed: "Pass",
  failed: "Fail",
  pending: "Not Executed",
  skipped: "Not Executed",
};

export type ZephyrHelperOptions = {
  enabled?: boolean;
  apiToken?: string;
  projectKey?: string;
  accountId?: string;
  cycleName?: string;
  cycleKey?: string;
  /** A ready client (tests); otherwise one is built from `apiToken` and `projectKey`. */
  client?: ZephyrClient;
};

export type TestResult = { title: string; status: string; error?: string };

export class ZephyrHelper {
  private enabled: boolean;
  private readonly client?: ZephyrClient;
  private readonly projectKey: string = "";
  private readonly accountId: string | null = null;
  private readonly cycleName: string = "Automation Run";
  /** The cycle results go into; set by `createRunCycle` (or `ZEPHYR_CYCLE_KEY`). */
  cycleKey: string | null = null;
  private readonly fixedCycleKey: string | null = null;
  private readonly execCache = new Map<string, number>(); // testCaseKey → executionId
  private readonly keyCache = new Map<string, string>(); // tcId → testCaseKey

  constructor(options: ZephyrHelperOptions = {}) {
    const env = process.env;
    this.enabled = options.enabled ?? (env.ZEPHYR_ENABLED ?? "false").toLowerCase() === "true";
    if (!this.enabled) {
      log.info("Zephyr reporting disabled (ZEPHYR_ENABLED is not true)");
      return;
    }

    const apiToken = options.apiToken ?? env.ZEPHYR_API_TOKEN;
    const projectKey = options.client?.projectKey ?? options.projectKey ?? env.ZEPHYR_PROJECT_KEY;
    if (!projectKey || (!options.client && !apiToken)) {
      log.warn("Zephyr: ZEPHYR_API_TOKEN / ZEPHYR_PROJECT_KEY missing — reporting disabled");
      this.enabled = false;
      return;
    }

    this.client = options.client ?? new ZephyrClient(apiToken!, projectKey);
    this.projectKey = projectKey;
    this.accountId = options.accountId ?? env.ZEPHYR_ACCOUNT_ID ?? null;
    this.cycleName = options.cycleName ?? env.ZEPHYR_CYCLE_NAME ?? this.cycleName;
    this.fixedCycleKey = options.cycleKey ?? env.ZEPHYR_CYCLE_KEY ?? null;
    log.info(
      `Zephyr reporting enabled | project ${projectKey} | assigned to ${this.accountId ?? "not set"}`,
    );
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * The test-case id in a test title (upper-cased), else null. A title that starts with brackets
   * is read only from them: `[T2113] [PROJ-12-TC04]: …` gives `T2113` (the kit's title once the
   * case has a Zephyr key), `[PROJ-12-TC04]: …` gives null — a case not yet in Zephyr sends no
   * result. Other titles: the first `T2113`, `PROJ-T2113` or `TC123`; the `TC` number of a
   * manual-case id (`PROJ-12-TC104`) is never taken for one.
   */
  extractTCId(testTitle: string): string | null {
    const first = /^\s*\[([^\]]*)\]/.exec(testTitle)?.[1]?.trim();
    if (first !== undefined) {
      if (/^(?:[A-Z][A-Z0-9]*-)?T\d+$/i.test(first)) return first.toUpperCase();
      if (/^[A-Z][A-Z0-9]*-\d+-TC\d+$/i.test(first)) return null;
    }
    const match = testTitle.match(/\b((?:[A-Z][A-Z0-9]*-)?T\d{3,}|(?<!\d-)TC\d{3,})\b/i);
    return match ? match[1].toUpperCase() : null;
  }

  /** The full key for an id: `T3763` → `<PROJECT>-T3763`; a key with a prefix as is; else null. */
  buildTestCaseKey(tcId: string): string | null {
    if (tcId.includes("-")) return tcId;
    if (/^T\d+$/i.test(tcId)) return `${this.projectKey}-${tcId.toUpperCase()}`;
    return null;
  }

  /** The Zephyr key for an id: built directly, or looked up (`TC…` ids) and cached. */
  async resolveTestCaseKey(tcId: string): Promise<string | null> {
    const cached = this.keyCache.get(tcId);
    if (cached) return cached;

    const directKey = this.buildTestCaseKey(tcId);
    if (directKey) {
      this.keyCache.set(tcId, directKey);
      return directKey;
    }

    try {
      const values = (await this.client!.searchTestCases(tcId)).values ?? [];
      if (!values.length) {
        log.warn(`Zephyr: no test case found for "${tcId}"`);
        return null;
      }
      const match = values.find((tc) => tc.name?.toUpperCase().includes(tcId)) ?? values[0];
      this.keyCache.set(tcId, match.key);
      return match.key;
    } catch (err) {
      log.error(`Zephyr: could not resolve the key for ${tcId}: ${(err as Error).message}`);
      return null;
    }
  }

  /** Start the run: use `ZEPHYR_CYCLE_KEY` if set, else create a cycle named `<cycleName> — <time>`. */
  async createRunCycle(): Promise<void> {
    if (!this.enabled) return;
    if (this.fixedCycleKey) {
      this.cycleKey = this.fixedCycleKey;
      log.info(`Zephyr: reporting into existing cycle ${this.cycleKey}`);
      return;
    }
    const timestamp = new Date().toISOString().replace("T", " ").slice(0, 16);
    const name = `${this.cycleName} — ${timestamp}`;
    try {
      const cycle = await this.client!.createTestCycle({
        name,
        description: `Auto-created by WDIO at ${timestamp}`,
      });
      this.cycleKey = cycle.key;
      log.info(`Zephyr: created cycle ${this.cycleKey} ("${name}")`);
    } catch (err) {
      log.error(`Zephyr: could not create the cycle: ${(err as Error).message}`);
    }
  }

  /** Add the test's case to the cycle as Not Executed, then move it to In Progress. */
  async addAndMarkInProgress(testTitle: string): Promise<void> {
    if (!this.enabled || !this.cycleKey) return;

    const tcId = this.extractTCId(testTitle);
    const testCaseKey = tcId ? await this.resolveTestCaseKey(tcId) : null;
    if (!testCaseKey) return;

    try {
      const exec = await this.client!.createTestExecution({
        cycleKey: this.cycleKey,
        testCaseKey,
        statusName: "Not Executed",
        comment: "Queued for automated run",
        accountId: this.accountId,
      });
      this.execCache.set(testCaseKey, exec.id);
      await this.client!.updateTestExecution({
        executionId: exec.id,
        statusName: "In Progress",
        comment: "Automated run started",
        accountId: this.accountId,
      });
      log.info(`Zephyr: ${testCaseKey} → In Progress (execution ${exec.id})`);
    } catch (err) {
      log.warn(
        `Zephyr: could not set up the execution for ${testCaseKey}: ${(err as Error).message}`,
      );
    }
  }

  /** Post the test's final status (updates its execution, or creates one if it has none). */
  async postResult(testTitle: string, wdioStatus: string, errorMsg = ""): Promise<void> {
    if (!this.enabled || !this.cycleKey) return;

    const tcId = this.extractTCId(testTitle);
    if (!tcId) {
      log.warn(`Zephyr: no test-case id in "${testTitle}"`);
      return;
    }
    const testCaseKey = await this.resolveTestCaseKey(tcId);
    if (!testCaseKey) return;

    const statusName = STATUS_MAP[wdioStatus] ?? "Not Executed";
    const comment =
      wdioStatus === "failed" && errorMsg
        ? `Automated run FAILED: ${errorMsg}`
        : `Automated run: ${wdioStatus}`;

    try {
      const executionId = this.execCache.get(testCaseKey);
      if (executionId !== undefined) {
        await this.client!.updateTestExecution({
          executionId,
          statusName,
          comment,
          accountId: this.accountId,
        });
      } else {
        const exec = await this.client!.createTestExecution({
          cycleKey: this.cycleKey,
          testCaseKey,
          statusName,
          comment,
          accountId: this.accountId,
        });
        this.execCache.set(testCaseKey, exec.id);
      }
      log.info(`Zephyr: ${testCaseKey} → ${statusName}`);
    } catch (err) {
      log.error(`Zephyr: could not post the result for ${testCaseKey}: ${(err as Error).message}`);
    }
  }

  /** Post several results, one after another. */
  async postBatchResults(results: TestResult[]): Promise<void> {
    if (!this.enabled) return;
    for (const r of results) await this.postResult(r.title, r.status, r.error ?? "");
  }
}

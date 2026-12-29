/**
 * Zephyr Scale Cloud REST API v2 client: run reporting (test cycles and executions) and the
 * test-case upsert `push-to-zephyr` uses (create or update a case, overwrite its steps, find or
 * create its folder). Runner-neutral: it runs inside a WDIO reporter or as a plain Node script.
 *
 * The API token only ever goes into the Authorization header — never into an error or a log.
 *
 * @module @igs/mobile-core/zephyr
 */

import {
  DEFAULT_RETRIES,
  DEFAULT_TIMEOUT_MS,
  boundedBody,
  isRetryable,
  retryDelayMs,
} from "./http";

/** The public Zephyr Scale Cloud API. */
export const ZEPHYR_BASE_URL = "https://api.zephyrscale.smartbear.com/v2";

/** The part of `fetch` the client uses, so tests (or a proxy-aware caller) can supply their own. */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  headers?: { get(name: string): string | null };
}>;

export type ZephyrClientOptions = {
  /** Default: `ZEPHYR_BASE_URL`. */
  baseUrl?: string;
  /** Default: the global `fetch`. */
  fetch?: FetchLike;
  /** Per-try timeout in ms. Default 30 000. */
  timeoutMs?: number;
  /** Tries after the first, for a failure that is safe to repeat. Default 2; 0 turns retries off. */
  retries?: number;
  /** The wait between tries (tests pass a fake). */
  sleep?: (ms: number) => Promise<void>;
};

/** One manual test step, as the artifact's detailed steps hold it. */
export type TestStep = { description: string; testData?: string; expectedResult?: string };

/**
 * Extra test-case fields passed to Zephyr as they are, e.g. `priorityName`, `statusName`,
 * `labels`, `customFields`. Discover valid custom-field options from existing cases first: an
 * invalid option fails the whole request with HTTP 400.
 */
export type TestCaseFields = Record<string, unknown>;

/** What `upsertTestCase` writes. */
export type UpsertTestCaseInput = {
  /** The case's key from the artifact. Present → update in place; absent → create. */
  zephyrKey?: string;
  name: string;
  /** HTML (Zephyr stores rich text as HTML). */
  objective?: string;
  /** HTML. */
  precondition?: string;
  /** Replaces all of the case's steps (OVERWRITE). Omit to leave the steps alone. */
  steps?: TestStep[];
  /** Test-case folder for a **new** case; found by exact name, created if missing. */
  folderName?: string;
  /**
   * The case's status by name, e.g. `Approved` or `Deprecated` (from the artifact's Status).
   * A create sends it as `statusName`; an update sets it by id (the v2 PUT ignores names).
   * A `Deprecated` case is never created: it is only ever an update of an existing key.
   */
  status?: string;
  /** The case's priority by name, e.g. `P1`. Sent like `status`. */
  priority?: string;
  /** Custom fields go in `fields.customFields`; an update merges them over the case's own. */
  fields?: TestCaseFields;
};

export type UpsertTestCaseResult = {
  key: string;
  /** True when this call created the case: write `key` back into the artifact. */
  created: boolean;
  /** Steps written (0 when `steps` was omitted). */
  steps: number;
};

/** A test case as GET /testcases/{key} returns it (only the fields the client reads are typed). */
export type ZephyrTestCase = {
  id: number;
  key: string;
  name: string;
  customFields?: Record<string, unknown>;
  [field: string]: unknown;
};

type Page<T> = { values?: T[]; isLast?: boolean };
type Folder = { id: number; name: string };

/** Drop `undefined` values so they never overwrite a field the caller didn't mean to change. */
const defined = (obj: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));

export class ZephyrClient {
  private readonly base: string;
  private readonly fetch: FetchLike;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Status / priority name → id, read once per client (an update sets both by id). */
  private readonly idMaps = new Map<"statuses" | "priorities", Promise<Map<string, number>>>();

  constructor(
    private readonly apiToken: string,
    readonly projectKey: string,
    options: ZephyrClientOptions = {},
  ) {
    this.base = options.baseUrl ?? ZEPHYR_BASE_URL;
    const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!fetchFn) throw new Error("ZephyrClient: no fetch available (Node 20+ or options.fetch)");
    this.fetch = fetchFn;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retries = options.retries ?? DEFAULT_RETRIES;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /**
   * One API call, with a timeout on every try and retries where a repeat is safe (./http). A
   * non-2xx answer throws `Zephyr API <METHOD> <path> → HTTP <status>: <body>`, the body cut to
   * 500 characters.
   */
  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const { res, text } = await this.send(method, path, body);
    if (!res.ok) {
      throw new Error(`Zephyr API ${method} ${path} → HTTP ${res.status}: ${boundedBody(text)}`);
    }
    if (!text) return {} as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as T;
    }
  }

  /** Sends one request, trying again where ./http allows it. */
  private async send(method: string, path: string, body: unknown) {
    for (let attempt = 0; ; attempt += 1) {
      const last = attempt >= this.retries;
      try {
        const res = await this.fetch(`${this.base}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          ...(body !== undefined && { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (last || res.ok || !isRetryable(method, res.status)) {
          return { res, text: await res.text() };
        }
        await this.sleep(retryDelayMs(attempt, res.headers?.get("retry-after")));
      } catch (error) {
        if (last || !isRetryable(method, undefined)) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`Zephyr API ${method} ${path} → no response: ${reason}`, {
            cause: error,
          });
        }
        await this.sleep(retryDelayMs(attempt));
      }
    }
  }

  /** Every item of a paged GET (`path` already has a query string). */
  private async listAll<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let startAt = 0; ;) {
      const page = await this.request<Page<T>>("GET", `${path}&maxResults=100&startAt=${startAt}`);
      const values = page.values ?? [];
      all.push(...values);
      if (page.isLast !== false || values.length === 0) return all;
      startAt += values.length;
    }
  }

  // ── Run reporting ───────────────────────────────────────────────────────────────────────────

  /** POST /testcycles → `{ id, key }`. */
  async createTestCycle({ name, description = "" }: { name: string; description?: string }) {
    const now = new Date().toISOString();
    return this.request<{ id: number; key: string }>("POST", "/testcycles", {
      projectKey: this.projectKey,
      name,
      description,
      plannedStartDate: now,
      plannedEndDate: now,
    });
  }

  /** POST /testexecutions → `{ id, self }`. */
  async createTestExecution({
    cycleKey,
    testCaseKey,
    statusName,
    comment = "",
    accountId = null,
  }: {
    cycleKey: string;
    testCaseKey: string;
    statusName: string;
    comment?: string;
    accountId?: string | null;
  }) {
    return this.request<{ id: number; self?: string }>("POST", "/testexecutions", {
      projectKey: this.projectKey,
      testCycleKey: cycleKey,
      testCaseKey,
      statusName,
      comment,
      executedById: accountId,
      assignedToId: accountId,
    });
  }

  /** PUT /testexecutions/{id}. */
  async updateTestExecution({
    executionId,
    statusName,
    comment = "",
    accountId = null,
  }: {
    executionId: number;
    statusName: string;
    comment?: string;
    accountId?: string | null;
  }) {
    return this.request<unknown>("PUT", `/testexecutions/${executionId}`, {
      statusName,
      comment,
      executedById: accountId,
      assignedToId: accountId,
    });
  }

  /** GET /testcases?text=… (first 10 matches) — read-only lookup of a case by its id or name. */
  async searchTestCases(query: string) {
    return this.request<Page<ZephyrTestCase>>(
      "GET",
      `/testcases?projectKey=${this.projectKey}&text=${encodeURIComponent(query)}&maxResults=10`,
    );
  }

  // ── Test-case upsert (push-to-zephyr) ───────────────────────────────────────────────────────

  /** GET /testcases/{key}. */
  async getTestCase(key: string): Promise<ZephyrTestCase> {
    return this.request<ZephyrTestCase>("GET", `/testcases/${encodeURIComponent(key)}`);
  }

  /** POST /testcases → `{ id, key }`. `fields` go in as they are (see `TestCaseFields`). */
  async createTestCase(
    testCase: {
      name: string;
      objective?: string;
      precondition?: string;
      folderId?: number;
    } & TestCaseFields,
  ) {
    return this.request<{ id: number; key: string }>("POST", "/testcases", {
      ...defined(testCase),
      projectKey: this.projectKey,
    });
  }

  /**
   * GET the case, apply `changes` on top, PUT it back: the PUT needs the case's nested fields
   * (project, status, priority, folder…), so they are kept as Zephyr returned them. Custom fields
   * are merged, not replaced. `undefined` changes are ignored.
   */
  async updateTestCase(key: string, changes: TestCaseFields): Promise<void> {
    const existing = await this.getTestCase(key);
    const { customFields, ...rest } = changes;
    const payload: Record<string, unknown> = { ...existing, ...defined(rest) };
    if (customFields !== undefined) {
      payload.customFields = { ...existing.customFields, ...(customFields as object) };
    }
    await this.request("PUT", `/testcases/${encodeURIComponent(key)}`, payload);
  }

  /** POST /testcases/{key}/teststeps in OVERWRITE mode: the case ends up with exactly `steps`. */
  async setTestSteps(key: string, steps: TestStep[]): Promise<void> {
    await this.request("POST", `/testcases/${encodeURIComponent(key)}/teststeps`, {
      mode: "OVERWRITE",
      items: steps.map((step) => ({
        inline: {
          description: step.description,
          testData: step.testData ?? "",
          expectedResult: step.expectedResult ?? "",
        },
      })),
    });
  }

  // ── Test-case read (import) ─────────────────────────────────────────────────────────────────

  /**
   * GET /testcases/{key}/teststeps (every page): the case's steps in order. An inline step comes
   * back as it is; a "call to test" step (it reuses another case's steps) comes back as
   * `{ description: "Call to test <KEY>" }`, so the reader can fetch that case too. Read-only.
   */
  async getTestSteps(key: string): Promise<TestStep[]> {
    type Item = {
      inline?: {
        description?: string | null;
        testData?: string | null;
        expectedResult?: string | null;
      };
      testCase?: { testCaseKey?: string; self?: string };
    };
    const items = await this.listAll<Item>(`/testcases/${encodeURIComponent(key)}/teststeps?`);
    return items.map((item) =>
      item.inline
        ? {
            description: item.inline.description ?? "",
            testData: item.inline.testData ?? "",
            expectedResult: item.inline.expectedResult ?? "",
          }
        : { description: `Call to test ${item.testCase?.testCaseKey ?? "(unknown)"}` },
    );
  }

  /**
   * Every test case in the test-case folder named exactly `name` (first match; not its
   * sub-folders). Read-only: unlike `ensureFolder`, a missing folder throws, listing nothing is
   * created.
   */
  async listTestCasesInFolder(name: string): Promise<ZephyrTestCase[]> {
    const folders = await this.listAll<Folder>(
      `/folders?projectKey=${this.projectKey}&folderType=TEST_CASE`,
    );
    const folder = folders.find((f) => f.name === name);
    if (!folder) throw new Error(`Zephyr: no test-case folder "${name}" in ${this.projectKey}`);
    return this.listAll<ZephyrTestCase>(
      `/testcases?projectKey=${this.projectKey}&folderId=${folder.id}`,
    );
  }

  /**
   * The id of a test-case status or a priority, by its exact name in this project. An unknown
   * name throws (listing the names that exist) before anything is written.
   */
  async idOf(kind: "statuses" | "priorities", name: string): Promise<number> {
    const map = await this.idMap(kind);
    const id = map.get(name);
    if (id === undefined) {
      const known = [...map.keys()].join(", ");
      throw new Error(`Zephyr: no ${kind} "${name}" in ${this.projectKey} (has: ${known})`);
    }
    return id;
  }

  /** Name → id of the project's statuses or priorities, read once per client. */
  private idMap(kind: "statuses" | "priorities"): Promise<Map<string, number>> {
    let map = this.idMaps.get(kind);
    if (!map) {
      const query = kind === "statuses" ? "&statusType=TEST_CASE" : "";
      map = this.listAll<{ id: number; name: string }>(
        `/${kind}?projectKey=${this.projectKey}${query}`,
      ).then((values) => new Map(values.map((v) => [v.name, v.id])));
      this.idMaps.set(kind, map);
      map.catch(() => this.idMaps.delete(kind));
    }
    return map;
  }

  /**
   * The name of a test-case status, priority or folder by its id (GET /testcases returns only
   * `{ id }` for these). `undefined` when the project has no such id. Read-only; statuses and
   * priorities share `idOf`'s cache.
   */
  async nameOf(
    kind: "statuses" | "priorities" | "folders",
    id: number,
  ): Promise<string | undefined> {
    if (kind === "folders") {
      const folders = await this.listAll<Folder>(
        `/folders?projectKey=${this.projectKey}&folderType=TEST_CASE`,
      );
      return folders.find((f) => f.id === id)?.name;
    }
    return [...(await this.idMap(kind))].find(([, v]) => v === id)?.[0];
  }

  /**
   * The custom fields of `names` that this project's test cases do not have, read from one
   * existing case (Zephyr returns every field of the project on a case, empty ones as null).
   * `push-to-zephyr` checks its field map with this before a push and stops when any is missing.
   * Throws when the project has no case to read.
   */
  async missingCustomFields(names: string[]): Promise<string[]> {
    const page = await this.request<Page<ZephyrTestCase>>(
      "GET",
      `/testcases?projectKey=${this.projectKey}&maxResults=1`,
    );
    const sample = page.values?.[0];
    if (!sample) {
      throw new Error(`Zephyr: ${this.projectKey} has no test case to read its custom fields from`);
    }
    const have = new Set(Object.keys(sample.customFields ?? {}));
    return names.filter((name) => !have.has(name));
  }

  /** The id of the test-case folder named exactly `name` (first match), created if missing. */
  async ensureFolder(name: string): Promise<number> {
    const folders = await this.listAll<Folder>(
      `/folders?projectKey=${this.projectKey}&folderType=TEST_CASE`,
    );
    const existing = folders.find((folder) => folder.name === name);
    if (existing) return existing.id;
    const created = await this.request<Folder>("POST", "/folders", {
      projectKey: this.projectKey,
      name,
      folderType: "TEST_CASE",
    });
    return created.id;
  }

  /**
   * Create or update one test case from its artifact (push-to-zephyr §3):
   * - no `zephyrKey` → create it (in `folderName`, if given), then write its steps;
   * - `zephyrKey` → update it in place (it stays in its folder), then overwrite its steps.
   * Re-running is idempotent once the created key is written back into the artifact.
   */
  async upsertTestCase(input: UpsertTestCaseInput): Promise<UpsertTestCaseResult> {
    const { zephyrKey, name, objective, precondition, steps, folderName, fields = {} } = input;
    const { status, priority } = input;
    let key: string;
    if (zephyrKey) {
      const byId = {
        status: status === undefined ? undefined : { id: await this.idOf("statuses", status) },
        priority:
          priority === undefined ? undefined : { id: await this.idOf("priorities", priority) },
      };
      await this.updateTestCase(zephyrKey, { ...fields, ...byId, name, objective, precondition });
      key = zephyrKey;
    } else {
      if (status === "Deprecated") {
        throw new Error(
          `Zephyr: "${name}" is Deprecated and has no key — a deprecated case is only ever an update`,
        );
      }
      const folderId = folderName ? await this.ensureFolder(folderName) : undefined;
      ({ key } = await this.createTestCase({
        ...fields,
        ...(status !== undefined && { statusName: status }),
        ...(priority !== undefined && { priorityName: priority }),
        name,
        objective,
        precondition,
        folderId,
      }));
    }
    if (steps) await this.setTestSteps(key, steps);
    return { key, created: !zephyrKey, steps: steps?.length ?? 0 };
  }
}

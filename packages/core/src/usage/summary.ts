/**
 * Usage aggregation — layer 2 of the usage tracker.
 *
 * Reads the whole JSON Lines log fresh on every call (no cache, no incremental state: these logs
 * are small and simplicity wins), skips lines that don't parse, and folds every record into
 * running totals plus four breakdowns (by operation, by model, by phase, by run) with one
 * accumulator, a list of runs (one row per `run_id`, most recent first), and a list of work items
 * (one row per story, or per branch that isn't a story's). Optional filters keep only one story's
 * branches, one exact branch and/or a date range.
 *
 * @module @igs/mobile-core/usage
 */
import fs from "node:fs";

import { defaultUsageLogFile, type UsageRecord } from "./record";

/** Counters for a set of calls. The totals and every breakdown entry share this shape. */
export interface UsageStats {
  /** Records in the log. An imported record sums many requests (see `requests`). */
  calls: number;
  /**
   * Metered requests behind the records: a record's `sources` count when it has them (one per
   * imported model request), else 1.
   */
  requests: number;
  input_units: number;
  output_units: number;
  /** Units read from a prompt cache. */
  cache_read_units: number;
  /** Units written to a short-lived prompt cache. */
  cache_write_units: number;
  /** Units written to a longer-lived prompt cache. */
  cache_write_long_units: number;
  /** Sum of the known costs only — calls with `cost: null` are excluded and counted below. */
  cost: number;
  /** Calls whose cost is unknown (model missing from the rate table). */
  unknown_cost_calls: number;
  cache_hits: number;
  /** `cache_hits / calls` (0 when there are no calls). */
  cache_hit_rate: number;
  /** Calls that recorded an error. */
  errors: number;
}

/** A breakdown: stats keyed by one dimension's value. */
export type UsageBreakdown = Record<string, UsageStats>;

/** One run (all records sharing a `run_id`), as listed in {@link UsageSummary.runs}. */
export interface UsageRun {
  run_id: string;
  /** The operations recorded under this run (for an imported session: the skill). */
  operations: string[];
  models: string[];
  /** The branches its records carry (usually one). */
  branches: string[];
  /** The people its records name (usually one); records without one add nothing. */
  users: string[];
  /** Earliest and latest record time. */
  first_ts: string;
  last_ts: string;
  /** When its first request was made: the earliest record time minus that record's duration. */
  started_at: string;
  /** Working time: the records' `active_ms`, or `duration_ms` for a record without it. */
  active_ms: number;
  /** Imported records without `active_ms` (from before it existed): timed by their whole span. */
  span_only_records: number;
  stats: UsageStats;
}

/**
 * One piece of work, as listed in {@link UsageSummary.work}: a story (every story branch of it —
 * `story/<KEY>…` or `<prefix>/<KEY>…`, see {@link storyKeyOf}), another branch, or the records
 * with no branch at all.
 */
export interface UsageWork {
  /** The story key, the branch name, or {@link NO_BRANCH}. */
  key: string;
  kind: "story" | "branch" | "none";
  branches: string[];
  users: string[];
  /** The operations recorded (for imported sessions: the skills, and "(no skill)"). */
  operations: string[];
  /** Distinct runs (one skill in one session). */
  runs: number;
  started_at: string;
  last_ts: string;
  /**
   * Working time, summed over its records. Two sessions open at the same time both count, so this
   * is session time added up, not wall-clock time.
   */
  active_ms: number;
  /** Imported records without `active_ms`: their time is their whole span, idle time included. */
  span_only_records: number;
  stats: UsageStats;
}

/** What `GET /usage/summary` returns. */
export interface UsageSummary {
  log_file: string;
  generated_at: string;
  totals: UsageStats;
  by_operation: UsageBreakdown;
  by_model: UsageBreakdown;
  by_phase: UsageBreakdown;
  /** Keyed by `run_id`; records without one go under {@link NO_RUN}. */
  by_run: UsageBreakdown;
  /** Keyed by `user`; records without one go under {@link NO_USER}. */
  by_user: UsageBreakdown;
  /** Records with a `run_id`, one row per run, most recent first (at most `runs_limit`). */
  runs: UsageRun[];
  /** One row per story / branch / no branch, most recent activity first. */
  work: UsageWork[];
  /** How many runs matched, including any left out of `runs` by the limit. */
  runs_total: number;
  /** Non-empty lines that were not a usage record (corrupt or foreign) and were skipped. */
  skipped_lines: number;
  /** The last `limit` records, most recent first. */
  recent: UsageRecord[];
  /** The `branch` filter applied (a `story` filter is turned into one), when one was given. */
  branch_pattern?: string;
  /** The story key, when the filter was given as a story. */
  story?: string;
  /** The exact branch, when the filter was given as one. */
  branch_name?: string;
  /** The date filters applied, when given. */
  since?: string;
  until?: string;
}

/** Key used in `by_phase` for records without a phase. */
export const NO_PHASE = "(none)";

/** Key used in `by_run` for records without a run id. */
export const NO_RUN = "(none)";

/** Key used in `by_user` for records that name no user (e.g. imported before users were recorded). */
export const NO_USER = "(unknown)";

/** Key of the work item for records without a branch. */
export const NO_BRANCH = "(no branch)";

/**
 * The story key a branch belongs to, or null for any other branch:
 *
 * - `story/PROJ-12` or `story/PROJ-12-<slug>` → `PROJ-12`. Under `story/` the key is a Jira key as
 *   written (letters, digits and `_`, a hyphen, a number); case is kept as is.
 * - `<prefix>/PROJ-12` or `<prefix>/PROJ-12-<slug>` for any one-segment prefix (e.g.
 *   `myapp/PROJ-607-automation` → `PROJ-607`, since core 0.13.0). Under another prefix the key
 *   must be upper-case (`[A-Z][A-Z0-9_]*-<number>`), so a branch such as `fix/issue-42` or
 *   `common/b37-x` is not taken for a story.
 *
 * It matches exactly the branches {@link storyBranchPattern} (the `story` filter) matches.
 */
export function storyKeyOf(branch: string): string | null {
  const m = STORY_PREFIX_BRANCH.exec(branch) ?? ANY_PREFIX_BRANCH.exec(branch);
  return m ? m[1] : null;
}

/** `story/<key>…`: the original naming, key in any case. */
const STORY_PREFIX_BRANCH = /^story\/([A-Za-z][A-Za-z0-9_]*-\d+)(?:-|$)/;
/** `<prefix>/<KEY>…` for any one-segment prefix: upper-case Jira key only. */
const ANY_PREFIX_BRANCH = /^[^/]+\/([A-Z][A-Z0-9_]*-\d+)(?:-|$)/;
/** A key that {@link ANY_PREFIX_BRANCH} can produce. */
const UPPER_STORY_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

/** Default and maximum number of recent records returned. */
export const DEFAULT_RECENT_LIMIT = 50;
export const MAX_RECENT_LIMIT = 1000;

/** Default number of runs returned in `runs`. */
export const DEFAULT_RUNS_LIMIT = 200;

/** An all-zero stats object. */
export function emptyUsageStats(): UsageStats {
  return {
    calls: 0,
    requests: 0,
    input_units: 0,
    output_units: 0,
    cache_read_units: 0,
    cache_write_units: 0,
    cache_write_long_units: 0,
    cost: 0,
    unknown_cost_calls: 0,
    cache_hits: 0,
    cache_hit_rate: 0,
    errors: 0,
  };
}

/** Adds one record to `stats` in place. */
export function addUsageRecord(stats: UsageStats, record: UsageRecord): void {
  stats.calls += 1;
  stats.requests += record.sources?.length || 1;
  stats.input_units += record.input_units;
  stats.output_units += record.output_units;
  stats.cache_read_units += record.cache_read_units ?? 0;
  stats.cache_write_units += record.cache_write_units ?? 0;
  stats.cache_write_long_units += record.cache_write_long_units ?? 0;
  if (record.cost === null) stats.unknown_cost_calls += 1;
  else stats.cost += record.cost;
  if (record.cache_hit) stats.cache_hits += 1;
  if (record.error !== null) stats.errors += 1;
  stats.cache_hit_rate = stats.cache_hits / stats.calls;
}

/**
 * The accumulator: increments `key`'s counters in `bucket` with `record`. Applied once per
 * dimension for every log line. Buckets are null-prototype objects (see {@link newBreakdown}),
 * so a key such as `__proto__` read from the log is an ordinary key.
 */
export function accumulateUsage(bucket: UsageBreakdown, key: string, record: UsageRecord): void {
  const stats = bucket[key] ?? (bucket[key] = emptyUsageStats());
  addUsageRecord(stats, record);
}

/** An empty breakdown map (null prototype — safe for any key). */
export function newBreakdown(): UsageBreakdown {
  return Object.create(null) as UsageBreakdown;
}

/**
 * Parses one log line into a record, or `null` if it isn't one. Missing numeric fields read as 0,
 * a missing or non-numeric `cost` as `null` (unknown — never 0).
 */
export function parseUsageLine(line: string): UsageRecord | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.operation !== "string" || typeof r.model !== "string") return null;
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const record: UsageRecord = {
    ts: typeof r.ts === "string" ? r.ts : "",
    operation: r.operation,
    model: r.model,
    phase: typeof r.phase === "string" && r.phase !== "" ? r.phase : null,
    input_units: num(r.input_units),
    output_units: num(r.output_units),
    cost: typeof r.cost === "number" && Number.isFinite(r.cost) ? r.cost : null,
    cache_hit: r.cache_hit === true,
    duration_ms: num(r.duration_ms),
    error: r.error === null || r.error === undefined ? null : String(r.error),
  };
  for (const key of ["cache_read_units", "cache_write_units", "cache_write_long_units"] as const) {
    if (r[key] !== undefined) record[key] = num(r[key]);
  }
  for (const key of ["run_id", "branch", "user"] as const) {
    const v = r[key];
    if (typeof v === "string" && v !== "") record[key] = v;
  }
  if (r.active_ms !== undefined) record.active_ms = Math.max(0, num(r.active_ms));
  if (Array.isArray(r.sources)) record.sources = r.sources as UsageRecord["sources"];
  return record;
}

/** Options for {@link summarizeUsage}. */
export interface SummarizeUsageOptions {
  /** How many recent records to return (0–1000, default 50). */
  limit?: number;
  /** How many runs to return in `runs` (0–1000, default 200), most recent first. */
  runsLimit?: number;
  /**
   * Only records whose `branch` matches this regular expression (e.g. `^story/PROJ-12(-|$)`).
   * Records without a branch never match. Throws on an invalid pattern.
   */
  branch?: string;
  /**
   * Only one story's records: shorthand for `branch: storyBranchPattern(story)` (its
   * `story/<story>…` and `<prefix>/<story>…` branches), with the key escaped. Can't be combined
   * with `branch` or `branchName`.
   */
  story?: string;
  /** Only records on exactly this branch (escaped, so safe from any caller). */
  branchName?: string;
  /**
   * Leave out records whose `branch` matches this regular expression (records without a branch
   * are kept). Applied on top of the other filters. Throws on an invalid pattern.
   */
  excludeBranch?: string;
  /**
   * Only records of these Claude Code sessions: an imported record's `run_id` is
   * `<session id>/<skill>`, and it is kept when the session id is in this list. An empty list
   * keeps nothing; records without a `run_id` never match.
   */
  sessions?: readonly string[];
  /**
   * Only records at or after this time: a date (`YYYY-MM-DD`, start of that UTC day) or an ISO
   * date-time with a zone (`…Z` or `…+05:30`). Anything else throws. Records without a valid time
   * are left out whenever a date filter is set.
   */
  since?: string;
  /** Only records before the end of this UTC day (a date) or before this instant (a date-time). */
  until?: string;
  /** Only records whose `user` is exactly this (records that name no user never match). */
  user?: string;
}

/**
 * The branch pattern for one story's branches — exactly the branches {@link storyKeyOf} gives
 * `story` for: `<prefix>/<KEY>` or `<prefix>/<KEY>-<slug>` for any one-segment prefix (`story/`,
 * `myapp/`, …) when the key is upper-case, else only `story/<key>` or `story/<key>-<slug>`.
 */
export function storyBranchPattern(story: string): string {
  return UPPER_STORY_KEY.test(story)
    ? `^[^/]+/${escapeRegExp(story)}(-|$)`
    : `^story/${escapeRegExp(story)}(-|$)`;
}

/** The parsed filters of {@link SummarizeUsageOptions}. */
export interface SummaryFilters {
  /** The branch pattern in force (a story is turned into one), if any. */
  pattern: string | undefined;
  /** The story key, when the filter was given as a story. */
  story: string | undefined;
  /** The exact branch, when the filter was given as one. */
  branchName: string | undefined;
  branch: RegExp | null;
  /** Records on a branch matching this are left out (from `excludeBranch`). */
  exclude: RegExp | null;
  /** Only records of these sessions (from `sessions`), or null for every record. */
  sessions: ReadonlySet<string> | null;
  /** Bounds in epoch ms: records with `since <= ts < until`. */
  since: number | null;
  until: number | null;
}

/**
 * Checks and parses the filters without reading the log. Throws a message meant for the caller
 * on a story given together with a branch, an invalid branch pattern or a date that isn't one.
 */
export function resolveSummaryFilters(options: SummarizeUsageOptions): SummaryFilters {
  const story = options.story?.trim() || undefined;
  const branchName = options.branchName?.trim() || undefined;
  if (story !== undefined && options.branch !== undefined) {
    throw new Error("Give a story or a branch pattern, not both");
  }
  if (branchName !== undefined && (story !== undefined || options.branch !== undefined)) {
    throw new Error("Give a branch name on its own, not with a story or a branch pattern");
  }
  const pattern =
    story !== undefined
      ? storyBranchPattern(story)
      : branchName !== undefined
        ? `^${escapeRegExp(branchName)}$`
        : options.branch;
  let branch: RegExp | null = null;
  if (pattern !== undefined) {
    try {
      branch = new RegExp(pattern);
    } catch (e) {
      throw new Error(`branch is not a valid regular expression: ${(e as Error).message}`);
    }
  }
  let exclude: RegExp | null = null;
  if (options.excludeBranch !== undefined) {
    try {
      exclude = new RegExp(options.excludeBranch);
    } catch (e) {
      throw new Error(`excludeBranch is not a valid regular expression: ${(e as Error).message}`);
    }
  }
  return {
    pattern,
    story,
    branchName,
    branch,
    exclude,
    sessions: options.sessions === undefined ? null : new Set(options.sessions),
    since: options.since === undefined ? null : parseBound(options.since, "since", false),
    until: options.until === undefined ? null : parseBound(options.until, "until", true),
  };
}

/**
 * Reads the log and summarizes it. A missing log is an empty summary, not an error.
 *
 * @param logFile defaults to {@link defaultUsageLogFile}
 */
export function summarizeUsage(
  logFile: string = defaultUsageLogFile(),
  options: SummarizeUsageOptions = {},
): UsageSummary {
  const limit = clampLimit(options.limit, DEFAULT_RECENT_LIMIT);
  const runsLimit = clampLimit(options.runsLimit, DEFAULT_RUNS_LIMIT);
  const { pattern, story, branchName, branch, exclude, sessions, since, until } =
    resolveSummaryFilters(options);
  const userFilter = options.user?.trim() || undefined;

  const totals = emptyUsageStats();
  const byOperation = newBreakdown();
  const byModel = newBreakdown();
  const byPhase = newBreakdown();
  const byRun = newBreakdown();
  const byUser = newBreakdown();
  const runs = new Map<string, UsageRun>();
  const work = new Map<string, WorkAcc>();
  const records: UsageRecord[] = [];
  let skipped = 0;

  const text = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const record = parseUsageLine(line);
    if (!record) {
      skipped += 1;
      continue;
    }
    if (branch && !(record.branch !== undefined && branch.test(record.branch))) continue;
    if (exclude && record.branch !== undefined && exclude.test(record.branch)) continue;
    if (sessions && !sessions.has(sessionOf(record.run_id))) continue;
    if (userFilter !== undefined && record.user !== userFilter) continue;
    if (since !== null || until !== null) {
      const t = Date.parse(record.ts);
      if (!Number.isFinite(t) || (since !== null && t < since) || (until !== null && t >= until)) {
        continue;
      }
    }
    addUsageRecord(totals, record);
    accumulateUsage(byOperation, record.operation, record);
    accumulateUsage(byModel, record.model, record);
    accumulateUsage(byPhase, record.phase ?? NO_PHASE, record);
    accumulateUsage(byRun, record.run_id ?? NO_RUN, record);
    accumulateUsage(byUser, record.user ?? NO_USER, record);
    if (record.run_id !== undefined) addToRun(runs, record.run_id, record);
    addToWork(work, record);
    const { sources: _sources, ...light } = record;
    records.push(light);
  }

  // Most recent first; runs without a valid time last.
  const runList = [...runs.values()].sort((a, b) => timeOf(b.last_ts) - timeOf(a.last_ts) || 0);
  return {
    log_file: logFile,
    generated_at: new Date().toISOString(),
    totals,
    by_operation: byOperation,
    by_model: byModel,
    by_phase: byPhase,
    by_run: byRun,
    by_user: byUser,
    runs: runList.slice(0, runsLimit),
    work: [...work.values()]
      .map(({ runIds, ...w }) => ({ ...w, runs: runIds.size }))
      .sort((a, b) => timeOf(b.last_ts) - timeOf(a.last_ts) || 0),
    runs_total: runList.length,
    skipped_lines: skipped,
    recent: limit === 0 ? [] : records.slice(-limit).reverse(),
    ...(pattern === undefined ? {} : { branch_pattern: pattern }),
    ...(story === undefined ? {} : { story }),
    ...(branchName === undefined ? {} : { branch_name: branchName }),
    ...(options.since === undefined ? {} : { since: options.since }),
    ...(options.until === undefined ? {} : { until: options.until }),
  };
}

function addToRun(runs: Map<string, UsageRun>, runId: string, record: UsageRecord): void {
  let run = runs.get(runId);
  if (!run) {
    run = {
      run_id: runId,
      operations: [],
      models: [],
      branches: [],
      users: [],
      first_ts: "",
      last_ts: "",
      started_at: "",
      active_ms: 0,
      span_only_records: 0,
      stats: emptyUsageStats(),
    };
    runs.set(runId, run);
  }
  addUnique(run.operations, record.operation);
  addUnique(run.models, record.model);
  addUnique(run.branches, record.branch);
  addUnique(run.users, record.user);
  run.active_ms += activeOf(record);
  if (spanOnly(record)) run.span_only_records += 1;
  run.started_at = earlier(run.started_at, startOf(record));
  // Compared as instants, not strings (`…:00Z` and `…:00.000Z`, or other offsets, sort wrongly
  // as text). A record without a valid time never sets them; a run with none keeps "".
  const t = timeOf(record.ts);
  if (t !== -Infinity) {
    if (run.first_ts === "" || t < timeOf(run.first_ts)) run.first_ts = record.ts;
    if (run.last_ts === "" || t > timeOf(run.last_ts)) run.last_ts = record.ts;
  }
  addUsageRecord(run.stats, record);
}

/** A work item while it is being built: runs are counted as distinct ids at the end. */
type WorkAcc = Omit<UsageWork, "runs"> & { runIds: Set<string> };

function addToWork(work: Map<string, WorkAcc>, record: UsageRecord): void {
  const story = record.branch === undefined ? null : storyKeyOf(record.branch);
  const kind: UsageWork["kind"] =
    story !== null ? "story" : record.branch !== undefined ? "branch" : "none";
  const key = story ?? record.branch ?? NO_BRANCH;
  // Kind is part of the map key, so a branch literally named like a story key stays separate.
  const id = `${kind}\u0000${key}`;
  let w = work.get(id);
  if (!w) {
    w = {
      key,
      kind,
      branches: [],
      users: [],
      operations: [],
      runIds: new Set(),
      started_at: "",
      last_ts: "",
      active_ms: 0,
      span_only_records: 0,
      stats: emptyUsageStats(),
    };
    work.set(id, w);
  }
  addUnique(w.branches, record.branch);
  addUnique(w.users, record.user);
  addUnique(w.operations, record.operation);
  if (record.run_id !== undefined) w.runIds.add(record.run_id);
  w.active_ms += activeOf(record);
  if (spanOnly(record)) w.span_only_records += 1;
  w.started_at = earlier(w.started_at, startOf(record));
  const t = timeOf(record.ts);
  if (t !== -Infinity && (w.last_ts === "" || t > timeOf(w.last_ts))) w.last_ts = record.ts;
  addUsageRecord(w.stats, record);
}

function addUnique(list: string[], v: string | undefined): void {
  if (v !== undefined && !list.includes(v)) list.push(v);
}

/** A record's working time: its `active_ms`, else its `duration_ms` (older or non-session records). */
function activeOf(record: UsageRecord): number {
  return record.active_ms ?? record.duration_ms;
}

/**
 * An imported Claude Code record without `active_ms` (imported before it existed): its
 * `duration_ms` is the whole span, idle time included. A recorder record's `duration_ms` is one
 * call's duration, so it is a fair working time and not counted here.
 */
function spanOnly(record: UsageRecord): boolean {
  return record.active_ms === undefined && record.phase === "claude-code" && record.duration_ms > 0;
}

/** When a record's first request was made (its time minus its duration), as ISO, or "". */
function startOf(record: UsageRecord): string {
  const t = timeOf(record.ts);
  return t === -Infinity ? "" : new Date(t - record.duration_ms).toISOString();
}

/** The earlier of two ISO times, treating "" as unknown. */
function earlier(a: string, b: string): string {
  if (a === "") return b;
  if (b === "") return a;
  return timeOf(b) < timeOf(a) ? b : a;
}

/** The session id of an imported record's `run_id` (`<session id>/<skill>`), or "" for none. */
function sessionOf(runId: string | undefined): string {
  if (runId === undefined) return "";
  const cut = runId.indexOf("/");
  return cut <= 0 ? "" : runId.slice(0, cut);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A date-time with an explicit zone, so it means the same instant on every machine. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * A filter bound in epoch ms. Two forms only: a calendar date (`YYYY-MM-DD`, a real day — not
 * `2026-02-31`), meaning the start of that day in UTC or, for `until`, the start of the next day
 * so the whole day is included; or an ISO date-time ending in `Z` or an offset, taken exactly.
 * Anything else (`1`, `10/05/2026`, a date-time without a zone) is rejected rather than guessed.
 */
function parseBound(value: string, name: string, endOfDay: boolean): number {
  const bad = new Error(
    `${name} must be a date (YYYY-MM-DD) or an ISO date-time with a zone (e.g. 2026-10-05T10:00:00Z)`,
  );
  const d = DATE_ONLY.exec(value);
  if (d) {
    const t = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]));
    if (new Date(t).toISOString().slice(0, 10) !== value) throw bad;
    return endOfDay ? t + 24 * 60 * 60 * 1000 : t;
  }
  const t = DATE_TIME.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(t)) throw bad;
  return t;
}

/** Epoch ms of a record time, or -Infinity when it has none (sorts last, never wins "latest"). */
function timeOf(ts: string): number {
  const t = Date.parse(ts);
  return Number.isFinite(t) ? t : -Infinity;
}

function clampLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(MAX_RECENT_LIMIT, Math.max(0, Math.floor(limit)));
}

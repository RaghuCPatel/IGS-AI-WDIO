/**
 * summarizeUsage's internal helpers: run and work accumulators, times and date bounds, limits.
 * Internal (the package exports summary.ts, not this file). Moved out of summary.ts for its size
 * (IGS review AR-165, AR165-029), unchanged.
 */
import { type UsageRecord } from "./record";

import {
  type UsageRun,
  type UsageWork,
  NO_BRANCH,
  storyKeyOf,
  MAX_RECENT_LIMIT,
  emptyUsageStats,
  addUsageRecord,
} from "./summary";

export function addToRun(runs: Map<string, UsageRun>, runId: string, record: UsageRecord): void {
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
export type WorkAcc = Omit<UsageWork, "runs"> & { runIds: Set<string> };

export function addToWork(work: Map<string, WorkAcc>, record: UsageRecord): void {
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
export function sessionOf(runId: string | undefined): string {
  if (runId === undefined) return "";
  const cut = runId.indexOf("/");
  return cut <= 0 ? "" : runId.slice(0, cut);
}

export function escapeRegExp(text: string): string {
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
export function parseBound(value: string, name: string, endOfDay: boolean): number {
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
export function timeOf(ts: string): number {
  const t = Date.parse(ts);
  return Number.isFinite(t) ? t : -Infinity;
}

export function clampLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(MAX_RECENT_LIMIT, Math.max(0, Math.floor(limit)));
}

/**
 * The snapshot module's internal helpers: ordering, adding and merging usage, reading and cleaning
 * a snapshot file. Internal (the package exports snapshot.ts, not this file). Moved out of
 * snapshot.ts for its size (IGS review AR-165, AR165-029), unchanged.
 */
import fs from "node:fs";

import { emptyUsageStats, newBreakdown, type UsageBreakdown, type UsageStats } from "./summary";

import { USAGE_SNAPSHOT_SCHEMA, type UsageSnapshot } from "./snapshot";

/** Orders by time, latest first; a story with no time goes last. */
export function laterFirst(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return (Number.isFinite(tb) ? tb : -Infinity) - (Number.isFinite(ta) ? ta : -Infinity) || 0;
}
/** Adds `b` to `a` in place. */
export function addStats(a: UsageStats, b: UsageStats): void {
  a.calls += b.calls;
  a.requests += b.requests;
  a.input_units += b.input_units;
  a.output_units += b.output_units;
  a.cache_read_units += b.cache_read_units;
  a.cache_write_units += b.cache_write_units;
  a.cache_write_long_units += b.cache_write_long_units;
  a.cost += b.cost;
  a.unknown_cost_calls += b.unknown_cost_calls;
  a.cache_hits += b.cache_hits;
  a.errors += b.errors;
  a.cache_hit_rate = a.calls === 0 ? 0 : a.cache_hits / a.calls;
}

export function mergeBreakdown(into: UsageBreakdown, from: UsageBreakdown): void {
  for (const [key, stats] of Object.entries(from)) {
    addStats((into[key] ??= emptyUsageStats()), stats);
  }
}

/** Reads a snapshot file, or `null` when it is missing, not JSON or not a schema-1 snapshot. */
export function readSnapshotFile(file: string): UsageSnapshot | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Partial<UsageSnapshot>;
  if (
    r.schema !== USAGE_SNAPSHOT_SCHEMA ||
    typeof r.story !== "string" ||
    typeof r.user !== "string" ||
    r.user.trim() === "" ||
    typeof r.totals !== "object" ||
    r.totals === null ||
    (r.part !== undefined && (typeof r.part !== "string" || r.part.trim() === ""))
  ) {
    return null;
  }
  // Fields a hand edit or an older writer may have left out read as empty, never as NaN.
  return {
    ...r,
    generated_at: typeof r.generated_at === "string" ? r.generated_at : "",
    first_ts: typeof r.first_ts === "string" ? r.first_ts : "",
    last_ts: typeof r.last_ts === "string" ? r.last_ts : "",
    branches: Array.isArray(r.branches) ? r.branches : [],
    active_ms: finite(r.active_ms),
    span_only_records: finite(r.span_only_records),
    totals: { ...emptyUsageStats(), ...r.totals },
    by_operation: cleanBreakdown(r.by_operation),
    by_model: cleanBreakdown(r.by_model),
  } as UsageSnapshot;
}

function cleanBreakdown(b: unknown): UsageBreakdown {
  const out = newBreakdown();
  if (typeof b !== "object" || b === null) return out;
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === "object" && v !== null)
      out[k] = { ...emptyUsageStats(), ...(v as UsageStats) };
  }
  return out;
}

export function sameContent(a: UsageSnapshot, b: UsageSnapshot): boolean {
  const strip = ({ generated_at: _generated, ...rest }: UsageSnapshot) => JSON.stringify(rest);
  return strip(a) === strip(b);
}

function finite(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
}

export function earlierIso(a: string, b: string): string {
  if (a === "") return b;
  if (b === "") return a;
  return Date.parse(b) < Date.parse(a) ? b : a;
}

export function laterIso(a: string, b: string): string {
  if (a === "") return b;
  if (b === "") return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

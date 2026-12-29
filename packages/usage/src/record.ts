/**
 * Usage recorder — layer 1 of the usage tracker.
 *
 * After every metered call (an AI/LLM request, or any billable/countable operation) one JSON
 * object is appended as a single line to a JSON Lines log. No database: appending a line is
 * atomic, and a corrupt line (e.g. a crash mid-write) can't break the rest of the file because
 * every line parses on its own.
 *
 * Cost is computed at write time from a small rate table
 * (`{ "<model>": { "input_rate_per_unit": x, "output_rate_per_unit": y } }`). A model with no
 * entry gets `cost: null` — never a guess — and the aggregator reports those calls separately.
 *
 * @module @igs/mobile-usage
 */
import fs from "node:fs";
import path from "node:path";

import { appendJsonLine } from "./internal/jsonl";
import { log } from "@igs/mobile-core/log";

/** One line of the usage log. */
export interface UsageRecord {
  /** ISO-8601 time the call completed. */
  ts: string;
  /** What was called (e.g. a skill, an endpoint, a function name). */
  operation: string;
  /** Which model / tier / config was used — the key into the rate table. */
  model: string;
  /** Optional grouping label, e.g. the workflow stage that triggered the call. */
  phase: string | null;
  /** Units consumed on the way in (e.g. input tokens). */
  input_units: number;
  /** Units produced (e.g. output tokens). */
  output_units: number;
  /** `input_units * input_rate + output_units * output_rate`; `null` when the model has no rate. */
  cost: number | null;
  /** Whether the call was served from a cache. */
  cache_hit: boolean;
  /** Wall-clock duration of the call. */
  duration_ms: number;
  /** Error message when the call failed, else `null`. */
  error: string | null;
  /** Units read from a prompt cache (e.g. cache-read tokens). Present only when given. */
  cache_read_units?: number;
  /** Units written to a short-lived prompt cache (e.g. 5-minute cache tokens). Present only when given. */
  cache_write_units?: number;
  /** Units written to a longer-lived prompt cache (e.g. 1-hour cache tokens). Present only when given. */
  cache_write_long_units?: number;
  /** Groups the records of one run (e.g. one agent session running one skill). Present only when given. */
  run_id?: string;
  /** Version-control branch the calls ran on. Present only when given. */
  branch?: string;
  /** Who made the calls (e.g. the importer's git email). Present only when given. */
  user?: string;
  /**
   * Working time in ms: the gaps between the record's requests, leaving out any idle gap longer
   * than the importer's threshold. Present only when given; otherwise `duration_ms` stands in.
   */
  active_ms?: number;
  /**
   * The items an imported record sums, each with its running totals, so a later import can tell
   * exactly what the log already holds. Present only when given.
   */
  sources?: UsageSource[];
  /** When a record that was written unpriced got its cost (see `repriceUnpricedUsage`). */
  priced_at?: string;
}

/** Per-unit prices for one model. The cache rates are needed only for records with cache units. */
export interface UsageRate {
  input_rate_per_unit: number;
  output_rate_per_unit: number;
  cache_read_rate_per_unit?: number;
  cache_write_rate_per_unit?: number;
  cache_write_long_rate_per_unit?: number;
}

/** Units of one call, as priced by {@link computeUsageCost}. */
export interface UsageCostUnits {
  input_units: number;
  output_units: number;
  cache_read_units?: number;
  cache_write_units?: number;
  cache_write_long_units?: number;
}

/** Rate table keyed by model name. */
export type UsageRates = Record<string, UsageRate>;

/** What the caller supplies for one call; the recorder fills in `ts`, `cost` and defaults. */
export interface UsageEntry {
  operation: string;
  model: string;
  phase?: string | null;
  input_units?: number;
  output_units?: number;
  cache_hit?: boolean;
  duration_ms?: number;
  error?: string | null;
  /** Defaults to now. */
  ts?: string;
  cache_read_units?: number;
  cache_write_units?: number;
  cache_write_long_units?: number;
  run_id?: string;
  branch?: string;
  user?: string;
  active_ms?: number;
  sources?: UsageSource[];
}

/**
 * One item an imported record sums: its id, then its running totals of input, output,
 * cache-read, cache-write and long cache-write units.
 */
export type UsageSource = [
  id: string,
  input_units: number,
  output_units: number,
  cache_read_units: number,
  cache_write_units: number,
  cache_write_long_units: number,
];

/** Where the log and rate table live. Every field is optional. */
export interface UsageRecorderOptions {
  /** Log file. Default: `$IGS_USAGE_LOG`, else `.igs-usage/usage.jsonl` under the cwd. */
  logFile?: string;
  /** Rate table given directly. Takes precedence over `ratesFile`. */
  rates?: UsageRates;
  /** Rate table file. Default: `$IGS_USAGE_RATES`, else `.igs-usage/rates.json` under the cwd. */
  ratesFile?: string;
}

/** Units reported for a tracked call once it has returned. */
export interface UsageUnits {
  input_units?: number;
  output_units?: number;
  cache_hit?: boolean;
}

/** Records metered calls to one log file with one rate table. */
export interface UsageRecorder {
  /** Absolute path of the log file this recorder appends to. */
  readonly logFile: string;
  /** Appends one record and returns it. Throws if the entry is invalid or the write fails. */
  record(entry: UsageEntry): UsageRecord;
  /**
   * Runs `fn`, times it and records it — on success with the units `unitsOf(result)` reports,
   * on failure with the error message (then rethrows). A failure to *write* the record is
   * logged as a warning and never changes the outcome of `fn`.
   */
  track<T>(
    entry: Omit<UsageEntry, "duration_ms" | "error" | "ts">,
    fn: () => T | Promise<T>,
    unitsOf?: (result: T) => UsageUnits,
  ): Promise<T>;
}

const DEFAULT_DIR = ".igs-usage";

/** The log file used when none is given: `$IGS_USAGE_LOG`, else `.igs-usage/usage.jsonl`. */
export function defaultUsageLogFile(): string {
  return path.resolve(process.env.IGS_USAGE_LOG || path.join(DEFAULT_DIR, "usage.jsonl"));
}

/** The rate table used when none is given: `$IGS_USAGE_RATES`, else `.igs-usage/rates.json`. */
export function defaultUsageRatesFile(): string {
  return path.resolve(process.env.IGS_USAGE_RATES || path.join(DEFAULT_DIR, "rates.json"));
}

/**
 * Loads a rate table. A missing file is an empty table (every cost is then `null`, i.e. unknown);
 * a file that exists but is malformed throws, so a typo can't silently zero the costs.
 */
export function loadUsageRates(file: string = defaultUsageRatesFile()): UsageRates {
  if (!fs.existsSync(file)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`Usage rate table ${file} is not valid JSON: ${(e as Error).message}`);
  }
  if (!isPlainObject(parsed)) throw new Error(`Usage rate table ${file} must be a JSON object`);
  for (const [model, rate] of Object.entries(parsed)) {
    if (
      !isPlainObject(rate) ||
      !isNonNegative(rate.input_rate_per_unit) ||
      !isNonNegative(rate.output_rate_per_unit)
    ) {
      throw new Error(
        `Usage rate table ${file}: "${model}" needs non-negative numbers ` +
          `input_rate_per_unit and output_rate_per_unit`,
      );
    }
    for (const key of CACHE_RATE_KEYS) {
      if (rate[key] !== undefined && !isNonNegative(rate[key])) {
        throw new Error(
          `Usage rate table ${file}: "${model}" ${key} must be a non-negative number`,
        );
      }
    }
  }
  return parsed as UsageRates;
}

const CACHE_RATE_KEYS = [
  "cache_read_rate_per_unit",
  "cache_write_rate_per_unit",
  "cache_write_long_rate_per_unit",
] as const;

/**
 * Cost of one call, or `null` when `model` has no entry in `rates` — or when the call has cache
 * units whose rate the entry doesn't give (an unpriced part makes the whole cost unknown).
 * Pass the units as an object, or input and output as two numbers.
 */
export function computeUsageCost(
  rates: UsageRates,
  model: string,
  units: UsageCostUnits | number,
  outputUnits?: number,
): number | null {
  const u: UsageCostUnits =
    typeof units === "number" ? { input_units: units, output_units: outputUnits ?? 0 } : units;
  const rate = Object.prototype.hasOwnProperty.call(rates, model) ? rates[model] : undefined;
  if (!rate) return null;
  let cost = u.input_units * rate.input_rate_per_unit + u.output_units * rate.output_rate_per_unit;
  for (const [n, r] of [
    [u.cache_read_units, rate.cache_read_rate_per_unit],
    [u.cache_write_units, rate.cache_write_rate_per_unit],
    [u.cache_write_long_units, rate.cache_write_long_rate_per_unit],
  ] as const) {
    if (!n) continue;
    if (r === undefined) return null;
    cost += n * r;
  }
  return cost;
}

/**
 * Creates a recorder bound to one log file and rate table (loaded once, here).
 *
 * @example
 * ```typescript
 * import { createUsageRecorder } from '@igs/mobile-usage';
 *
 * const usage = createUsageRecorder();
 * const reply = await usage.track(
 *   { operation: 'summarize-story', model: 'model-a', phase: 'plan' },
 *   () => client.complete(prompt),
 *   (r) => ({ input_units: r.usage.input, output_units: r.usage.output }),
 * );
 * ```
 */
export function createUsageRecorder(options: UsageRecorderOptions = {}): UsageRecorder {
  const logFile = path.resolve(options.logFile ?? defaultUsageLogFile());
  const rates = options.rates ?? loadUsageRates(options.ratesFile ?? defaultUsageRatesFile());

  const record = (entry: UsageEntry): UsageRecord => {
    const rec = buildUsageRecord(entry, rates);
    appendJsonLine(logFile, rec);
    return rec;
  };

  const track: UsageRecorder["track"] = async (entry, fn, unitsOf) => {
    const started = Date.now();
    let result: Awaited<ReturnType<typeof fn>>;
    try {
      result = await fn();
    } catch (e) {
      safeRecord(record, { ...entry, duration_ms: Date.now() - started, error: errorText(e) });
      throw e;
    }
    let units: UsageUnits = {};
    try {
      units = unitsOf ? unitsOf(result) : {};
    } catch (e) {
      log.warn(`Usage: could not read units for "${entry.operation}"`, errorText(e));
    }
    safeRecord(record, { ...entry, ...units, duration_ms: Date.now() - started, error: null });
    return result;
  };

  return { logFile, record, track };
}

/**
 * Appends one record using the default log file and rate table (both re-read on every call).
 * Prefer {@link createUsageRecorder} when recording many calls.
 */
export function recordUsage(entry: UsageEntry, options: UsageRecorderOptions = {}): UsageRecord {
  return createUsageRecorder(options).record(entry);
}

/**
 * The record {@link UsageRecorder.record} would append for `entry`, without writing it (`ts`
 * defaults to now, `cost` from `rates`). Throws on an invalid entry, as `record` does.
 */
export function buildUsageRecord(entry: UsageEntry, rates: UsageRates): UsageRecord {
  if (!isNonEmptyString(entry.operation)) throw new TypeError("Usage: operation is required");
  if (!isNonEmptyString(entry.model)) throw new TypeError("Usage: model is required");
  const input = entry.input_units ?? 0;
  const output = entry.output_units ?? 0;
  const duration = entry.duration_ms ?? 0;
  for (const [name, value] of [
    ["input_units", input],
    ["output_units", output],
    ["duration_ms", duration],
    ["cache_read_units", entry.cache_read_units ?? 0],
    ["cache_write_units", entry.cache_write_units ?? 0],
    ["cache_write_long_units", entry.cache_write_long_units ?? 0],
  ] as const) {
    if (!isNonNegative(value)) throw new TypeError(`Usage: ${name} must be a number >= 0`);
  }
  if (entry.sources !== undefined && !Array.isArray(entry.sources)) {
    throw new TypeError("Usage: sources must be an array when given");
  }
  if (entry.active_ms !== undefined && !isNonNegative(entry.active_ms)) {
    throw new TypeError("Usage: active_ms must be a number >= 0 when given");
  }
  for (const key of ["run_id", "branch", "user"] as const) {
    if (entry[key] !== undefined && !isNonEmptyString(entry[key])) {
      throw new TypeError(`Usage: ${key} must be a non-empty string when given`);
    }
  }
  const units: UsageCostUnits = {
    input_units: input,
    output_units: output,
    cache_read_units: entry.cache_read_units,
    cache_write_units: entry.cache_write_units,
    cache_write_long_units: entry.cache_write_long_units,
  };
  const rec: UsageRecord = {
    ts: entry.ts ?? new Date().toISOString(),
    operation: entry.operation,
    model: entry.model,
    phase: entry.phase ?? null,
    input_units: input,
    output_units: output,
    cost: computeUsageCost(rates, entry.model, units),
    cache_hit: entry.cache_hit === true,
    duration_ms: duration,
    error: entry.error ?? null,
  };
  // Optional fields are written only when given, so existing callers' records keep their shape.
  if (entry.cache_read_units !== undefined) rec.cache_read_units = entry.cache_read_units;
  if (entry.cache_write_units !== undefined) rec.cache_write_units = entry.cache_write_units;
  if (entry.cache_write_long_units !== undefined) {
    rec.cache_write_long_units = entry.cache_write_long_units;
  }
  if (entry.run_id !== undefined) rec.run_id = entry.run_id;
  if (entry.branch !== undefined) rec.branch = entry.branch;
  if (entry.user !== undefined) rec.user = entry.user;
  if (entry.active_ms !== undefined) rec.active_ms = entry.active_ms;
  if (entry.sources !== undefined) rec.sources = entry.sources;
  return rec;
}

function safeRecord(record: (e: UsageEntry) => UsageRecord, entry: UsageEntry): void {
  try {
    record(entry);
  } catch (e) {
    log.warn(`Usage: could not record "${entry.operation}"`, errorText(e));
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonNegative(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

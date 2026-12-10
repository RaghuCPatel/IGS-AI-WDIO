/**
 * Re-pricing of unpriced records.
 *
 * A record's cost is fixed when it is written, at the rate in force then: a later price change
 * must not rewrite what past runs cost. The one exception is a record that was never priced
 * (`cost: null` — its model, or a cache rate it needed, was missing from the table). Once the
 * price is added, {@link repriceUnpricedUsage} fills in those records from the current table and
 * leaves every priced record, and every line it can't read, exactly as it was.
 *
 * @module @igs/mobile-core/usage
 */
import fs from "node:fs";
import path from "node:path";

import { withFileLock } from "../internal/lock";
import {
  computeUsageCost,
  defaultUsageLogFile,
  defaultUsageRatesFile,
  loadUsageRates,
  type UsageRates,
} from "./record";

/** Options for {@link repriceUnpricedUsage}. Every field is optional. */
export interface RepriceUsageOptions {
  /** Usage log. Default: {@link defaultUsageLogFile}. */
  logFile?: string;
  /** Rate table given directly. Takes precedence over `ratesFile`. */
  rates?: UsageRates;
  /** Rate table file. Default: {@link defaultUsageRatesFile}. */
  ratesFile?: string;
  /** Count what would be priced without writing anything. */
  dryRun?: boolean;
}

/** What a re-price did. */
export interface RepriceUsageResult {
  log_file: string;
  /** Unpriced records that now have a cost. */
  repriced: number;
  /** Unpriced records the current table still can't price, by model. */
  still_unpriced: Record<string, number>;
  /** Copy of the log taken before it was rewritten; `null` when nothing was written. */
  backup_file: string | null;
}

/**
 * Prices the log's `cost: null` records from the current rate table. Priced records are never
 * changed. Before rewriting, the log is copied to `<name>.<time>.bak.jsonl` beside it; the new
 * log is written to a temporary file and renamed into place. Each re-priced record gets a
 * `priced_at` time, so it shows that the price was added after the run.
 */
export function repriceUnpricedUsage(options: RepriceUsageOptions = {}): RepriceUsageResult {
  const logFile = path.resolve(options.logFile ?? defaultUsageLogFile());
  const rates = options.rates ?? loadUsageRates(options.ratesFile ?? defaultUsageRatesFile());
  const result: RepriceUsageResult = {
    log_file: logFile,
    repriced: 0,
    still_unpriced: Object.create(null) as Record<string, number>,
    backup_file: null,
  };
  if (!fs.existsSync(logFile)) return result;

  const run = (): RepriceUsageResult => {
    const text = fs.readFileSync(logFile, "utf8");
    const pricedAt = new Date().toISOString();
    const lines = text.split("\n").map((raw) => {
      // Keep a CRLF log's line endings on the lines that change, too.
      const cr = raw.endsWith("\r") ? "\r" : "";
      const line = cr ? raw.slice(0, -1) : raw;
      const rec = parseObject(line);
      if (!rec) return raw;
      if (rec.cost !== null || typeof rec.model !== "string") return raw;
      if (typeof rec.operation !== "string") return raw;
      const cost = computeUsageCost(rates, rec.model, {
        input_units: num(rec.input_units),
        output_units: num(rec.output_units),
        cache_read_units: num(rec.cache_read_units),
        cache_write_units: num(rec.cache_write_units),
        cache_write_long_units: num(rec.cache_write_long_units),
      });
      if (cost === null) {
        result.still_unpriced[rec.model] = (result.still_unpriced[rec.model] ?? 0) + 1;
        return raw;
      }
      result.repriced += 1;
      return JSON.stringify({ ...rec, cost, priced_at: pricedAt }) + cr;
    });
    if (result.repriced === 0 || options.dryRun) return result;

    const stamp = pricedAt.replace(/[:.]/g, "-");
    const base = path.basename(logFile, path.extname(logFile));
    const backup = path.join(path.dirname(logFile), `${base}.${stamp}.bak.jsonl`);
    fs.copyFileSync(logFile, backup);
    const tmp = `${logFile}.${process.pid}.tmp`;
    const discard = () => {
      fs.rmSync(tmp, { force: true });
      fs.rmSync(backup, { force: true });
    };
    try {
      fs.writeFileSync(tmp, lines.join("\n"), "utf8");
      // A writer that doesn't take the lock (e.g. the self-healing backend) may have appended
      // meanwhile; renaming now would drop its record. (An append in the instant between this
      // check and the rename can still be lost, so don't re-price during a test run.)
      if (fs.statSync(logFile).size !== Buffer.byteLength(text, "utf8")) {
        throw new Error(
          `${logFile} changed while it was being re-priced; nothing was written. Run again.`,
        );
      }
      fs.renameSync(tmp, logFile);
    } catch (e) {
      discard();
      throw e;
    }
    result.backup_file = backup;
    return result;
  };
  return options.dryRun ? run() : withFileLock(logFile, run);
}

function parseObject(line: string): Record<string, unknown> | null {
  if (line.trim() === "") return null;
  try {
    const v: unknown = JSON.parse(line);
    return typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * On-disk state for self-healing: the proposal cache and the heal event log.
 *
 * @module @igs/mobile-healing
 */
import fs from "node:fs";
import path from "node:path";

import { appendJsonLine } from "@igs/mobile-usage/internal";
import { log } from "@igs/mobile-core/log";
import type { HealResult, SelfHealingMode } from "./types";

/** Heal cache file name inside the healing folder. */
export const HEAL_CACHE_FILE = "heal-cache.json";
/** Heal event log file name inside the healing folder. */
export const HEAL_LOG_FILE = "heal-log.jsonl";

/**
 * Cache key for one failing step: the platform, the screen, the failed selector and the step's
 * description. The selector is part of the key so two different locators on one screen never
 * share an entry, even when their descriptions are the same default text.
 */
export function healCacheKey(
  platform: string,
  screen: string,
  failedLocator: string,
  failedDescription: string,
): string {
  return `${platform}::${screen}::${failedLocator}::${failedDescription}`;
}
interface CacheEntry {
  result: HealResult;
  healedAt: number;
}

/**
 * A best-effort JSON-file cache of verified proposals, so one broken locator costs one AI call
 * per TTL instead of one per run. Parallel workers may race; the worst case is one extra call.
 * A read or write failure never fails a test.
 */
export interface HealCache {
  get(key: string, now?: number): HealResult | null;
  set(key: string, result: HealResult, now?: number): void;
}

/** Creates the cache for `file`, whose entries expire after `ttlMs`. */
export function createHealCache(file: string, ttlMs: number): HealCache {
  const load = (): Record<string, CacheEntry> => {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? Object.assign(Object.create(null) as Record<string, CacheEntry>, parsed)
        : Object.create(null);
    } catch {
      return Object.create(null);
    }
  };
  return {
    get(key, now = Date.now()) {
      const entry = load()[key];
      if (!entry || typeof entry.healedAt !== "number" || now - entry.healedAt > ttlMs) return null;
      return entry.result;
    },
    set(key, result, now = Date.now()) {
      try {
        const cache = load();
        cache[key] = { result, healedAt: now };
        // Owner-only: the cache can hold screen text.
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        // Write-then-rename, so a reader never sees a half-written file.
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, file);
      } catch (e) {
        log.warn("Self-healing: could not write the heal cache", (e as Error).message);
      }
    },
  };
}

/** What happened to one failing step. */
export type HealOutcome =
  "suggested" | "healed" | "no_candidate" | "ungrounded" | "unverified" | "healer_error";

/** One line of the heal event log. */
export interface HealEvent {
  ts: string;
  mode: SelfHealingMode;
  outcome: HealOutcome;
  /** `cache` when a cached proposal was reused (no AI call), `ai` otherwise. */
  source: "cache" | "ai" | null;
  platform: string;
  /** Where the app was (package / activity, or bundle id / nav-bar title). */
  screen: string;
  failedDescription: string;
  failedLocator: string;
  strategy: string | null;
  value: string | null;
  reasoning: string | null;
  backend: string | null;
  model: string | null;
  error: string | null;
  screenshot: string | null;
}

/** Appends one event to the heal log. Best effort: a write failure is logged, never thrown. */
export function appendHealEvent(file: string, event: Omit<HealEvent, "ts">): void {
  try {
    appendJsonLine(file, { ts: new Date().toISOString(), ...event });
  } catch (e) {
    log.warn("Self-healing: could not write the heal log", (e as Error).message);
  }
}

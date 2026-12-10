/**
 * The runner-neutral half of a heal: sanitize the evidence, reuse a cached proposal or ask the
 * backend (usage-tracked), then parse and ground the reply. The runner layer verifies the
 * proposal against the live page, then calls {@link rememberHeal} and {@link recordHealEvent}.
 *
 * @module @igs/mobile-core/healing
 */
import path from "node:path";

import { createUsageRecorder } from "../usage/record";
import { buildHealRequest, isGrounded, isNoCandidate, parseHealReply } from "./prompt";
import { sanitizeEvidence } from "./sanitize";
import { getSelfHealingSettings, type ResolvedSelfHealingSettings } from "./settings";
import {
  appendHealEvent,
  createHealCache,
  HEAL_CACHE_FILE,
  HEAL_LOG_FILE,
  healCacheKey,
  type HealEvent,
} from "./store";
import type { HealingEvidence, HealResult } from "./types";

/** Usage-tracker operation and phase recorded for every heal call. */
export const HEAL_USAGE_OPERATION = "heal-locator";
export const HEAL_USAGE_PHASE = "self-healing";

/** Why no usable proposal came back. */
export type HealRejection = "no_candidate" | "ungrounded" | "healer_error";

/** A proposal ready for verification, or the reason there is none. */
export type HealProposal =
  | {
      ok: true;
      result: HealResult;
      source: "cache" | "ai";
      /** The evidence as sent (sanitized) — log and report from this, never the raw evidence. */
      evidence: HealingEvidence;
      cacheKey: string;
    }
  | {
      ok: false;
      reason: HealRejection;
      message: string;
      /** Present for `no_candidate` / `ungrounded`, so the reasoning can still be reported. */
      result: HealResult | null;
      evidence: HealingEvidence;
      cacheKey: string;
    };

/**
 * Proposes a replacement locator for a failed step. Never throws for a healer problem — it
 * returns `{ ok: false }` so the caller always rethrows the original failure.
 *
 * @param options.skipCache ask the backend even if a cached proposal exists — used when the cached
 *   one no longer matches the page
 */
export async function proposeHeal(
  rawEvidence: HealingEvidence,
  settings: ResolvedSelfHealingSettings = getSelfHealingSettings(),
  options: { skipCache?: boolean } = {},
): Promise<HealProposal> {
  const evidence = sanitizeEvidence(rawEvidence, settings.redact);
  const cacheKey = healCacheKey(
    evidence.platform,
    evidence.screen,
    evidence.failedLocator,
    evidence.failedDescription,
  );
  const base = { evidence, cacheKey };

  if (settings.cacheTtlMs > 0 && !options.skipCache) {
    const cached = createHealCache(
      path.join(settings.dir, HEAL_CACHE_FILE),
      settings.cacheTtlMs,
    ).get(cacheKey);
    if (cached) return { ok: true, result: cached, source: "cache", ...base };
  }

  const backend = settings.backend;
  if (!backend) {
    return {
      ok: false,
      reason: "healer_error",
      message: "no healer backend configured",
      result: null,
      ...base,
    };
  }

  let result: HealResult;
  try {
    const usage = createUsageRecorder({ logFile: settings.usageLogFile });
    const reply = await usage.track(
      { operation: HEAL_USAGE_OPERATION, model: backend.model, phase: HEAL_USAGE_PHASE },
      () => backend.complete(buildHealRequest(evidence)),
      (r) => ({ input_units: r.usage?.input_units ?? 0, output_units: r.usage?.output_units ?? 0 }),
    );
    result = parseHealReply(reply.text);
  } catch (e) {
    return {
      ok: false,
      reason: "healer_error",
      message: (e as Error).message,
      result: null,
      ...base,
    };
  }

  if (isNoCandidate(result)) {
    return {
      ok: false,
      reason: "no_candidate",
      message: result.reasoning || "the healer found no plausible candidate",
      result,
      ...base,
    };
  }
  if (!isGrounded(result, evidence)) {
    return {
      ok: false,
      reason: "ungrounded",
      message: `proposed ${result.strategy} "${result.value}" does not fit this ${evidence.platform} screen snapshot`,
      result,
      ...base,
    };
  }
  return { ok: true, result, source: "ai", ...base };
}

/** Caches a proposal the runner layer has verified against the page. No-op when the TTL is 0. */
export function rememberHeal(
  cacheKey: string,
  result: HealResult,
  settings: ResolvedSelfHealingSettings = getSelfHealingSettings(),
): void {
  if (settings.cacheTtlMs <= 0) return;
  createHealCache(path.join(settings.dir, HEAL_CACHE_FILE), settings.cacheTtlMs).set(
    cacheKey,
    result,
  );
}

/** Appends an event to this repo's heal log (`<dir>/heal-log.jsonl`). Best effort. */
export function recordHealEvent(
  event: Omit<HealEvent, "ts">,
  settings: ResolvedSelfHealingSettings = getSelfHealingSettings(),
): void {
  appendHealEvent(path.join(settings.dir, HEAL_LOG_FILE), event);
}

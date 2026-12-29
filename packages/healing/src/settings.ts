/**
 * Per-repo self-healing settings. Healing is **off** until a repo calls `configureSelfHealing`,
 * and `heal` never runs in CI (decision A13, STATUS.md).
 *
 * @module @igs/mobile-healing
 */
import path from "node:path";

import { log } from "@igs/mobile-core/log";
import { defaultRedactor, type Redactor } from "./sanitize";
import type { HealerBackend, SelfHealingMode } from "./types";

/** Settings passed to {@link configureSelfHealing}. */
export interface SelfHealingSettings {
  /** `off`, `suggest` or `heal`. `IGS_SELF_HEALING_MODE` overrides it per run. */
  mode: SelfHealingMode;
  /** The AI backend. Required unless `mode` is `off`. */
  backend?: HealerBackend;
  /** Folder for the heal log, cache and screenshots. Default `.igs-healing` under the cwd. */
  dir?: string;
  /** How long a verified proposal is reused without a new AI call. Default 24 h; 0 disables. */
  cacheTtlMs?: number;
  /**
   * Masks more sensitive text before evidence leaves the machine (person or site names, record
   * ids). It adds to {@link defaultRedactor}, which always runs on its result and cannot be
   * switched off.
   */
  redact?: Redactor;
  /** Usage log for the AI calls. Default: the usage tracker's default log. */
  usageLogFile?: string;
}

/** Settings with every default applied. */
export interface ResolvedSelfHealingSettings {
  mode: SelfHealingMode;
  backend: HealerBackend | null;
  dir: string;
  cacheTtlMs: number;
  redact: Redactor;
  usageLogFile: string | undefined;
}

const MODES: readonly SelfHealingMode[] = ["off", "suggest", "heal"];
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

// Process-wide, like the UICommands settings: the CJS and ESM builds may both be loaded.
const SETTINGS_KEY = Symbol.for("@igs-mobile/core/selfHealingSettings");
const shared = globalThis as unknown as Record<symbol, ResolvedSelfHealingSettings | undefined>;

/**
 * Sets this repo's self-healing settings. Call once, before tests run (usually in the repo's
 * uiCommands re-export shim). Throws on an invalid mode, or a non-`off` mode without a backend.
 */
export function configureSelfHealing(settings: SelfHealingSettings): void {
  if (!MODES.includes(settings?.mode)) {
    throw new Error(
      `configureSelfHealing: mode must be one of ${MODES.join(", ")}, got ${String(settings?.mode)}`,
    );
  }
  const ttl = settings.cacheTtlMs ?? DEFAULT_TTL_MS;
  if (!Number.isFinite(ttl) || ttl < 0) {
    throw new Error(`configureSelfHealing: cacheTtlMs must be a number >= 0, got ${String(ttl)}`);
  }
  if (settings.mode !== "off" && !settings.backend) {
    throw new Error(`configureSelfHealing: mode "${settings.mode}" needs a backend`);
  }
  const custom = settings.redact;
  shared[SETTINGS_KEY] = {
    mode: settings.mode,
    backend: settings.backend ?? null,
    dir: path.resolve(settings.dir ?? ".igs-healing"),
    cacheTtlMs: ttl,
    // The repo's own masking sees the raw text; the default masking then runs on its result.
    redact: custom ? (text) => defaultRedactor(custom(text)) : defaultRedactor,
    usageLogFile: settings.usageLogFile,
  };
}

/** The configured settings, or the `off` defaults when `configureSelfHealing` was never called. */
export function getSelfHealingSettings(): ResolvedSelfHealingSettings {
  return (
    shared[SETTINGS_KEY] ?? {
      mode: "off",
      backend: null,
      dir: path.resolve(".igs-healing"),
      cacheTtlMs: DEFAULT_TTL_MS,
      redact: defaultRedactor,
      usageLogFile: undefined,
    }
  );
}

/** Clears the settings (healing off). For tests. */
export function resetSelfHealing(): void {
  delete shared[SETTINGS_KEY];
}

/**
 * True when running in CI: `CI` is set (GitHub Actions and most CI), `CODEBUILD_BUILD_ID` (AWS
 * CodeBuild) or `DEVICEFARM_TEST_PACKAGE_PATH` (the AWS Device Farm test host, where the mobile
 * suites really run and neither of the others is set).
 */
export function isCI(env: NodeJS.ProcessEnv = process.env): boolean {
  const ci = (env.CI ?? "").toLowerCase();
  return (
    (ci !== "" && ci !== "false" && ci !== "0") ||
    !!env.CODEBUILD_BUILD_ID ||
    !!env.DEVICEFARM_TEST_PACKAGE_PATH
  );
}

let warnedHealInCi = false;

/**
 * The mode that actually applies to this run: `IGS_SELF_HEALING_MODE` if set (must be valid),
 * else the configured mode — then `heal` is downgraded to `suggest` in CI, so a healed test can
 * never pass in CI. A mode other than `off` without a backend is `off`.
 */
export function effectiveHealingMode(
  settings: ResolvedSelfHealingSettings = getSelfHealingSettings(),
  env: NodeJS.ProcessEnv = process.env,
): SelfHealingMode {
  const override = env.IGS_SELF_HEALING_MODE;
  if (override !== undefined && override !== "" && !MODES.includes(override as SelfHealingMode)) {
    throw new Error(`IGS_SELF_HEALING_MODE must be one of ${MODES.join(", ")}, got "${override}"`);
  }
  let mode = (override || settings.mode) as SelfHealingMode;
  if (mode !== "off" && !settings.backend) return "off";
  if (mode === "heal" && isCI(env)) {
    if (!warnedHealInCi) {
      log.warn('Self-healing: mode "heal" is not allowed in CI — running as "suggest"');
      warnedHealInCi = true;
    }
    mode = "suggest";
  }
  return mode;
}

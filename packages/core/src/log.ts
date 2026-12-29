/**
 * Logging Utilities
 *
 * Provides consistent logging across the automation framework. Each line carries a timestamp, the
 * level and, when the test runner layer gives one, the context (worker and test ID):
 * `[2026-12-14T05:37:00.000Z] [INFO] [w2 PROJ-16-TC05] message {"meta":"…"}`.
 *
 * - The level (`LOG_LEVEL`: debug, info, warn, error; default info) is read at every call, so a
 *   value set after this module loaded counts; an unknown value means info.
 * - Secrets are masked before a line is written: values under keys that name a password, passcode,
 *   secret, token, OTP, PIN, API key, authorization or cookie, and in any text a Bearer token, a
 *   JWT or a `password=…` pair. A safety net, not a licence: never log a secret.
 * - An Error passed as `meta` is written as its name and message (JSON alone would print `{}`).
 *
 * Runner-neutral (AGENTS.md rule 3): the context comes from {@link setLogContextProvider}, which
 * the test runner's package calls (the Playwright package gives the worker and the test's MTC-ID).
 *
 * @module @igs/mobile-core/log
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

/**
 * The minimum level now: `LOG_LEVEL` (case-insensitive), else info. Read at every call (CW-013),
 * so a fixture or a script may set it after this module loaded.
 */
export function currentLogLevel(): LogLevel {
  const value = process.env.LOG_LEVEL?.trim().toLowerCase();
  return value && value in LOG_LEVEL_PRIORITY ? (value as LogLevel) : "info";
}

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVEL_PRIORITY[level] >= LOG_LEVEL_PRIORITY[currentLogLevel()];
}

/** Returns the context of the line being written (e.g. `w2 PROJ-16-TC05`), or undefined. */
export type LogContextProvider = () => string | undefined;

// Kept on a process-wide key, not a module variable: the CJS build bundles each entry point
// separately and a process may load both builds — every copy must see the one provider.
const CONTEXT_KEY = Symbol.for("@igs/qa-core/logContextProvider");
const sharedState = globalThis as unknown as Record<symbol, LogContextProvider | undefined>;

/**
 * Sets (or, with undefined, clears) where log lines get their context. Called by the test runner's
 * package; a repo rarely needs it. A provider that throws gives no context, never a lost line.
 * @param provider - returns the context for the line being written, or undefined for none
 */
export function setLogContextProvider(provider: LogContextProvider | undefined): void {
  sharedState[CONTEXT_KEY] = provider;
}

function contextOf(): string {
  try {
    return sharedState[CONTEXT_KEY]?.()?.trim() ?? "";
  } catch {
    return "";
  }
}

/** What a masked value is written as. */
export const LOG_MASK = "••••••";

const SECRET_KEY =
  /pass(?:word|code|phrase)|secret|token|\botp\b|\bpin\b|api[\s_-]?key|authori[sz]ation|cookie/i;
const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const SECRET_PAIR =
  /\b(pass(?:word|code|phrase)?|secret|token|api[_-]?key)(\s*["']?\s*[:=]\s*["']?)([^\s"',&;}]+)/gi;

/**
 * Masks the secrets a text may carry: a Bearer token, a JWT and a `password=…` style pair.
 * @param text - any text about to be logged
 * @returns the text with each secret replaced by {@link LOG_MASK}
 */
export function maskSecrets(text: string): string {
  return text
    .replace(BEARER, `$1 ${LOG_MASK}`)
    .replace(JWT, LOG_MASK)
    .replace(SECRET_PAIR, `$1$2${LOG_MASK}`);
}

function maskValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === "string") return maskSecrets(value);
  if (value instanceof Error) {
    return { name: value.name, message: maskSecrets(value.message) };
  }
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value) || depth > 8) return "[…]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => maskValue(v, seen, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] =
      SECRET_KEY.test(key) && v !== undefined && v !== null && v !== ""
        ? LOG_MASK
        : maskValue(v, seen, depth + 1);
  }
  return out;
}

function formatMessage(level: LogLevel, message: string, meta?: unknown): string {
  const timestamp = new Date().toISOString();
  const context = contextOf();
  const where = context ? ` [${context}]` : "";
  let metaStr = "";
  if (meta !== undefined && meta !== "") {
    try {
      metaStr = ` ${JSON.stringify(maskValue(meta, new WeakSet(), 0))}`;
    } catch {
      metaStr = " [meta not serialisable]";
    }
  }
  return `[${timestamp}] [${level.toUpperCase()}]${where} ${maskSecrets(message)}${metaStr}`;
}

/**
 * Unified logging interface for the automation framework.
 *
 * Use it for diagnostics (generated IDs, error context, what a Business Function or utility
 * decided); the test's story is its `test.step` names (master prompt R22). Never in a Page Object.
 *
 * @example
 * ```typescript
 * import { log } from '@igs/mobile-core/log';
 *
 * log.info('Participant created', { subjectId });
 * log.debug('Clicking button', { selector: '#submit' });
 * log.warn('Element not found, using fallback');
 * log.error('Save failed', error);
 * ```
 */
export const log = {
  debug: (message: string, meta?: unknown): void => {
    if (shouldLog("debug")) {
      console.log(formatMessage("debug", message, meta));
    }
  },

  info: (message: string, meta?: unknown): void => {
    if (shouldLog("info")) {
      console.log(formatMessage("info", message, meta));
    }
  },

  warn: (message: string, meta?: unknown): void => {
    if (shouldLog("warn")) {
      console.warn(formatMessage("warn", message, meta));
    }
  },

  error: (message: string, meta?: unknown): void => {
    if (shouldLog("error")) {
      console.error(formatMessage("error", message, meta));
    }
  },

  /**
   * Log a step in the test workflow: an info line with the step name between `==========`, so it
   * stands out in the output. Like every line it has the time, level and context, and it is
   * hidden when `LOG_LEVEL` is warn or error (IGS review AR-165, AR165-023).
   */
  step: (stepName: string): void => {
    if (shouldLog("info")) {
      console.log(formatMessage("info", `${"=".repeat(10)} ${stepName} ${"=".repeat(10)}`));
    }
  },

  /**
   * Log a success message with checkmark.
   */
  success: (message: string): void => {
    if (shouldLog("info")) {
      console.log(formatMessage("info", `✓ ${message}`));
    }
  },
};

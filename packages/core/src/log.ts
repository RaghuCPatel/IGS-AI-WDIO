/**
 * Logging Utilities
 *
 * Provides consistent logging across the automation framework.
 * Logs are formatted with timestamps and log levels for easy parsing.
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

// Default minimum log level (can be overridden via environment variable)
const MIN_LOG_LEVEL: LogLevel = (process.env.LOG_LEVEL as LogLevel) || "info";

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVEL_PRIORITY[level] >= LOG_LEVEL_PRIORITY[MIN_LOG_LEVEL];
}

function formatMessage(level: LogLevel, message: string, meta?: unknown): string {
  const timestamp = new Date().toISOString();
  const metaStr = meta !== undefined && meta !== "" ? ` ${JSON.stringify(meta)}` : "";
  return `[${timestamp}] [${level.toUpperCase()}] ${message}${metaStr}`;
}

/** @deprecated Use log.info() instead */
export function logInfo(message: string, meta?: unknown): void {
  if (shouldLog("info")) {
    console.log(formatMessage("info", message, meta));
  }
}

/** @deprecated Use log.warn() instead */
export function logWarn(message: string, meta?: unknown): void {
  if (shouldLog("warn")) {
    console.warn(formatMessage("warn", message, meta));
  }
}

/** @deprecated Use log.error() instead */
export function logError(message: string, meta?: unknown): void {
  if (shouldLog("error")) {
    console.error(formatMessage("error", message, meta));
  }
}

/**
 * Unified logging interface for the automation framework.
 *
 * @example
 * ```typescript
 * import { log } from '@igs/mobile-core/log';
 *
 * log.info('Test started');
 * log.debug('Clicking button', { selector: '#submit' });
 * log.warn('Element not found, using fallback');
 * log.error('Test failed', error);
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
   * Log a step in the test workflow.
   * Formatted for easy visual identification in test output.
   */
  step: (stepName: string): void => {
    console.log(`\n${"=".repeat(10)} ${stepName} ${"=".repeat(10)}`);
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

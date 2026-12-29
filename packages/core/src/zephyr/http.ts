/**
 * Timeout, retry and error-bounding rules for the Zephyr client (enterprise readiness review
 * MOB-P2-06). Zephyr Scale rate-limits with 429, and the client runs at the end of a test run,
 * so a hung or refused call must neither stall the pipeline nor flood its log.
 *
 * @module
 */

/** The default per-try timeout, in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** The default number of retries after the first try. */
export const DEFAULT_RETRIES = 2;

/** The longest wait between tries, whatever `Retry-After` asks for. */
const MAX_WAIT_MS = 30_000;

/** The longest response body quoted in an error. */
const MAX_BODY_CHARS = 500;

/** Statuses that mean "briefly unavailable": retried for GET and PUT, which are safe to repeat. */
const TRANSIENT = new Set([429, 502, 503, 504]);

/**
 * Whether a call may be tried again. A POST creates something, so it is repeated only on 429
 * (refused before it was processed); after a gateway error or a timeout it may have succeeded.
 *
 * @param method - the HTTP method
 * @param status - the response status, or undefined when there was no response
 */
export function isRetryable(method: string, status: number | undefined): boolean {
  if (method === "POST") return status === 429;
  return status === undefined || TRANSIENT.has(status);
}

/**
 * The wait before the next try: the response's `Retry-After` (seconds or an HTTP date) when it
 * has one, else exponential back-off with jitter; never more than 30 seconds.
 *
 * @param attempt - the try that just failed, from 0
 * @param retryAfter - the `Retry-After` header, if any
 */
export function retryDelayMs(attempt: number, retryAfter?: string | null): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(ms) && ms >= 0) return Math.min(ms, MAX_WAIT_MS);
  }
  return Math.min(1000 * 2 ** attempt + Math.floor(Math.random() * 250), MAX_WAIT_MS);
}

/** A response body cut to a readable length, so an error cannot flood the log or the report. */
export function boundedBody(text: string): string {
  if (text.length <= MAX_BODY_CHARS) return text;
  return `${text.slice(0, MAX_BODY_CHARS)}… (${text.length - MAX_BODY_CHARS} more characters)`;
}

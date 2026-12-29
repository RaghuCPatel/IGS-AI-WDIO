// HTTP helpers for the tooling scripts that call an outside service (the Jira fetch): a timeout
// on every request, a few retries with back-off for a GET that meets a transient failure, and
// error bodies cut to a readable length. Enterprise readiness review MOB-P2-06.

/** The default per-request timeout, in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** The default number of retries after the first try (so at most 3 tries). */
export const DEFAULT_RETRIES = 2;

/** HTTP statuses worth retrying: rate limited, or a gateway / service that is briefly down. */
const RETRY_STATUSES = new Set([429, 502, 503, 504]);

/** The longest wait between tries, in milliseconds, whatever `Retry-After` asks for. */
const MAX_WAIT_MS = 30_000;

/**
 * Reads a timeout in milliseconds from an environment value, or returns the default.
 * @param {string | undefined} value - e.g. `process.env.JIRA_TIMEOUT_MS`
 * @param {number} [fallback] - used when the value is missing or not a positive number
 * @returns {number} the timeout in milliseconds
 */
export function timeoutFromEnv(value, fallback = DEFAULT_TIMEOUT_MS) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Cuts a text to at most `max` characters, marking the cut, so a large error page does not
 * flood the log.
 * @param {string} text - e.g. a response body
 * @param {number} [max] - the most characters kept
 * @returns {string} the text, or its first `max` characters followed by a note of how much was cut
 */
export function truncate(text, max = 500) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}… (${text.length - max} more characters)`;
}

/**
 * The wait before the next try: the response's `Retry-After` (seconds or an HTTP date) when it
 * has one, else exponential back-off with jitter; never more than 30 seconds.
 * @param {number} attempt - the try that just failed, from 0
 * @param {Response | undefined} response - the failed response, if there was one
 * @param {() => number} random - a number in [0, 1), for the jitter
 * @returns {number} the wait in milliseconds
 */
export function retryDelayMs(attempt, response, random = Math.random) {
  const header = response?.headers?.get?.("retry-after");
  if (header) {
    const seconds = Number(header);
    const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
    if (Number.isFinite(ms) && ms >= 0) return Math.min(ms, MAX_WAIT_MS);
  }
  const base = 1000 * 2 ** attempt;
  return Math.min(base + Math.floor(random() * 250), MAX_WAIT_MS);
}

/**
 * `fetch` with a timeout on every try and, for a GET, retries on a transient failure: status 429,
 * 502, 503 or 504, a timeout or a network error. Any other response (including other errors such
 * as 401 or 404) is returned as it is, for the caller to handle.
 * @param {string} url - the request URL
 * @param {RequestInit} [init] - the request options (`signal` is set here)
 * @param {object} [options] - the settings below
 * @param {number} [options.timeoutMs] - per-try timeout (default 30 000)
 * @param {number} [options.retries] - retries after the first try, GET only (default 2)
 * @param {typeof fetch} [options.fetchImpl] - the fetch to call (tests pass a fake)
 * @param {(ms: number) => Promise<void>} [options.sleep] - the wait between tries (tests pass a fake)
 * @param {() => number} [options.random] - the jitter source (tests pass a fixed one)
 * @returns {Promise<Response>} the last response
 * @throws {Error} when every try timed out or failed on the network; the message names the URL's
 *   host and the timeout
 */
export async function fetchWithRetry(url, init = {}, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    fetchImpl = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random = Math.random,
  } = options;
  const method = (init.method ?? "GET").toUpperCase();
  const tries = method === "GET" ? retries + 1 : 1;
  const host = safeHost(url);
  let lastError;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      lastError =
        error?.name === "TimeoutError" || error?.name === "AbortError"
          ? new Error(`Request to ${host} timed out after ${timeoutMs} ms`)
          : new Error(`Request to ${host} failed: ${error?.message ?? String(error)}`);
      if (attempt < tries - 1) await sleep(retryDelayMs(attempt, undefined, random));
      continue;
    }
    if (!RETRY_STATUSES.has(response.status) || attempt === tries - 1) return response;
    await sleep(retryDelayMs(attempt, response, random));
  }
  throw lastError;
}

/**
 * The host of a URL for messages (no path or query, which may carry identifiers).
 * @param {string} url - the request URL
 * @returns {string} the host, or "the server" when the URL cannot be parsed
 */
function safeHost(url) {
  try {
    return new URL(url).host;
  } catch {
    return "the server";
  }
}

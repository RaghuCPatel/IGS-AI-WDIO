// Bounded polling for business functions:
// re-read server state until it is ready or the time limit is spent, and hand the last read back.
// Never throws on a timeout: the business function reports it in its output and the test asserts
// it (the layer rule).
import { APP_WAITS } from "../config/waits.js";

/**
 * How long the back end may take to learn of something the test setup just created or granted:
 * up to 3 minutes (`APP_WAITS.backendSync`), read every 10 s.
 */
export const BACKEND_SYNC_POLL = { timeoutMs: APP_WAITS.backendSync, intervalMs: 10_000 } as const;

/** Limits of one polling run. */
export type PollUntilOptions = {
  /** The whole time allowed, first read included. */
  timeoutMs: number;
  /** The wait between two reads (cut short so the run never outlasts `timeoutMs`). */
  intervalMs: number;
};

/** The outcome of a polling run. */
export type PollUntilResult<T> = {
  /** The last value read: the ready one, or the last one before the time ran out. */
  value: T;
  /** True when `isReady` accepted `value`. */
  ready: boolean;
  /** How many reads were made. */
  reads: number;
  /** Time from the first read to the end, in milliseconds. */
  elapsedMs: number;
};

/**
 * Reads a value until `isReady` accepts it or `timeoutMs` is spent, waiting `intervalMs` between
 * reads. There is no wait after the last read, and the wait before a read is cut to the time left,
 * so a run takes at most about `timeoutMs` plus one read.
 * @author IGS
 * @created 2026-12-16
 * @param read - reads the current value (usually an operation call)
 * @param isReady - true once the value is the one waited for
 * @param options - the time limit and the wait between reads
 * @returns the last value read, whether it was ready, the number of reads and the time taken
 */
export async function pollUntil<T>(
  read: () => Promise<T>,
  isReady: (value: T) => boolean,
  options: PollUntilOptions,
): Promise<PollUntilResult<T>> {
  const start = Date.now();
  let reads = 0;
  for (;;) {
    const value = await read();
    reads++;
    if (isReady(value)) {
      return { value, ready: true, reads, elapsedMs: Date.now() - start };
    }
    const left = options.timeoutMs - (Date.now() - start);
    if (left <= 0) {
      return { value, ready: false, reads, elapsedMs: Date.now() - start };
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(options.intervalMs, left)));
  }
}

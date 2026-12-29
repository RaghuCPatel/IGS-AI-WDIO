/**
 * The run's limits, one table for every config (IGS review AR-165, AR165-019): `wdio.conf.ts`
 * (local and BrowserStack) and `wdio.devicefarm.conf.ts` read the same values, so a test cannot
 * pass on one and time out on the other because of its config.
 *
 * - `test` 600 s: one mocha test, app restart and sync included.
 * - `waitfor` 30 s: WebdriverIO's `waitforTimeout`, the limit of a wait given no timeout of its own
 *   (was 10 s local, 30 s Device Farm; the longer one, so no wait that passed on either gets less).
 * - `connectionRetry` 120 s: a WebdriverIO request to Appium.
 * - `retries` 1: a failed test runs once more (AR165-033). A pass on the retry is reported as
 *   flaky, not as a pass (`npm run report:analyze`); each retry starts from `beforeEach` (the app
 *   reset). A spec that must not run twice opts out
 *   (`this.retries(0)`).
 * - `waitTimeouts`: the shared wait tiers (`utilities/config/waits.ts`); set a tier here for a slower
 *   device, e.g. `{ long: 45_000 }`. Empty = the defaults.
 *
 * @author IGS
 * @created 2026-12-15
 */
import type { WaitTier } from "@igs/mobile-core/timeouts";

export const RUN_TIMEOUTS = Object.freeze({
  test: 600_000,
  waitfor: 30_000,
  connectionRetry: 120_000,
  retries: 1,
  waitTimeouts: Object.freeze({}) as Readonly<Partial<Record<WaitTier, number>>>,
});

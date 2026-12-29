/**
 * Named wait limits (IGS framework review CW-012). The UI and assert commands of
 * `@igs/mobile-playwright` take their default wait from a tier here instead of a number of
 * their own, so a consumer can change a tier once (for example a slower environment) instead of
 * passing a timeout to every call. A timeout passed to a call still wins.
 *
 * Runner-neutral: no test runner is imported. The values live on `globalThis`, so the CommonJS and
 * ESM builds of this package, if both are loaded, share one setting.
 *
 * The defaults are the values the commands used before the tiers existed, so nothing changes for a
 * consumer that does not configure them.
 */

/** The wait tiers, shortest first. */
export type WaitTier = "short" | "standard" | "extended" | "slow" | "long";

/** Every tier's limit, in milliseconds. */
export type WaitTimeouts = Readonly<Record<WaitTier, number>>;

/**
 * The default limits: `short` 5 s (a quick re-check), `standard` 10 s (an element to appear or
 * change; most commands), `extended` 15 s (page loads, autocomplete lists), `slow` 20 s, `long` 30 s
 * (a field value to settle, a download or popup to start, a loading spinner to go).
 */
export const DEFAULT_WAIT_TIMEOUTS: WaitTimeouts = Object.freeze({
  short: 5_000,
  standard: 10_000,
  extended: 15_000,
  slow: 20_000,
  long: 30_000,
});

const STORE = Symbol.for("@igs/mobile-core/waitTimeouts");
type Store = { [STORE]?: WaitTimeouts };

/**
 * Sets the wait limits for this process. Tiers not given keep their default; each call starts from
 * the defaults, so calling it twice does not stack. Call it once, where the run is configured
 * (`createPlaywrightConfig({ waitTimeouts })` does it for a Playwright run, in every worker).
 * @author IGS
 * @created 2026-12-11
 * @param overrides - the tiers to change, in milliseconds (positive whole numbers)
 * @returns the limits now in force
 * @throws when a value is not a positive whole number or a tier name is unknown
 */
export function configureWaitTimeouts(
  overrides: Partial<Record<WaitTier, number>> = {},
): WaitTimeouts {
  for (const [tier, value] of Object.entries(overrides)) {
    if (!(tier in DEFAULT_WAIT_TIMEOUTS)) {
      throw new Error(
        `Unknown wait tier "${tier}" (tiers: ${Object.keys(DEFAULT_WAIT_TIMEOUTS).join(", ")})`,
      );
    }
    if (value !== undefined && (!Number.isInteger(value) || value <= 0)) {
      throw new Error(
        `Wait tier "${tier}" must be a positive whole number of ms, got ${String(value)}`,
      );
    }
  }
  const next: WaitTimeouts = Object.freeze({
    ...DEFAULT_WAIT_TIMEOUTS,
    ...stripUndefined(overrides),
  });
  (globalThis as Store)[STORE] = next;
  return next;
}

/**
 * The limits in force: the configured ones, or the defaults.
 * @author IGS
 * @created 2026-12-11
 * @returns every tier's limit in milliseconds
 */
export function waitTimeouts(): WaitTimeouts {
  return (globalThis as Store)[STORE] ?? DEFAULT_WAIT_TIMEOUTS;
}

/**
 * One tier's limit in force, in milliseconds.
 * @author IGS
 * @created 2026-12-11
 * @param tier - the tier
 * @returns the limit in milliseconds
 */
export function waitTimeout(tier: WaitTier): number {
  return waitTimeouts()[tier];
}

function stripUndefined(
  values: Partial<Record<WaitTier, number>>,
): Partial<Record<WaitTier, number>> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
}

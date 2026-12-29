/**
 * Every wait in this repo, by name (IGS review AR-165, AR165-018). A Business Function or Page
 * Object never writes a wait as a number of milliseconds: it uses a shared tier
 * (`waitTimeout("standard")`), one of this app's longer waits (`APP_WAITS.dataDownload`) or a short
 * look (`PROBE.brief`). `npm run check:waits` (scripts/check-waits.mjs, a PR check) fails on a
 * number.
 *
 * Shared tiers (`@igs/mobile-core/timeouts`): `short` 5 s, `standard` 10 s, `extended`
 * 15 s, `slow` 20 s, `long` 30 s. A slower device changes a tier once, in `config/runTimeouts.ts`.
 * A timeout passed to a call still wins.
 *
 * @author IGS
 * @created 2026-12-15
 */
import { waitTimeout, type WaitTier } from "@igs/mobile-core/timeouts";

export { waitTimeout, type WaitTier };

/** This app's waits longer than the shared tiers, in milliseconds, named by what they wait for. */
export const APP_WAITS: Readonly<
  Record<"startScreen" | "dataDownload" | "signOut" | "apiSignIn" | "backendSync", number>
> = Object.freeze({
  /** The first screen after a launch, a start-up sync included. */
  startScreen: 180_000,
  /** The first screen after sign-in, when the user's data downloads first. */
  dataDownload: 180_000,
  /** The sign-in screen after a log out. */
  signOut: 60_000,
  /** An API user's token, before the run. */
  apiSignIn: 60_000,
  /** The back end to list something the test setup just created or granted. */
  backendSync: 180_000,
});

/** Short looks, in milliseconds: is it there right now? Mostly used to prove something is absent. */
export const PROBE: Readonly<Record<"instant" | "quick" | "brief", number>> = Object.freeze({
  instant: 1_000,
  quick: 2_000,
  brief: 3_000,
});

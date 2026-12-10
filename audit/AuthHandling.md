# Auth Handling — session/token strategy (backs check C5)

**Status: pending your team's WDIO session-persistence decision.** This file is linked from `audit/CodeReviewSkill.md` §3 (C5) and `audit/README.md`, both of which already describe C5 as blocked on this decision — this doc previously didn't exist, leaving both as dangling links. It exists now to hold the reasoning and the candidate options, not to pick one; picking one is a team call, not something to guess silently (`tech-stack.md` §3 marks the auth/session boundary as Tier 1).

## Why this needs its own decision (unlike the Playwright side)

The Playwright-side `AuthHandling.md` this was ported from could take the mechanism as given: Playwright has a native `storageState` API — log in once in an `auth.setup.ts` project, save cookies/localStorage to a `.auth/*.json` file, and every subsequent test loads that file into a fresh browser context. Fast, built-in, one well-known pattern.

**WebdriverIO/Appium has no equivalent.** There is no native "save the app's session to a file and restore it" API for a mobile app under Appium the way there is for a browser under Playwright. Whatever mechanism this team picks has to be built, not just configured — which is why this is a real design decision, not a mechanical one-line swap like the rest of this repo's WDIO port.

## Candidate mechanisms (from `tech-stack.md` §3/§9 — not yet chosen)

| Option                                                       | How it would work                                                                                                                                                                                                                                                                          | Open questions                                                                                                                                                                                               |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Re-login per spec**                                        | Every spec's `beforeEach`/precondition step logs in fresh via the app's real login flow (pattern TBD until the first real app is added — see `apps/README.md`)                                                                                                                             | Simplest to build, but slow at scale, and re-exercises the login flow in every spec regardless of what's under test — the opposite of C5.1's "a test never logs in unless login is the behaviour under test" |
| **Cookie/localStorage-equivalent snapshot**                  | A custom login helper runs once, captures whatever local state represents "logged in" for this app (likely a stored token or PIN-unlock state, not literally cookies for a native app), and later specs restore it via `browser.setCookies()`/an app-storage write, if the app exposes one | Needs to confirm what "logged in" actually persists to on-device for this app (secure storage? a token in app state?) — that's product knowledge, not a WDIO API question                                    |
| **Session-cache service** (e.g. `wdio-shared-store-service`) | A shared in-memory/on-disk store keyed by role, populated once per run, read by every spec needing that role                                                                                                                                                                               | Adds a new dependency; only helps within one `wdio` run, doesn't solve cross-run caching the way a saved-to-disk `storageState` file does                                                                    |

None of these is recommended over another here — that's the team decision this file is waiting on, tracked as the 🔴 priority-1 open item in `tech-stack.md` §9.

## What each C5 rule needs once a mechanism is chosen

Per `audit/CodeReviewSkill.md` §3, C5.2 needs "your team's chosen equivalent named here" (the session-setup hook + cache mechanism), C5.3 needs "the pattern" for role-switching confirmed, and C5.5 needs the actual on-disk session-state path filled into `SESSION_STATE_GLOB` in `audit/scripts/automation-review.sh` (currently deliberately left blank — see that script's own header comment — so the check runs as a visible "SKIPPED," not a silent false-clean). Update this file and those two once the decision lands; until then, C5 stays the one check category in the catalog that's genuinely undecided rather than merely unported.

## What's framework-agnostic and already true regardless of the mechanism

- **C5.1** (a test never logs in unless login is the behavior under test) and **C5.4** (session expiry healed via a shared helper, not retried/padded) don't depend on which mechanism gets chosen — they're about _how specs consume_ a session, not how the session is stored.
- **C5.6** (one shared, centralized session helper, not a per-app fork) applies to whichever mechanism is picked.
- Whatever gets built should be Tier 1 work per `tech-stack.md` §3 — it's shared machinery every future app's specs will depend on, not per-feature test authoring.

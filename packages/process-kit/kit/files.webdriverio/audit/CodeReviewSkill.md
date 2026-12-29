# Automation Code-Review Skill

**A portable, tool-agnostic review playbook for the WebdriverIO automation framework.**

Use it to review the **whole workspace** or **only the files changed** in a branch/PR. It encodes a consistent set of review categories in WebdriverIO + Mocha syntax, so reviews are consistent regardless of who — or what — runs them.

> **Works without any AI.** Three ways to run it:
>
> 1. **A human reviewer** follows the checklist in §4 and the report format in §5.
> 2. **Any AI assistant** (Claude, Copilot Chat, Cursor, etc.) is given this file as the review instruction.
> 3. **The deterministic gate** [`scripts/automation-review.sh`](scripts/automation-review.sh) runs pure `git` + `grep` — no AI, no network — and is what the pre-commit / CI hook calls.
>
> The script catches the mechanical violations (the MUST-FIX gate). The human/AI pass adds the judgment checks (assertion _meaning_, test _intent_, isolation) that grep cannot see. **Both are part of the skill; neither replaces the other.**

**Source of truth for the "why" behind every rule:** see [test-data-strategy.md](test-data-strategy.md) and [AuthHandling.md](AuthHandling.md) for the framework-agnostic reasoning behind the data-strategy and auth-handling checks.

---

## 1. Scope & Modes

| Mode                  | Target                                 | When                                             |
| --------------------- | -------------------------------------- | ------------------------------------------------ |
| **Changed** (default) | Files staged / changed vs. base branch | Pre-commit, pre-push, PR review                  |
| **Full**              | Entire `apps/**` + `[[utilitiesDir]]/**`      | Periodic audit, onboarding a new app, baselining |

Get the file list:

```bash
# changed: staged; else working-tree changes plus new untracked files; else the branch diff vs
# $REVIEW_BASE, or the remote default branch (origin/HEAD, then origin/master / origin/main).
# No base at all → the script exits 2 rather than pass on nothing.
git diff --cached --name-only --diff-filter=ACMR
git diff --name-only --diff-filter=ACMR; git ls-files --others --exclude-standard
git diff --name-only --diff-filter=ACMR "${REVIEW_BASE:-origin/HEAD}"...HEAD
```

Review only `*.ts` and `*.json` under `apps/**` and `[[utilitiesDir]]/**`. Skip `node_modules/`, generated reports, session-state files (⚠ confirm the exact path once your team's WDIO auth approach is decided — see `tech-stack.md` §3/§9), and `Reference/`.

---

## 2. Severity → Gate mapping

| Severity                     | Gate action                   | Meaning                                                                                       |
| ---------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------- |
| 🔴 **Critical / MUST FIX**   | **Blocks commit/PR**          | Breaks the trustworthiness of the suite or leaks secrets. Never merge.                        |
| 🟠 **High / SHOULD FIX**     | **Script warns; review blocks on new code** | Real defect risk or flakiness; required for changed files, tolerated in legacy until touched. |
| 🟡 **Medium / NICE TO HAVE** | Advisory                      | Maintainability / consistency; fix on touch.                                                  |
| 🟢 **Low / Info**            | Note                          | Style; batch later.                                                                           |

**Golden gate rule:** _new or changed_ code must be clean at MUST-FIX **and** SHOULD-FIX. Legacy is graded MUST-FIX only until it is edited (then it must come up to standard — "fix on touch"). The script enforces the MUST-FIX half (it exits 1); the SHOULD-FIX half is enforced by the reviewer (`igs-review-test-scripts` / `igs-pr-review`), who treats a 🟠 hit on a changed file as a required fix.

---

## 3. The Check Catalog

Each check lists a **grep signal** (for the deterministic pass). `⛔`=block, `⚠️`=warn, `ℹ️`=advise.

### C1 — Assertion Integrity ⛔

The single most important category. The suite must assert on the **product**, not on its own bookkeeping.

| #    | Rule                                                        | Signal                                                                                                                                                                                                                                                                                                                     | Gate |
| ---- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| C1.1 | No assertion on a self-reported success flag                | `String\([a-zA-Z]*[Rr]esult\.success\)` (a stringified `String(count)` as the expected value is legitimate, so it isn't a signal)                                                                                                                                                                                           | ⛔   |
| C1.2 | No tautological assertion (constant vs constant)            | `assertTextEqualsDirectly\(\s*"true"\s*,\s*"true"` ; `expect\("true"\)\.toBe\("true"\)`                                                                                                                                                                                                                                    | ⛔   |
| C1.3 | Every changed **test** has ≥1 assertion                     | spec has `\bit(` but no `expect(` on an element/`browser` **and** no `assertCommands` wrapper call (any `assert*(` / `softAssert*(` — the convention Master Prompt §9 recommends over raw `expect()`). A heuristic (an assertion can live in a shared helper), so the script warns; the reviewer decides                     | ⚠️   |
| C1.4 | Prefer web-first matchers over pre-resolved string compares | `expect(await .*\.getText\(\))` / `.getValue\(\)\)` used where an element matcher fits                                                                                                                                                                                                                                     | ⚠️   |
| C1.5 | Assertions live in tests, not page objects                  | `expect(` inside `pageObjects/`                                                                                                                                                                                                                                                                                            | ⚠️   |
| C1.6 | No committed self-healing `heal` mode: a healed test passes on a locator the page object doesn't have (decision A13). Commit `off` until the team's security approval for self-healing is recorded, then `suggest`; `heal` is a local-only override | `mode:\s*["']heal["']` in `.ts` ; `IGS_SELF_HEALING_MODE[:=]\s*heal` in changed CI/config files (`*.yml`, `.env*`, `Dockerfile`, `buildspec*`) | ⛔ |
| C1.7 | No empty-string fallback in a spec: if the data file loses an expected value, the test compares against `""` and can pass falsely. Narrow the value and throw when it is missing | `?? ""` / `\|\| ""` (any empty string literal) in `*.spec.ts` | ⚠️ |
| C1.8 | A "not shown / disabled / empty / count 0" assertion first proves the container rendered other items — an unrendered list passes it vacuously | judgment (no reliable grep) | ⚠️ (manual) |
| C1.9 | A save is proved by the save's own answer (a field the save writes, its confirmation); persistence only by a real reload or app relaunch. Re-applying an unchanged filter or action may not refetch, so that "re-read" is the same screen | judgment | ⚠️ (manual) |
| C1.10 | A BF output field that a spec asserts is read from the screen after the action, never a literal `true`/`false` set because the code got that far (`dialogClosed: true` after a wait for the dialog to close always reads true when reached: a tautology). A literal is fine on a branch decided by a real read, or in a request payload | judgment (no reliable grep: a literal in an output object is legitimate on a branch decided by a read, and a trial grep hit mostly such cases) | ⚠️ (manual) |
### C2 — Failure Semantics ⛔

Failures must **throw**, so WebdriverIO/Mocha fails the test with a stack trace and Allure evidence. Never swallow into a boolean.

| #    | Rule                                                   | Signal                                                                                                                                                       | Gate        |
| ---- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| C2.1 | No `catch { … return false }` swallow                  | `return false` inside a `catch { … }` block (followed across lines by brace counting; each hit is file:line). WebdriverIO throws on a missing element, a non-interactable one or a timeout — the catch turns that into a quiet boolean. A sanctioned exception carries `audit-allow: C2.1 — <reason>` on the `return false` line. A catch block that also throws is not counted (returning `false` for one expected timeout and rethrowing the rest is not a swallow). The short forms `.catch(() => false)` and `.catch(() => { return false; })` count too, also over several lines; use `genericIsDisplayedWithin`. `//` and `/* */` comments are ignored; strings are not parsed. Known limits: a `{`, `}` or `throw` inside a string, or `//` in a string (a URL), can skew the block — confirm by reading | ⛔          |
| C2.2 | No `{ success: false }` verdict returns from workflows | `success:\s*false` in `businessFunction/`                                                                                                                    | ⛔          |
| C2.3 | Methods return **data**, not `boolean` verdicts        | `: Promise<boolean>` on `verify*/is*/check*/validate*` methods that also act (visibility-gate reads are the sanctioned exception — see Master Prompt §7.2.1) | ⚠️          |
| C2.4 | Never "upgrade" a failed verification to success       | comment/logic that bypasses a failed check                                                                                                                   | ⚠️ (manual) |

### C3 — Layer Integrity ⛔

`Tests → Business Functions → Page Objects → Utilities`. Never skip.

| #    | Rule                                                                              | Signal                                                                             | Gate |
| ---- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---- |
| C3.1 | No selectors/actions in tests                                                     | `\$\(\|\$\$\(\|\.click\(\|\.setValue\(\|\.addValue\(\|\.clearValue\(` in a `*.spec.ts` | ⛔   |
| C3.2 | Tests import BFs, not raw page objects for actions                                | `import .* pageObjects` in a spec used for clicking                                | ⚠️   |
| C3.3 | Page objects use `UICommands.generic*()` wrappers, not raw `.click()/.setValue()` | raw `.click\(\)/.setValue\(\)` in `pageObjects/` (not routed through `UICommands`) | ℹ️   |

### C4 — Wait Strategy & Flakiness ⛔/⚠️

| #    | Rule                                                             | Signal                                                                                                                                                                                                                                                                                     | Gate                   |
| ---- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| C4.1 | No hard sleeps                                                   | `\b(browser\|driver)\.pause\(` (`driver` is WDIO's other global for the same session in Appium code)                                                                                                                                                                                      | ⛔                     |
| C4.2 | No blanket "wait for network to settle" pattern | not applicable to a native app: WebdriverIO has no network-idle API to misuse; the rule behind it, wait for a specific element or state, never for time, is C4.1 (AR165-031) | — |
| C4.3 | No conditional `if (await …isDisplayed())` control flow in tests | `if\s*\(await .*isDisplayed`                                                                                                                                                                                                                                                               | ⚠️                     |
| C4.4 | No magic-number timeouts: every wait and test budget is named (`[[masterPrompt]]` R21) | numeric literals in `{ timeout: NNNN }`, a wait argument or `this.timeout(NNNN)`. Not scanned by this script[[#hasRepoChecks]]; `[[commands.repoChecks]]` may cover it (the app's `app-knowledge.md` §5)[[/hasRepoChecks]] | ⚠️ |
| C4.5 | No read behind an open modal, overlay or bottom sheet            | judgment — the element under it may be covered, out of the accessibility tree or stale, so `isDisplayed()` / `getText()` hang, fail or read the wrong value. Dismiss it (or wait for it to close), then read                                                                                | ⚠️ (manual)            |
| C4.6 | A wait after an action covers every list the next read uses      | judgment — waiting on one list (or a "stable" read) after a filter or selection change leaves another list on the previous selection's data. Wait for each one, keyed on the applied selection                                                                                              | ⚠️ (manual)            |
| C4.7 | A BF that reads a list waits for its loading indicator first      | judgment — wait for that list's own loading indicator (spinner, progress bar, skeleton, row loading state) to be gone (`genericWaitForLoaderGone`), not only for the screen title. A toast, snackbar or alert the case does not assert is never a settle signal: it lives a few seconds and may already be gone | ⚠️ (manual)            |

### C5 — Auth Handling ⛔/⚠️ ([AuthHandling.md](AuthHandling.md))

**⚠ This entire category is pending your team's WDIO session-persistence decision** (`tech-stack.md` §3/§9, `AuthHandling.md`). [[#mobile]]WDIO/Appium has no native session-persistence API.[[/mobile]][[#web]]WDIO has no built-in session-persistence API (a saved cookie / storage state would be the repo's own code).[[/web]] The rows below are a best-effort mapping — confirm/replace once the real mechanism is chosen:

| #    | Rule                                                                                                                                                                                                                | Signal                                                                                                                        | Gate |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---- |
| C5.1 | A test never logs in unless login **is** the behaviour under test                                                                                                                                                   | `login`/`executeLoginFlow`/password-fill inside `beforeEach` or `it(` (outside the session-setup hook and `@auth-flow` tests) | ⛔   |
| C5.2 | New UI app has a session-setup hook + a cached-session mechanism (⚠ needs your team's chosen equivalent named here once decided — see `AuthHandling.md`)                                                            | app under review missing the agreed session-setup file                                                                        | ⚠️   |
| C5.3 | Role switching uses **separate sessions/capabilities** (⚠ candidates are a fresh `browser` session per role or a `multiremote` instance — neither is cheap; confirm the pattern before enforcing), not logout→login | `logout` followed by `login` within one test                                                                                  | ⚠️   |
| C5.4 | Session expiry healed via a shared `ensureAuthenticated` helper, not retried/padded                                                                                                                                 | login step wrapped in retry/blanket-wait padding                                                                              | ⚠️   |
| C5.5 | Never commit session-state files | staged or new path matches framework.config.json `audit.sessionStateGlob` (saved tokens, session files); not set = skipped, reported as unchecked | ⛔ |
| C5.6 | Use the shared/centralized `ensureAuthenticated`, don't fork per app                                                                                                                                                | new per-app copy of `ensureAuthenticated`                                                                                     | ℹ️   |

### C6 — Test Data Strategy ⛔/⚠️ ([test-data-strategy.md](test-data-strategy.md))

Classify every value: **Environment · Reference · Generated · Expected.** This model doesn't depend on which browser-automation library drives the UI.

| #    | Rule                                                              | Signal                                                                                   | Gate |
| ---- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---- |
| C6.1 | No credentials in JSON/data                                       | `"password"\s*:` in `data/**`                                                            | ⛔   |
| C6.2 | Reference data via catalog `@refs`/`profiles`, not literals       | study/site/user string literals in `data/**` (e.g. a site code, a study name, an email) | ⚠️   |
| C6.3 | One canonical spelling per entity — no new variant                | new spelling of an entity already in the catalog (`SITE01` vs `SITEO1` vs `SITE01 (SITE01)`) | ⚠️   |
| C6.4 | `{{RANDOM}}` resolved centrally, not ad-hoc `.replace()` per spec | `.replace("{{RANDOM}}"` in a spec                                                        | ⚠️   |
| C6.5 | Anything the test creates is Generated **and** cleaned up         | `create*` with no matching teardown/delete                                               | ⚠️   |
| C6.6 | Credentials referenced by env-var key, not embedded               | raw email/username literal where a `@users.*` key belongs                                | ℹ️   |

### C7 — Logging ⚠️

| #     | Rule                                                                      | Signal                                                                                     | Gate |
| ----- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---- |
| C7.1  | No `console.*` outside Page Objects — use `[[utilitiesDir]]/utils/log.ts` | `console\.(log\|error\|warn\|info\|debug)\(` outside `pageObjects/`                        | ⚠️   |
| C7.1b | No `console.*`/`log.*` in a Page Object at all — delete, never convert    | `console\.(…)\(` or `\blog\.(debug\|info\|warn\|error)\(` inside `pageObjects/` (R10)      | ⛔   |
| C7.2  | No emoji status banners as a substitute for assertions                    | `console.log("✅` / `"🚀` / `">>>`                                                         | ⚠️   |
| C7.3  | Assertion actual/expected go to Allure attachments, not logs              | manual review — check the `assertCommands` wrapper is actually used, not a bare `expect()` | ℹ️   |

### C8 — Locators ⚠️

| #    | Rule                                                                                                                                                                                                                                                                                                 | Signal                                                                                                                              | Gate |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---- |
[[#mobile]]| C8.1 | No bare class+index locator with no other distinguishing attribute (e.g. `(//*[@class="android.widget.EditText"])[1]` with no `@text`/`@content-desc` fallback) — XPath itself is expected and correct for Android (Master Prompt §6.3), this flags only the brittle indexed-with-nothing-else shape | manual review — needs a negative-lookahead this script's `grep -E` can't express reliably                                           | ℹ️   |[[/mobile]][[#web]]| C8.1 | No generated class name (`.css-1x2y3z`, `.sc-bdVaJa`, `.jss12`) or position-only selector (`:nth-child`, `:nth-of-type`, `(//div)[4]`) in a Page Object where a test id, stable `id` / `name` or accessible name exists (Master Prompt §6.3) | `(\.css-[a-z0-9]{4,}\|\.sc-[A-Za-z]{5,}\|\.jss[0-9]+\|:nth-child\(\|:nth-of-type\(\|\)\[[0-9]+\])` in Page Objects; review judges the rest | ⚠️   |[[/web]]
| C8.2 | No text-concatenation locators                                                                                                                                                                                                                                                                       | `\$\(['"][^'"]*=[^'"]{40,}` (exact/partial text selector with a very long literal)                                                  | ⚠️   |
[[#mobile]]| C8.3 | No CSS-soup fallback selectors (web-only; inapplicable to native Android/iOS locators)                                                                                                                                                                                                               | `\$\('[^']*,\s*\.[^']*'\)` (comma-joined css)                                                                                       | ⚠️   |
| C8.4 | Prefer `~accessibility-id`/`resource-id` over `@content-desc`/`@text` XPath where the app actually exposes them (Master Prompt §6.3 priority order)                                                                                                                                                  | manual review — whether a more stable attribute was available and skipped isn't mechanically knowable from the chosen locator alone | ℹ️   |[[/mobile]][[#web]]| C8.3 | No CSS-soup fallback selectors (several comma-joined alternatives in one selector)                                                                                                                                                                                                                   | `\$\('[^']*,\s*\.[^']*'\)` (comma-joined css)                                                                                       | ⚠️   |
| C8.4 | Prefer a test id / stable `id` / `name` / accessible name over CSS structure or XPath where the app exposes them (Master Prompt §6.3 priority order)                                                                                                                                                 | manual review — whether a more stable attribute was available and skipped isn't mechanically knowable from the chosen locator alone | ℹ️   |[[/web]]
| C8.5 | No duplicate locator fields in a page object                                                                                                                                                                                                                                                         | two getters bound to the same selector                                                                                              | ℹ️   |

### C9 — Tagging ⚠️

Approved type tags: `@sanity @smoke @functional @negative @permissions @data-driven @regulatory @integration`.

| #    | Rule                                                      | Signal                                                                                        | Gate |
| ---- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---- |
| C9.1 | Each test carries **exactly one** type tag in its title   | `it(` with no canonical tag suffix from the approved set                                      | ⚠️   |
| C9.2 | Canonical casing only                                     | a case-variant of a canonical tag (`[[canonicalTags]]`), e.g. `@SMOKE` for `@smoke`            | ⚠️   |
| C9.3 | Test IDs go in the title — `[T####] [<MTC-ID>]: …`, the Zephyr key without its project prefix first (R20) — and the full Zephyr key in the scenario's `zephyrKey`, not in `@`-tags | `@T\d+` / `@S\d+` | ℹ️ |
| C9.4 | No redundant `@e2e`                                       | `@e2e`                                                                                        | ⚠️   |

### C10 — Test Design & Isolation ⚠️

| #     | Rule                                                                                                                                                                                                                                                                       | Signal                                                                | Gate |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---- |
| C10.1 | Size budgets: spec ≤ 300 lines, each `step()` body ≤ 50 and ≤ 50 lines outside any step, PO/BF method ≤ 30, file ≤ 400                                                                                                                                                     | `wc -l` per file; method length                                       | ⚠️   |
| C10.2 | One behaviour per test; multi-phase flows use nested `describe`/`it` or Allure step logging                                                                                                                                                                                | long `it(` with no substructure                                       | ⚠️   |
[[#mobile]]| C10.3 | No order-dependence between tests (Mocha has no serial mode; every test starts from a reset app: `resetAppUnderTest()` in `beforeEach`) | a spec with no `beforeEach` that resets the app (`// audit-allow: C10.3 <why>` for a spec meant to share state); review: a later `it()` reading what an earlier one wrote | ⚠️ |[[/mobile]][[#web]]| C10.3 | No order-dependence between tests (Mocha has no serial mode; every test starts from its own state) | review: a later `it()` reading what an earlier one wrote | ⚠️ |[[/web]]
| C10.4 | No shared mutable describe-scope `let` state across tests                                                                                                                                                                                                                  | `let ` at describe scope mutated in `beforeEach`                      | ℹ️   |
| C10.5 | Created data has teardown (`afterEach`/`after`)                                                                                                                                                                                                                            | `create*` in a spec with no `after*` teardown                         | ⚠️   |
| C10.6 | Prefer a shared setup helper over copy-pasted `beforeEach` (⚠ Mocha has no `test.extend`-style fixture system — the practical equivalent is a shared, imported `beforeEach` helper function, not a framework feature)                                                      | repeated identical `beforeEach` setup across spec files               | ℹ️   |

### C11 — Config & Secrets ⛔

| #     | Rule                                                                | Signal                                  | Gate |
| ----- | ------------------------------------------------------------------- | --------------------------------------- | ---- |
| C11.1 | No secrets in code/Docker/CI/data                                   | hardcoded passwords, tokens, AWS keys   | ⛔   |
| C11.2 | Env read via validated helper, not bare `process.env.X!` everywhere | `process\.env\.[A-Z_]+!` sprawl         | ℹ️   |
| C11.3 | No secrets baked into Docker `ARG`/`ENV`                            | `ENV AWS_` / `ARG .*_KEY` in Dockerfile | ⛔   |
| C11.4 | Never commit usage run data — only `.igs-usage/rates.json` belongs in git (the log can hold error messages) | a tracked, new or changed path under `.igs-usage/` other than `rates.json` | ⚠️ |
| C11.5 | Never log a secret — log output reaches the Allure report and CI artifacts | a `log.*` / `console.*` call given a password, passcode, secret, token or credential **value** (`${input.password}`, `authToken`, `{ password }`); the word inside a plain string is fine | ⚠️ |
| C11.6 | Never commit self-healing run data — `.igs-healing/` holds screen text and screenshots | a tracked, new or changed path under `.igs-healing/` | ⚠️ |

### C12 — WebdriverIO / TypeScript Hygiene ⚠️

| #     | Rule                                               | Signal                                               | Gate |
| ----- | -------------------------------------------------- | ---------------------------------------------------- | ---- |
| C12.1 | No `.only(` committed                              | `\.only\(` (`it.only`, `describe.only`)              | ⛔   |
| C12.2 | No skipped tests without an annotated reason       | `it\.skip`/`xit\(`/`describe.skip` without a comment | ⚠️   |
| C12.3 | No `any`                                           | `:\s*any\b`                                          | ⚠️   |
| C12.4 | Await all WebdriverIO calls (no floating promises) | un-awaited `\$\(`/`browser\.`/`expect\(`             | ⚠️   |
| C12.5 | Structural/lint/type gates pass                    | `npm run lint:pre-commit`, `tsc --noEmit`            | ⛔   |

### C13 — Structure & Naming ℹ️

| #     | Rule                             | Convention                                                                                            |
| ----- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| C13.1 | Page Object                      | `PascalCase` + `Page` suffix, app-prefixed (`<App><Screen>Page.ts`), file lives under `pageObjects/`  |
| C13.2 | Business Function                | `camelCase` + module prefix, export `execute<App><Action>` (e.g. `[[exampleBf.name]]`)                |
| C13.3 | Spec                             | `kebab-case` + `.spec.ts`, lives under `[[specDir]]/`                                                  |
| C13.4 | Data                             | `camelCase`; no `&`/spaces/special chars in filenames                                                 |
| C13.5 | No forked/duplicate page objects | one PO per screen                                                                                     |
| C13.6 | `@author` is a person ⛔         | the R17 `@author` names the person who directed the session (`git config igs.author`, else `user.name`), never a model or tool (Claude, Haiku, Sonnet, Opus, Copilot, GPT…). **BLOCK** in `automation-review.sh` |

---

## Categories still needing team input

Most checks in this catalog have a WDIO-native grep signal in `scripts/automation-review.sh`
(patterns confirmed WDIO-native — see `tech-stack.md` §9 item 18). A few couldn't get a clean
signal at all and stay manual-judgment (ℹ️) items, either needing your team's input before they
[[#mobile]]can be encoded as a grep pattern, or — like C8.1 — needing a negative-lookahead this script's
plain `grep -E` can't express reliably:[[/mobile]][[#web]]can be encoded as a grep pattern, or needing a negative-lookahead this script's plain `grep -E`
can't express reliably:[[/web]]

1. **C4.2 (blanket network-settle waits)** — not applicable to a native app: there is no
   network-idle API to misuse; waiting for a specific element or state (C4.1) is the rule (AR165-031).
2. **C5 (Auth Handling)** — C5.5 checks the session-state paths `framework.config.json` names
   (`audit.sessionStateGlob`); a repo that names none is reported as unchecked (AR165-031).
3. **C10.3/C10.6 (serial mode / fixtures)** — Mocha has no config flag or fixture-system API to
   pattern-match against.[[#mobile]] C10.3 checks the convention that keeps tests independent instead: each
   spec resets the app in `beforeEach` (`resetAppUnderTest()`); whether a later test reads what an
   earlier one left stays a review item (AR165-031).[[/mobile]][[#web]] C10.3 stays a review item.[[/web]] C10.6 stays a review item.
[[#mobile]]4. **C8.1/C8.4 (locator quality)** — "a bare class+index locator with no other distinguishing
   attribute" and "a more stable attribute was available and skipped" both require knowing what
   else was available on the element, not just what selector was chosen — not expressible as a
   single `grep -E` pattern. Stays manual-review (ℹ️).[[/mobile]][[#web]]4. **C8.4 (locator quality)** — "a more stable attribute was available and skipped" requires
   knowing what else was available on the element, not just what selector was chosen — not
   expressible as a single `grep -E` pattern. Stays manual-review (ℹ️). C8.1's scan catches the
   common fragile shapes only (generated classes, positions); review judges the rest.[[/web]]

---

## 4. Review Workflow

1. **Resolve the file list** (§1) for the mode.
2. **Run the deterministic gate** — [`scripts/automation-review.sh`](scripts/automation-review.sh) `[changed|all]`. It prints violations grouped by severity and exits non-zero if any MUST-FIX (⛔) hit. This is the part that needs **no AI**.
3. **Run the judgment pass** (human or AI) for the checks grep cannot decide:
   - C1.3 — does each test actually assert **product** state (not a flag)?
   - C2.4 — does any workflow mask a failure?
   - C1.8/C1.9 — can an absence check pass on an empty list; is a save proved by its own answer, and persistence by a reload or relaunch?
   - C1.10 — is every BF output field a spec asserts read from the screen after the action, never a literal set because the code got that far?
   - C4.5/C4.6 — does any read happen behind an open modal, overlay or bottom sheet; does each wait after an action cover every list the next read uses?
   - C4.7 — does a BF that reads a list wait for that list's loading indicator to be gone first, and never settle on a toast, snackbar or alert the case does not assert?
   - C6.2/6.3 — is a literal really Reference data that belongs in the catalog?
   - C10.2/10.4 — is the test one coherent behaviour, or a monolith with hidden coupling?
4. **Produce the report** (§5) and the **verdict** (§6).

---

## 5. Report Format

```
## 🔴 MUST FIX (Blocks commit/PR)
| # | File:Line | Check | Issue | Fix |
|---|-----------|-------|-------|-----|

## 🟠 SHOULD FIX (Required for changed code)
| # | File:Line | Check | Issue | Suggestion |

## 🟡 NICE TO HAVE (Fix on touch)
| # | File:Line | Check | Issue | Suggestion |

## 📁 Structure / Naming
| # | File | Issue | Correct convention |

## 📊 Verdict
- MUST FIX: <n>   SHOULD FIX: <n>   NICE TO HAVE: <n>
- Result: PASS | FAIL
```

Every row should cite the **check ID** (e.g. `C1.1`) so authors can look up the rationale.

---

## 6. Gating Verdict (machine-readable)

The last line of any run MUST be one of:

```
REVIEW_RESULT: PASS
REVIEW_RESULT: FAIL
```

- **FAIL** if any 🔴 MUST-FIX exists. 🟠 SHOULD-FIX hits are printed but don't fail the script; on a changed file the reviewer treats them as required (§2).
- The script exits `1` on FAIL, `0` on PASS, `2` when "changed" mode can't compute its files (no base ref) — so hooks/CI can gate on it directly.
- An `audit-allow: <CHECKID> — <reason>` comment on the flagged line suppresses that one check there (the exact id: `C7.1b` doesn't silence `C7.1`); the summary counts suppressions.

---

## 7. Integration

### 7a. Pre-commit (fast, deterministic — no AI needed)

The existing hook runs `lint-staged`. Add the deterministic gate so the review runs **before the PR is created**:

```sh
# .husky/pre-commit
npx lint-staged
bash audit/scripts/automation-review.sh changed || {
  echo "❌ Automation review failed — fix 🔴 MUST-FIX items above (or use --no-verify to override with reviewer sign-off)."
  exit 1
}
```

> Keep the pre-commit gate **deterministic and fast**. Do not put an LLM call in pre-commit — it is slow and not everyone has access. The script is the enforceable floor.

### 7b. Pre-push / PR — full review (optional AI pass)

Run the judgment pass where it's affordable. For teams **with** an AI assistant, feed this file + the changed diff and ask for the §5 report. For teams **without**, the same checklist is a manual PR-review template. Wire the deterministic gate into CI as gate **G3** (structural policy):

```yaml
# CI (pseudo) — runs for everyone, no AI dependency
- run: npm run lint:pre-commit # G1
- run: npx tsc --noEmit # G2
- run: bash audit/scripts/automation-review.sh changed # G3  → gates the PR
```

### 7c. Full-workspace audit

```bash
bash audit/scripts/automation-review.sh all > audit/review-report.txt
```

---

## 8. Relationship to the Quality Gates (G1–G7)

This skill **is** gate **G3 (structural policy)** and feeds G4/G5 selection via tags. It sits alongside:

| Gate               | Tool                                  | This skill's role                  |
| ------------------ | ------------------------------------- | ---------------------------------- |
| G1 Lint            | ESLint                                | prerequisite                       |
| G2 Type-check      | `tsc --noEmit`                        | prerequisite                       |
| **G3 Structural**  | **this skill / script**               | **the enforcer**                   |
| G4/G5 Sanity/Smoke | WebdriverIO + `--mochaOpts.grep` tags | relies on C9 tagging being correct |
| G6 Coverage        | coverage tool                         | out of scope here                  |
| G7 Flake budget    | trend dashboard                       | C4/C5 reduce the flake source      |

---

## 9. Maintenance

- When a new anti-pattern is found, add a row to the catalog (§3) **and** a grep to the script — keep the two in lock-step.
- **Ratchet** SHOULD-FIX → MUST-FIX per category once the codebase is clean of it (start with C1/C2 on the pilot app).
- Keep the approved-tag registry (C9) and the data catalog (C6) as the authorities; this skill points at them, it does not duplicate them.

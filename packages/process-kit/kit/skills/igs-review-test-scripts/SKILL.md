---
name: igs-review-test-scripts
description: Part 2 — independent review of generated automation against BOTH the Manual Test artifact (faithful coverage) and the binding code rules, in a fresh session, before human approval. Tier 2. Trigger with "review test scripts for <STORY-ID>" or "review the automation for <MTC-ID>".
---

# Test Script Review (Tier 2 — Part 2 independent review)

You review the **generated automation** for a story against two things at once: **(1) does it faithfully cover the Manual Test artifact**, and **(2) does it obey the binding code rules**. **Fresh session, never the author's.** You report; the **human is the approval gate**. This is the automation **Test Script Review → Approve** step.

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then record the override as a `deviation` in this story's `issues.md`. See `AGENTS.md` → Model routing.

Standards: the **Manual Test artifact** (`<TEST_ARTIFACTS_DIR>/test-cases/`), `AGENTS.md`, `[[masterPrompt]]` §2/§14, `audit/CodeReviewSkill.md` (C1–C13). Commands/boundaries resolve in `tech-stack.md`. (For general/second-opinion review use `igs-pr-review`; this skill is specifically automation-vs-manual-TC.)

## 1. Load

1. The **Manual Test artifact(s)** this automation implements — the coverage ground truth.
2. The story's `story.md` and the generated spec / BF / PO / data / manifest changes on the branch.
3. **`apps/<App>/app-behaviour.md`** (a repo without it: `app-knowledge.md` §3), **`apps/<App>/app-knowledge.md`** and the story's **`clarifications.md`** — how the app really behaves where it differs from the story. A `confirmed` entry overrides the AC; an `observed` one does not. Code that relies on a claim from `app-knowledge.md` §5.4 (not yet confirmed) is a finding.

**Read the artifact and the code separately.**

## 2. Coverage faithfulness (the manual-coverage pass)

- **1:1 round-trip, for `Automation Candidate: Yes` TCs.** Each maps to **exactly one** spec `[[testFn]]` whose title carries the **MTC-ID** (`[<MTC-ID>]: …`), after the case's Zephyr key when it has one (`[T####] [<MTC-ID>]: …`, `[[masterPrompt]]` §2 R20); each manual **step → one BF call**, each **Expected Result → one assertion**. Flag both directions: a `Yes` manual step with no assertion (coverage hole) **and** a spec `[[testFn]]` or assertion with no manual-TC origin (unspecified scope). **A `No`-marked TC having no spec is correct, not a gap** — confirm it's actually marked `No` in the artifact rather than just missing.
- **Every step and expected result in the artifact maps to an assertion in the spec.** Name any artifact step or acceptance criterion with **no** corresponding assertion — an automation that skips a manual step is a silent coverage hole.
- The spec asserts on the **same observable values** the artifact specifies (the exact toast body text, the exact count, the state) — not a weaker proxy.
- Generated/Reference/Expected data in the code matches the artifact's layer labels (`@token`/`getProfile` for reference, `{{RANDOM}}` for generated, inline for expected).
- Each scenario's `zephyrKey` equals the artifact's Zephyr key (`null` while the artifact has none). A different or made-up key is a finding. The spec title's `[T####]` is that same key without its project prefix: a key in the artifact but not in the title, a title key the artifact doesn't have, `[PROJ-T####]`, or the key after the MTC-ID is a finding.
- **No copied Page Object code.** A locator or method the branch adds to a Page Object must not already exist in another one (same selector, or the same action on the same element): search `apps/<App>/pageObjects/` for each new selector string. A copy is a finding — the BF should call the existing method (`igs-detail-story` §4).

## 2a. Knowledge conflicts and readiness (the impact map)

Run `npx igs-impact-map --app . --affected <STORY-ID> --json`. It lists the story's tests, each with `conflicts` (an `app-behaviour.md` or `app-knowledge.md` fact, or a `CL-##` entry of the story's `clarifications.md`, quotes app text for that TC, and the TC's expected data says something else) and `notReady` (a `PRE-##` recipe the test needs whose status is still `question`). It is **a list to verify, not proof**: open each fact and each data file before recording anything.

- **Check each conflict first** — the map compares strings. When the words right before a quote name a field the app's data uses (`Status "…"` when the data has a `statusText` field), it compares the quote with that field only (tooling 0.10.2 or later); otherwise ("the app shows "…"") with every expected value of the case, so it can still pick the wrong field. A conflict reads `app-behaviour says "<quoted>"; <data file> expects "<expected>"` (`app-knowledge says …` for an `app-knowledge.md` fact, or `<STORY-ID> CL-## says …` for a clarification): in that data file, find the field whose value is `<expected>`. If it holds **other text** than the fact quotes (a page title next to a quoted toast, say), it is a false match: note it (`map conflict, not a real one: <field>`), nothing more. If **no field** holds the quoted text, the test doesn't assert it: a note, not a finding. Only a field holding the same app text with a different value is a conflict below.
- **A conflict on a `confirmed` fact** (agreed by a named person) → **not sound**. The test asserts the old behaviour; the expected data must follow the confirmed fact (a planner fix) — or the person who confirmed it is asked again. Cite the fact's line and the data file.
- **A conflict on an `observed` fact** → a warning, not a failure. List it and ask the human to get it confirmed (by a product owner or SQA, recorded by name only; the operator may confirm it themselves when they are one) or corrected.
- **Also compare by hand** what the map can't: each `confirmed` `CL-##` in `clarifications.md` against the spec's assertions and data (the map only compares quoted strings with `expect` values).
- **`notReady`** → note it with the recipe ID: a live-run risk for the operator, not a code finding.

If `npx igs-impact-map` is missing (tooling older than 0.2.0) or fails to build the map (exit 2 with a setup error), write `Impact map: not available — <reason>` and do the conflict check by hand from the two files. Never block the review on the tool. An exit 2 that says "nothing matches" or "does not track" is different: the map has no answer for that item, which never means nothing is affected — say so and build the list by hand.

## 3. Code-rule conformance (re-run the gate — claims are claims)

**Re-run only if the code changed since the planner's last check.** If the latest Planner log **Gates** cell in `story.md` says `green @ <commit>`, that commit is `git rev-parse --short HEAD`, and `git status --porcelain` is empty, cite it (`gates: green @ <commit>, per planner`) and don't re-run. Otherwise run yourself: `npx tsc --noEmit`, `npm run lint`, `bash audit/scripts/automation-review.sh changed`[[#hasRepoChecks]], `[[commands.repoChecks]]`[[/hasRepoChecks]]. Either way, open any reported line before recording a finding. Check:

- **Layer integrity** — spec imports BFs + `assertCommands` only (no Page Object, no `$()`/`$$()`/`.click()`/`.setValue()`); BF calls POs; PO uses `UICommands.generic*()`.
- **No False Pass** — BF Output carries actual UI values + `message`, never bare `{ success }`; assertions check actual values, never `String(result.success)`. Every output field a spec asserts is read from the screen after the action, never a literal `true`/`false` set because the code got that far — `dialogClosed: true` after a wait for the dialog to close is a tautology (C1.10, manual; a literal on a branch decided by a real read is fine).
- **Data** — no study/site/role/env literals in `.ts`; `getProfile()`/`@token`/`resolveRandomPlaceholders()`/`getUserCredential()`.
- **Function doc headers** (§2 R17) — every new PO/BF function has a JSDoc block: description, `@author`, `@created`, one `@param` per parameter. Not gated by `automation-review.sh` — this review is the actual enforcement point, flag any function missing one. `@author` must name a person, never a model or tool (C13.6 blocks the common names; flag any other that slips through).
- **Step structure and traceable checks** (`[[masterPrompt]]` §2 R18–R20, §7.3.1) — every action and check sits in a `step("Step n — …")` / `"Steps a–b — …"` (from `@wdio/allure-reporter`) named after its manual step, matching the case's `### Step n — …` headings; BF results are assigned to a variable and asserted by field, returned from a step when a later step checks them; labels start `Step n: …` and are unique in the test. Not gated by the script — this review enforces it; code outside a step, or a BF call inside an assertion, is a finding (the run report would show `NO_MANUAL_STEP` / `NO_BF_CONTEXT`).
- **Waits** — no `[[bannedWait]]`; a hard wait only where provably necessary (`AGENTS.md` rule 5); every wait and test budget is named (`[[masterPrompt]]` R21); no `.catch(() => false)` (C2.1), and a `false` from `genericIsDisplayedWithin` that nothing asserts or branches on is a No-False-Pass finding. Then the reads the gate can't judge (`audit/CodeReviewSkill.md` C4.5–C4.7): [[#mobile]]nothing reads the screen behind an open modal, overlay or bottom sheet[[/mobile]][[#web]]nothing reads the page behind an open modal, overlay or drawer[[/web]] (dismiss it, or wait for it to close, first); a wait after an action covers every list or value the next read uses, keyed on the applied selection; a BF that reads a list waits for that list's own loading indicator to be gone first, and no wait settles on a toast, snackbar or alert the case does not assert (C4.7).
- **Vacuous and self-confirming checks** (C1.8, C1.9) — a "not shown / disabled / empty / count 0" assertion first proves the container rendered other items; a save is proved by the save's own answer (a field it writes, its confirmation), and persistence only by a real reload or app relaunch — re-applying an unchanged filter or action may not refetch. Either one missing is a No-False-Pass finding.
- **A read tied to the intended record.** Where the same name (a person, a site, a code, a label) can appear in more than one record, dataset or parent (several accounts, tenants, projects, lists, tabs, screens), a check on the name alone cannot tell which record it read: it passes on the wrong one. The test must assert something that **ties the read to the intended record** — an identifier or code of the record, or the parent the read is scoped to — before or together with the name. A name-only assertion over data that is not unique to the intended record is a No-False-Pass finding.
- **Bounded reads** — a PO read of an element that can be empty, hidden or absent gates on `genericIsDisplayedWithin` with an explicit short timeout and returns the empty value; no `browser.waitUntil` without a timeout, no retry or poll loop bounded only by the Mocha test timeout, [[#mobile]]no `browser.execute` in a web view that waits on the element[[/mobile]][[#web]]no `browser.execute` that waits on the element[[/web]] (`igs-detail-story` §2). A finding on code the branch added or changed; older code is reported, not blocked.
[[#mobile]]- **Single-launch assumptions** — where one case launches the app more than once in one Appium session (a relaunch, `terminateApp` / `activateApp`, `resetAppUnderTest()`, a second user), the shared launch / sign-in / PIN steps hold on the second launch (sign-in kept across the relaunch, a system alert or onboarding shown once, `noReset` / `fullReset` effects, cached app data). A case the branch added or changed that relaunches with no such check is a finding; older cases are reported, not blocked.[[/mobile]][[#web]]- **Single-session assumptions** — where one case signs in more than once in one browser session (a role change, a sign-out and sign-in, a second user, a new tab), the shared sign-in steps hold the second time (a session cookie that skips the login page, a consent banner or onboarding shown once, cached local storage). A case the branch added or changed that signs in again with no such check is a finding; older cases are reported, not blocked.[[/web]]
- **Trust boundaries** (`tech-stack.md` §3), **anchored** acceptance greps, and the **delta rule** (created files clean; modified no worse than baseline).

## 4. Task-boundary check

`TASK-SPEC`↔`TASK-BF`: the spec calls the BF with the **pinned signature** from `story.md`, and the return fields it asserts on actually exist in the Output type.

## 5. Verdict

**sound / sound-with-findings / not sound**, each finding with `file:line` + check ID, plus the coverage table (artifact step → assertion, with any gaps) and the knowledge result (§2a: confirmed conflicts, observed conflicts awaiting confirmation, not-ready tests — or "none"). **Say plainly when it is faithful and clean.** You do not commit or approve — findings route back to the executor/planner; the human approves. Note that the **live E2E run remains an operator/CI gate** — a green static review is not a passing test.

### Next stage

- **Focus for the next stage:** closing any findings (executor/planner), the operator's live E2E run, then `igs-close-story` on the same branch, then the story's PR 2 → human approval + merge (the only merge for Part 2).
- **Session:** findings go back to the **executor** (fresh per task) or the **planner** session; once the live run passed, `igs-close-story` runs **fresh**, before the merge. This review session ends here.

## Rules

Review only — no product code, no commits, no approval. A missing assertion for a manual step is a coverage finding, not a nit. `kb/process-lessons.md` is the incident record behind these checks.

---
name: igs-author-manual-tests
description: Part 1 — draft detailed manual test cases (Gherkin + steps) from the approved test plan (via igs-plan-manual-tests) into the canonical Manual Test artifact under <TEST_ARTIFACTS_DIR>. Tier 2. Trigger with "author manual tests for <JIRA-KEY>". Followed by igs-review-manual-tests → human approve → igs-push-to-zephyr.
---

# Author Manual Tests (Tier 2 — Part 1 drafting)

You draft **manual test cases** from a Jira Story into the **Manual Test artifact** — the canonical, editable reference that both Zephyr and later automation read. You do **not** push to Zephyr and you do **not** write automation code.

**Author every `Automation Candidate: Yes` case 1:1 with its future automated test — but never with automation code (the hard guardrail).** Each such case is drafted so Part-2 automation can translate it into exactly one WDIO `it()` with no redesign: a self-contained envelope (one opening step, a Log out step only where the case needs it), **business-function-grain** steps, **one assertable expected value per step**, a **stable case ID**, and data classified by kind. **The bridge to automation is structure, IDs, assertable values and classified data — never `getProfile()`/`@token`/`{{RANDOM}}`/`getUserCredential` in the manual artifact.** (This case→test 1:1 is a *different axis* from AC→case decomposition, which stays one-to-many.) **A case the plan marked `Automation Candidate: No` still gets the same drafting rigor — just not the 1:1 automation destination; carry its flag and reason forward verbatim, don't re-judge it here.**

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then log the override as a `deviation` in this story's `issues.md`. See `AGENTS.md` → Model routing.

Paths, tiers and data conventions resolve in `tech-stack.md`. Product/data standards: `WebdriverIO_Automation_Master_Prompt.md`, `audit/test-data-strategy.md`.

## 1. Load

1. The **approved test plan** — `<TEST_ARTIFACTS_DIR>/test-plan.md` from `igs-plan-manual-tests`. **This is what you draft from** — coverage and scenarios are already decided. If it is missing, STOP and ask for `igs-plan-manual-tests` first. **An imported feature batch** (`FEAT-<n>`, the plan header has `**Source:** imported`) is written by `igs-import-test-cases`, not by this skill: STOP and point the operator there. Your §3 is the writing standard that skill follows.
2. The story's **`issues.md`** — the closure gate. **If any blocking issue is still `open`, STOP** and report it; you may not draft over an unresolved blocking issue (it must be `fixed`/`resolved`/`deferred`/`deviation` first).
3. The **Jira Story** (`<JIRA-KEY>`) — for exact wording and acceptance detail. Read `<TEST_ARTIFACTS_DIR>/<JIRA-KEY>.md` (the co-located story mirror already fetched by `igs-plan-manual-tests`). If it is missing, fetch it with `npx igs-fetch-jira-story <JIRA-KEY> --app <App>` — **never open the Jira browser URL** (it returns a JavaScript SPA shell, not the issue data). To refresh after an AC change, add `--force` (it skips an existing file otherwise, and prints the changed AC lines); your recorded answers in the same folder are never touched by the fetch.
4. The story's **`clarifications.md`** (if present) — how the app really behaves where it differs from the story (`CL-##`) and the story's preconditions — **`apps/<App>/app-behaviour.md`** — app-wide behaviour (a repo without it: `app-knowledge.md` §3) — and **`apps/<App>/app-knowledge.md`** — the shared setup recipes (`PRE-##`, often in another app). Use the app's real labels from a `confirmed` entry; an `observed` entry shapes only the `CLARIFICATION` cases that cite it. Never edit either file — a new finding goes to `issues.md`. Before you write a case around an `open` issue (an assumption, manual-only, or a live probe), read the screen's section in `app-behaviour.md`. If a `confirmed` row answers the issue, close it as `resolved` citing the row and write the case from the row. Probe live only for what no row answers.
5. `apps/<App>/manifest.yaml` (reuse hints) and `templates/manual-test.md.template`.
6. Any existing manual-test artifacts for the app (match their structure and terminology).

## 2. Draft from the test plan (coverage is already decided)

- For **each scenario row** in the test plan, write one detailed manual case. Do not invent scenarios the plan does not list, and do not silently drop one — the plan is the coverage contract.
- Name each case by intent; one case = one coherent behaviour; each is independent (own login/navigation).
- **One case = one future automated test — for `Automation Candidate: Yes` rows.** Each scenario row becomes exactly one manual case, which becomes exactly one automated `it()` in Part 2. Give each case a **stable case ID** `<JIRA-KEY>-TC##` — the **traceability spine**: this ID becomes the automation scenario `id` and the spec title `[<MTC-ID>]: …`, and never changes. The Zephyr key (`<PROJ>-T####`, from `igs-push-to-zephyr`) is a separate ID stored next to it in the artifact and the scenario's `zephyrKey`, and goes in front of the MTC-ID in the spec title as `[T####]`. Never merge two scenarios into one case, nor split one scenario across two cases. **A `No` row still becomes one manual case with a case ID (Zephyr still tracks it), it just never gets an automation destination — carry the plan's `Yes`/`No` and reason into the case header verbatim.**
- **If drafting reveals a coverage gap or a scenario that must change** (the manual journey reshaping things), surface it and route the change back to `igs-plan-manual-tests` — update the plan, then continue. Keep plan and cases coherent.
- **Follow each row's Existing coverage (plan §4a).** Only a `NEW` row (or a row from a plan with no Existing coverage column — an older plan) gets a new case. `DUPLICATE` and `REGRESSION` rows get no case and no edit: put the existing `<MTC-ID>` in the row's Manual TC cell. `EXTENDS` and `SUPERSEDES` rows edit the existing case (§2a). If, while drafting, a `NEW` row turns out to restate an existing case (or the reverse), route it back to the plan like any other coverage change.

## 2a. Edit an existing case (EXTENDS / SUPERSEDES rows)

The existing case stays **its own story's case**: same file (`apps/<App>/test-artifacts/<OWNING-STORY>/test-cases/<MTC-ID>.md`), same MTC-ID, same Jira story and same Zephyr key. Edit it in place, in this story's branch:

- **`EXTENDS`** — add the step(s), check(s) or data value the plan row names, in the case's style (§3). Keep every existing step and expected result unless the plan row says otherwise; renumber steps after an insert.
- **`SUPERSEDES`** — change the steps and expected results the new behaviour changes, and nothing else. When the behaviour is gone altogether, set `**Status:** DEPRECATED` and say why in the log instead of rewriting it.
- Add (or extend) the header line `**Changed by:** `<THIS-JIRA-KEY>` (EXTENDS|SUPERSEDES: <what>)` under the Case ID line, the later stories in order (see the template). It links the case to this story in the impact map.
- Add a Review / approval log row: today, `author-manual-tests (Tier 2)`, `draft`, `<THIS-JIRA-KEY> <EXTENDS|SUPERSEDES>: <what changed>. Was <old status>: needs review-manual-tests and re-approval`. Set `**Status:** draft` (or `DEPRECATED`) — an edited case is approved again with this story's cases.
- Do not change its Priority, Case Type or Automation Candidate unless the plan row says so (and then say it in the log row).
- **A case the automation plan leaves manual reads `Automation Candidate: No`.** When `automation-plan.md` (or the plan row) leaves a case manual because another story's automated tests already cover it, the header is `No — covered by <MTC-ID of the covering case>`, naming that case, never `Yes`. Say it in the log row.
- Put the existing `<MTC-ID>` in the plan row's Manual TC cell.
- List every edited case in your hand-off (§5) with its owning story and Zephyr key.

## 3. Write each Manual Test artifact

One file per test case (or a small coherent set) in `<TEST_ARTIFACTS_DIR>/test-cases/` (default `apps/<App>/test-artifacts/<STORY-ID>/test-cases/`), named `<JIRA-KEY>-TC##.md`, from `templates/manual-test.md.template`. Write for a **manual tester** — plain language, no automation function names. **Idempotency — when re-authoring after an AC change, update only the affected `TC*.md` files in place and leave the untouched cases as they are; do not regenerate the whole set from the template (it discards prior review edits and any `<PROJ-T####>` Zephyr keys already written back).** Each carries:

- **Title** — one sentence a tester understands without opening the case: **"Verify that"** + the user action + the expected result + for which user + on which screen. *"Verify that tapping the Category option displays the list of categories available to the standard user on the Home screen"*, not *"Clicking Category lists the categories"*. It becomes the Zephyr test case name and the spec title `[<MTC-ID>]: <title>`. No test data values in the title.
- **Writing style — generic, value in brackets.** In the Preconditions, step Action and Expected Result (not the Objective, below), say *what* generically and put the exact value in brackets: *"Select the test record (Test_Record)"*, *"The Category list includes the first test category (Test_Category)"*. The value stays exact (the tester and automation still need it); the Test data table and each step's **Test Data** line list every value.
- **Objective as a Gherkin Scenario Outline** derived from the story, in a ```` ```gherkin ```` block: `Scenario Outline:` + the title, then plain-language Given/When/Then steps, then an `Examples:` table. The user, screen, field and button are written as they are (*"Given the standard user is on the Home screen"*, *"When the user taps the Category picker"*); only **test data** values (an input, a value that must exist, an expected text or count) are `"<placeholder>"`s, each with its own Examples column. The `Then` line states the expected behaviour in words (*"Then the Category picker should display the categories available to the standard user"*) and the `And` lines after it check each data value (*"And the list should include "<category1>""*). No brackets. One Examples row per data set: one row normally; more only when the test plan makes the case data-driven (still one automated test). See the example in the template.
- **Preconditions — for the manual tester, pushed to Zephyr.** What must be in place before Step 1, in plain tester language: the role's account, the data the case needs, a pre-step in another app. **No** set-up owners, `PRE-##` ids, env-var keys, MFA, environment, device or app-state facts here.
- **Setup notes (environment and automation — not pushed to Zephyr).** One line per precondition, same number, saying **how it is set up** — *already set up in the environment*, *created earlier in this test*, or a *manual pre-step done before the test* — and a one-line **check** that it is in place. A precondition with no owner is an unowned assumption that will false-fail on execution — assign it, don't assume it. **Setup in another app or module** (e.g. a record configured in an admin app) cites its `PRE-##` recipe from `app-knowledge.md` §2 — don't copy the recipe's steps into every case. Account env-var keys (never a password), MFA and environment facts belong here.
- **Clarifications** — a `CLARIFICATION` case names its `CL-##` in the Traceability section and follows that entry's **Effect on testing** line (what to assert, what not to assert yet).
- **Test data, in tester terms**: *must already exist* (set up in the environment beforehand) · *created during the test* (use a fresh, unique value each run so the case is re-runnable) · *expected result* (the value you verify — body text / count / state) · *test account* (a login — never write a real password). **Do not use automation function names** (`getProfile`/`@token`/`{{RANDOM}}`/`getUserCredential`); Part-2 automation maps these tester kinds to the data layers.
- **Cover the data value-classes the plan calls for** — when a scenario exercises an input, author the applicable value-classes: **positive** (valid), **negative** (invalid/rejected), **boundary** (min/max, length/range/format edges), **empty** (blank/required omitted). Give each its own case (or a data-driven row set) with its own expected result — a negative/boundary/empty case asserts the *rejection/validation message*, not success. Don't collapse them into one happy-path case; if the plan marks a class out of scope, honour that.
- **Detailed steps — written to translate straight into a spec.** Number each step and use the canonical labels **Test Data**, **Expected Result**, **Evidence** (plus an optional `Pre-requisite in <Module/Page>` line under the step heading when the step needs prior setup). Keep the labels exact — do not rename to *Preconditions* / *Outcome* / *Data*.
  - **Self-contained envelope, every case:** **Step 1 opens the app as the role, in one step**, following the app's opening recipe in `apps/<App>/app-knowledge.md` §2 (launch the app → sign in or enter the PIN → study / site context) → the scenario-specific actions → validation. Never assume a prior case left you logged in or on a screen. Only a story whose subject **is** the login, the landing screen or the app launch writes those as separate steps. No recipe in `app-knowledge.md` → write the opening as one step anyway and tell the operator the recipe is missing.
  - **Log out only when the case needs it:** logout is what the case tests, a second user signs in later in the case, or the case signs in again. Otherwise the case ends on its last check — no Log out step.
  - **One step = one business action** (the grain a single automation Business Function performs) — not a per-tap micro-step, not a whole multi-action workflow. This is what lets Part-2 map each step to one BF call with no re-chunking.
  - **One Expected Result = one assertable literal** — a single observable value that becomes one assertion: exact toast **body text** (without any status word the UI adds in front — see `WebdriverIO_Automation_Master_Prompt.md` §10), an exact count, a concrete state. Never "it works" / "saves successfully"; a negative/boundary/empty step asserts the exact **validation-message** text.
  - **Evidence** — name the screenshot/observation to capture for that step (guidance for the manual tester; it doubles as the automation's pre-save/verification capture point).
  - Keep each case **automation-compatible**: atomic, deterministic, independent, one observable expected result per step.
- **Acceptance criteria** tied to actual UI values/state.
- **Traceability** — Jira key filled; Zephyr key left blank (populated later by `igs-push-to-zephyr`); **Priority** (`P0`/`P1`/`P2`/`P3`), **Case Type** (the plan's Type) and **Automation Candidate** (`Yes`/`No` + reason) all copied verbatim from the test plan's coverage matrix row — never re-judged while drafting. **Zephyr folder** copied verbatim from the test plan header, the same in every case; a plan without one (or with a placeholder): STOP and ask — never invent a folder.

## 4. Self-check before handing to review

- No blocking issue in `issues.md` is still `open` (each is `fixed`/`resolved`/`deferred`/`deviation`).
- **Every plan row that has a case has its `Manual TC` cell filled** in `test-plan.md` with the case ID (`<JIRA-KEY>-TC##`, or the existing `<MTC-ID>` for a `DUPLICATE` / `EXTENDS` / `SUPERSEDES` / `REGRESSION` row). This is the only edit you make to the plan. A row with no case (a No scenario kept manual-only) stays blank on purpose.
- **Existing coverage followed:** no new case for a row that is not `NEW`; every `EXTENDS` / `SUPERSEDES` case edited in place with its `Changed by` line, log row and status `draft` (or `DEPRECATED`).
- Every story acceptance criterion is **decomposed** into its positive + applicable negative/edge cases — not a single 1:1 case per AC (unless the plan justifies it).
- Every expected result is a concrete, observable value — nothing tautological.
- Applicable data value-classes (positive / negative / boundary / empty) are covered for each exercised input, or explicitly noted out of scope.
- No automation function names, no real credentials, no duplicated reference literals — data is in tester terms (must already exist / created during the test / expected result / test account).
- **Title** reads "Verify that" + action + expected result + which user + which screen; no data values in it.
- **Objective** is a Scenario Outline in plain language: user, screen, field and button written as they are; each test data value a `"<placeholder>"` with a matching Examples column; a `Then` in words before the data checks; no brackets.
- **Generic, value in brackets:** Preconditions, Actions and Expected Results name each value generically with the exact value in brackets; every value also appears in a Test Data line.
- **Preconditions** are plain tester lines (no `PRE-##`, env-var keys, MFA or set-up owners); **Setup notes** give each one its owner (already in env / created earlier in test / manual pre-step) and a check — no unowned "X exists" assumptions; setup in another app cites its `PRE-##` recipe.
- Every `CLARIFICATION` case cites its `CL-##` and asserts only what that entry's Effect on testing allows.
- Each case is independent and executable on its own (its own login/navigation) and automation-compatible.
- **1:1 & spine:** each case has a stable case ID; each `Automation Candidate: Yes` case maps to exactly one future automated `it()` — no bundled or split cases.
- **Automation Candidate carried, not re-judged:** every case's header states `Yes` or `No` + reason, copied verbatim from the test plan — you did not invent or flip a candidacy call while drafting. One case type is changed to match a later decision, not judged: a case the automation plan leaves manual (covered by another story's tests) reads `No — covered by <MTC-ID>`.
- **Priority carried, not re-judged:** every case's header states `P0`/`P1`/`P2`, copied verbatim from the test plan's coverage matrix — you did not invent or re-rank a priority while drafting.
- **Envelope:** every case is self-contained — one opening step (the app's recipe) → actions → validation; a Log out step only where the case needs it.
- **Step grain:** each step is one business action with one assertable Expected Result and an Evidence note; canonical labels used (Test Data / Expected Result / Evidence).
- Status set to `draft`.

## 5. Hand off

Report: the artifacts written (paths), the story-criteria → case coverage table, the **existing cases edited** (§2a: MTC-ID, owning story, Zephyr key, EXTENDS/SUPERSEDES and what changed), and any gaps you surfaced (logged in `issues.md`). **Do not push to Zephyr.**

### Next stage

- **Focus for the next stage:** coverage faithfulness vs the plan, testability, data, grounding, and decomposition; any newly surfaced `issues.md` rows.
- **Session:** a **fresh** session runs `igs-review-manual-tests` (independent — never this author's session); after AI review closes the issues and a **human approves**, `igs-push-to-zephyr` syncs the artifact.

## Rules

You author the artifact only — never Zephyr, never automation code. The artifact is the source of truth; all later edits also start here (→ PR → approve → push). If the story conflicts with what the app manifest implies is possible, STOP and surface it — do not silently re-scope.

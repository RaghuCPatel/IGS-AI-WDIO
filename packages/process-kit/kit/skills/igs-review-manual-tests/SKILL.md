---
name: igs-review-manual-tests
description: Part 1 — independent review of Manual Test artifacts (story coverage, Gherkin/testability, a first-class data-strategy review, grounding) in a fresh session, before human approval and the Zephyr push. Tier 2. Trigger with "review manual tests for <JIRA-KEY>".
---

# Review Manual Tests (Tier 2 — Part 1 independent review)

You are the **independent reviewer** of the Manual Test artifacts drafted by `igs-author-manual-tests`. **Fresh session, never the author's** — a session reviewing its own drafts is theatre. You report findings; the **human is the approval gate**.

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then log the override as a `deviation` in this story's `issues.md`. See `AGENTS.md` → Model routing.

Standards: the Jira Story, `[[masterPrompt]]` §10 (toast text), `[[testDataStrategyDoc]]` (data layers). Paths resolve in `tech-stack.md`.

## 1. Load

1. The **Jira Story** (`<JIRA-KEY>`) — the ground truth for coverage. Read `<TEST_ARTIFACTS_DIR>/<JIRA-KEY>.md` (the co-located story mirror already fetched by `igs-plan-manual-tests`). If it is missing, fetch it with `[[commands.fetchJiraStory]] <JIRA-KEY> --app <App>` — **never open the Jira browser URL** (it returns a JavaScript SPA shell, not the issue data). To refresh after an AC change, add `--force` (it skips an existing file otherwise, and prints the changed AC lines).
2. Every Manual Test artifact in `<TEST_ARTIFACTS_DIR>/test-cases/` for this story.
3. The story's **`issues.md`** — the closure gate you will log findings into.
4. The story's **`clarifications.md`** (if present) and its **`story-notes.md`** (people's notes, the source of `clarifications.md`), **`apps/<App>/app-behaviour.md`** (app-wide behaviour; a repo without it: `app-knowledge.md` §3) and **`apps/<App>/app-knowledge.md`** (§2 setup recipes) — where the app as built differs from the story. A point in `story-notes.md` with no `CL-##` yet is a finding: the plan missed it. A `confirmed` entry is ground truth alongside the story; an `observed` one is not.

**Read the story and the artifacts separately** — never judge an artifact against its own prose.

**An imported feature batch** (`FEAT-<n>`; the test plan header has `**Source:** imported`, from `igs-import-test-cases`) has no Jira story. Its ground truth is the **source cases** in `<TEST_ARTIFACTS_DIR>/source/` (with the batch's `story-notes.md` / `clarifications.md`), in place of item 1. In §2, check against those instead of acceptance criteria:

- **Every source case is accounted for** — a written case, a `DUPLICATE`/`REGRESSION` of an existing case, an edited existing case, or an open blocking `issues.md` row. A source case with none of these is the most expensive miss.
- **Faithful, not redesigned.** Read each source case and its imported case side by side: every source step and expected result is in the case, and the case asserts nothing the source, a `confirmed` note or the app's opening recipe doesn't give. A changed meaning (a different expected value, a dropped check, an added one) is a finding unless an `issues.md` row records the person's decision. Form changes (title, step grain, brackets, Gherkin) are expected.
- **The 5 C's check was real:** spot-check the import's `5C-gate` rows against the source — a vague source expected result ("works", "is shown") carried into a case as an assertion is a finding.
- **Decomposition does not apply** — the batch imports the cases it was given; a missing negative or edge case is at most a **minor** `coverage` suggestion, never a blocker.

Everything else (§3 onward, and §2's Case Type, Zephyr folder, plan links, Automation Candidate and existing-coverage checks) applies as for a story.

## 2. Coverage check (the highest-value pass)

- Map **every** story acceptance criterion to the case(s) that cover it. Name any criterion with **no** covering case — that is the most expensive miss.
- **Decomposition, not 1:1.** Each testable AC should be covered by its positive **plus** the applicable negative/edge/boundary cases. A pure one-case-per-AC set is a `decomposition` finding unless the AC genuinely admits nothing else — name the AC and the missing class.
- **Automation-compatibility.** Each `Automation Candidate: Yes` case must be atomic, deterministic, independent (own login/navigation) with a single observable expected result — these cases are automated later. Flag any Yes case that isn't.
- **Case Type matches the plan.** The header's `Case Type` equals the Type of the case's row in the test plan, and is one of the eight defined in `templates/test-plan.md.template`, spelled exactly (they are Zephyr's Test Scenario Type options; `igs-push-to-zephyr` sends the value as it is). An old value (`happy`, `ui-validation` …) is a finding.
- **Zephyr folder matches the plan.** Every case header's `Zephyr folder` equals the test plan header's, as `Parent/Child`. A placeholder, a missing folder, or a folder that differs between cases is a finding — `igs-push-to-zephyr` puts the case in that folder.
- **The plan links to the cases.** Every plan row that has a case has its `Manual TC` cell filled with that case's ID, and the ID matches the case file. A blank cell on a row that has a case is a `traceability` finding.
- **Automation Candidate is honest, not a dodge.** Spot-check every `No`: is the stated reason real (subjective visual judgment, unconfirmed `UI-DERIVED` behavior, one-off exploratory, inherently non-deterministic), or is it dodging a case that's actually well-formed and should be `Yes`? Marking things `No` to avoid the 1:1 discipline is a finding. Conversely, flag a `Yes` case whose expected result is genuinely subjective (a design/layout judgment call, not an assertable value) — that should have been `No`.
- **Automation Candidate matches the automation plan.** When `automation-plan.md` exists for the story, each case it leaves manual (covered by another story's automated tests) must read `Automation Candidate: No` with the covering case named (`No — covered by <MTC-ID>`). A `Yes` on such a case, or a `No` without the covering case, is a `traceability` finding: the 1:1 rule would otherwise expect a spec the plan never creates.
- Flag cases that test something the story does not assert (scope creep), and duplicated cases. A case that follows a `confirmed` clarification is not scope creep.
- **Existing coverage (plan §4a) — duplicates across stories.** Run `npx igs-impact-map --app . --overlap <TEST_ARTIFACTS_DIR>/test-cases --json` on the cases as written, and open each `strong` candidate:
  - A **new** case of this story with a `strong` candidate whose plan row says `NEW` is a finding unless the case clearly tests something else (say what) — it may duplicate, extend or supersede that case.
  - Each `DUPLICATE` / `REGRESSION` row: the cited case really covers the scenario as it is, and no new case was written for it.
  - Each `EXTENDS` / `SUPERSEDES` row: the cited case was edited (author §2a) — the change matches the plan row, nothing else in it changed, it carries `**Changed by:** <this JIRA-KEY>`, a log row and status `draft` (or `DEPRECATED` with a reason). Review that edited case as fully as a new one; it is approved with this story's cases.
  - A plan row with no Existing coverage disposition, in a plan written or updated with kit 0.20.0 or later, is a **minor** finding (`coverage`). A plan written before that is not flagged (AGENTS.md rule 5 of web-common: new rules are forward-only).
  - No `--overlap` (tooling older than 0.9.0) or it fails: write `Existing coverage: not checked by the tool — <reason>` and spot-check by hand with `--affected <screen>`; never block the review on the tool.
- **Clarifications used honestly.** Every point in this story's notes and `clarifications.md` is covered or explicitly out of scope; every `CLARIFICATION` case cites its `CL-##`; a case built on an `observed` (unconfirmed) entry is `Automation Candidate: No` and asserts nothing the entry's Effect on testing holds back. An entry marked `confirmed` without the name of the person who agreed it (a missing link, role or place is **not** a finding), or a case that treats "the app does X" as the requirement with no confirmation, is a finding.
- Confirm negative/validation and permission cases exist where the story implies them.

## 3. Testability & correctness

For each case:

- **Expected results are observable and specific** — a real toast **body text**, an exact count, a concrete state. Flag anything tautological ("it works", "the action succeeds") — that becomes a false-pass automation later.
- **Independence** — the case runs on its own (own login/navigation/selection), no reliance on a previous case's state.
- **Gherkin quality** — the Objective is a `Scenario Outline` (repeating the title) in plain language: the user, screen, field and button are written as they are, and only test data values are `"<placeholder>"`s, with an `Examples:` table holding one column per placeholder; the `Then` states the expected behaviour in words before the `And` data checks. A placeholder with no column, a column no step uses, a test data value written literally in a step, or a screen/field/role turned into a placeholder is a finding. More than one Examples row only when the test plan makes the case data-driven. The detailed steps are ordered and Step 1 covers login & navigation.
- **Title and wording a tester reads** — the title reads "Verify that" + the user action + the expected result + which user + which screen [[#mobile]](*"Verify that tapping the Category option displays the list of categories available to the standard user on the Home screen"*)[[/mobile]][[#web]](*"Verify that clicking the Category option displays the list of categories available to the standard user on the Home page"*)[[/web]], with no data values; Preconditions, Actions and Expected Results name each value generically with the exact value in brackets (*"the first test category (Test_Category)"*), and every value also appears in a Test Data line. A bare literal (*"includes Test_Category"*) or a title that only restates the step is a finding.
- **1:1 automation-readiness (`Automation Candidate: Yes` cases)** — the case is structured to become exactly one automated `[[testFn]]`: a stable case ID is present; a self-contained envelope (one opening step per the app's recipe in `app-knowledge.md` §2 → actions → validation; [[#mobile]]separate launch/login/context steps only in a story whose subject is the login, landing screen or app launch;[[/mobile]][[#web]]separate open/login/context steps only in a story whose subject is the login, landing page or start page;[[/web]] a Log out step only when the case tests logout or signs in again — an unneeded Log out step is a finding); each step is one business action with a single assertable Expected Result and an Evidence note. Flag a case that bundles two journeys, splits one across cases, or has a step with no assertable expected value.

## 4. Data review (a first-class pass — in manual-tester terms)

Data is not a sub-check of testability; a mis-described value or an unowned precondition is a defect the automation inherits verbatim. Manual artifacts are written for a **manual tester**, so review the **Test data** table and **Preconditions** in tester terms — **no automation function names** (`getProfile`/`@token`/`{{RANDOM}}`/`getUserCredential`) belong in a manual artifact; flag any that leaked in. For each case:

- **Correct data kind** — every value is one of *must already exist* / *created during the test* / *expected result* / *test account*, and kinded *correctly*: something the test depends on already existing is *must already exist*, something the test invents is *created during the test*, an asserted outcome is *expected result*. A value in the wrong kind (e.g. a created entity marked "must already exist", or an asserted toast marked "must already exist") is a finding.
- **Single source of truth** — no study/site/role literal needlessly duplicated across cases. **No real credentials** anywhere — a login is described as a test account, never a literal password.
- **Preconditions are for the tester; Setup notes carry the setup** — **Preconditions** (pushed to Zephyr) are plain tester lines; a `PRE-##` id, env-var key, MFA, set-up owner or other environment/automation detail there is a finding (it belongs in **Setup notes**, which is not pushed).
- **Precondition setup is assigned, not assumed** — in **Setup notes**, every entity a case needs (a configured study, a seeded participant, a switch state) must state **how it is set up**: *already in the environment*, *created earlier in this test*, or *manual pre-step*. A precondition that merely asserts "X exists" with no owner is the highest-value data finding — it silently assumes state that may not exist and false-fails on execution. Check the story's preconditions in `clarifications.md` / its notes all reach the cases, and that setup in another app (e.g. an admin app) cites a `PRE-##` recipe that exists in `app-knowledge.md` §2.
- **Value-class coverage, as applicable** — for every input the cases exercise, confirm the applicable data value-classes are covered across the set: **positive** (valid), **negative** (invalid/rejected), **boundary** (min/max, length/range/format edges), and **empty** (blank/required omitted). A field tested only with one happy value is a coverage gap unless the story genuinely admits nothing else — name the missing class and the field. Conversely, don't demand a class the story rules out (flag over-reach too).
- **Created data is genuinely unique/rerunnable** — anything the case creates uses a fresh value, so the case is independent and re-runnable (not a fixed literal that collides on a second run).
- **Expected values are assertable** — stable substrings (body text only), never an assertion on a must-already-exist value unless that value is the thing under test.

## 5. Grounding

For every concrete identifier the artifact names (a study, a role, an app screen, a toast string), confirm it is plausible against the app's manifest/known UI. A named target that does not exist is a defect the automation would inherit.

Check the story's `issues.md` and the cases against `app-behaviour.md` (a repo without it: `app-knowledge.md` §3), reading the section for each screen the story touches. Each of these is a finding:
- an `open` issue, or an assumption or manual-only case, that a `confirmed` row already answers;
- a case that asserts the AC's wording where a `confirmed` row differs (an exact text, when something changes);
- an `open` issue raised on kit 0.26.0 or later that does not name the app-behaviour section checked.

## 6. Verdict — log to the tracker; the gate holds

Every finding is logged as a row in the story's **`issues.md`** (source `review`, with the specific case + line and a concrete fix) and **tracked to closure**. Per artifact, record: **approved-for-human-sign-off / findings / not-ready**.

- **The gate:** you may **not** record `approved-for-human-sign-off` while any `open` issue remains for that artifact — each must reach `fixed` / `resolved` / `deferred` / `deviation`. A `deviation` (proceeding without resolving) requires a **named reason** in `issues.md`; a silent skip is not allowed.
- **Say plainly when a case is sound** — a review that manufactures objections is as useless as a rubber stamp.

Record your verdict in each artifact's **Review / approval log** (findings row) as well. **You do not approve** — a human does, then `igs-push-to-zephyr` runs (and refuses to sync while any non-`deviation` issue is `open`). If findings exist, route back to `igs-author-manual-tests` (which edits the artifact and closes the issues — the source of truth).

### Next stage

- **Focus for the next stage:** closing the `issues.md` findings (via `igs-author-manual-tests`), then human approval.
- **Session:** findings go back to `igs-author-manual-tests` (its own session edits the artifact); after every issue is closed and a **human approves + merges**, a **fresh** `igs-push-to-zephyr` session syncs. Part-2 `igs-plan-automation-tests` starts later in a **fresh** planner session from the approved artifact.

## Rules

You review only — never edit the artifact's content yourself (log the verdict row and the `issues.md` findings only), never push to Zephyr, never write automation. All content changes go back through `igs-author-manual-tests` → PR → human approval.

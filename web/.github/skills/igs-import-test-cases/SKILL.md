---
name: igs-import-test-cases
description: Part 1, the other way in — when there is no Jira story to plan from, turn existing test cases (one or many, for one feature; in Zephyr, in a Jira issue, in a file, or pasted) into a feature batch's canonical Manual Test artifacts, after a 5 C's check of every case. Tier 2. Trigger with "import test cases <Zephyr keys | Zephyr folder | Jira key | file> --app <App>" or "automate this test case --app <App>". Followed by igs-review-manual-tests → human approve → (optional) igs-push-to-zephyr → Part 2, exactly as for a story.
---

# Import Test Cases (Tier 2 — Part 1, the test-case way in)

The story way in is unchanged: a Jira story goes through `igs-plan-manual-tests` (its 5 C's check of the story) → `igs-author-manual-tests`. **This skill is for when the team has test cases but no story to plan from** — one case or a whole feature's worth, in Zephyr, in a Jira issue, in a file, or pasted into the chat. It does the work of those two skills for that input: it checks each case with the 5 C's, and writes the **same Manual Test artifacts** a story produces. From there everything is the story flow: `igs-review-manual-tests` (fresh session) → **human approval** → `igs-push-to-zephyr` (optional, see §8) → Part 2 (`igs-plan-automation-tests` reads the approved cases, never their source).

**You import; you do not redesign.** The source case's intent, steps, data and expected results are the coverage. You change their **form** (title, step grain, brackets, Gherkin, data kinds — the artifact standard), never their **meaning**. Anything that would change what the case tests is an `issues.md` row for a person to decide, never a silent edit. You do not add scenarios the source doesn't have (a gap you notice is a **minor** `coverage` row: a suggestion, not a case).

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then log the override as a `deviation` row in this batch's `issues.md`. See `AGENTS.md` → Model routing.

Paths/tiers resolve in `tech-stack.md`. Standards: `WebdriverIO_Automation_Master_Prompt.md`, `audit/test-data-strategy.md`. Writing rules for the cases: `igs-author-manual-tests` §3 (you follow them; they are not repeated here).

## 1. The batch — one feature, one folder

1. **One batch = one feature** (one screen or flow, one Zephyr folder). A single test case is a batch of one. Cases of two unrelated features are two batches.
2. **Batch ID `FEAT-<n>`** — the next free number for the app: list `apps/<App>/test-artifacts/FEAT-*` and take the highest `<n>` + 1 (`FEAT-1` when none). The folder is `<TEST_ARTIFACTS_DIR>` = `apps/<App>/test-artifacts/FEAT-<n>/`, and the cases are `FEAT-<n>-TC##`. This form is required: the impact map, the audit's test-title check and the Zephyr reporter read case IDs as `<KEY>-<number>-TC##`. **Never** use a Zephyr key (`T####` — `tech-stack.md` keeps that space for Zephyr) or a name (`FEAT-login`) as the batch ID; the feature's name goes in the plan's title.
3. **Ask the operator** the feature's name (the plan title) and the **Zephyr folder** the cases belong in (`Parent/Child`, an existing folder — as `igs-plan-manual-tests` §4; cases fetched from Zephyr show their folder in their source file: offer it, still confirm).
4. **Re-run on an existing batch** (more cases for the same feature, a source changed): use its folder and **update in place** — never recreate `test-plan.md`, `issues.md` or a case from a blank template; new cases get the next free `TC##`; IDs are never renumbered.

## 2. Load the source — keep a copy, never paraphrase from memory

Every source goes into `<TEST_ARTIFACTS_DIR>/source/`, so the reviewer reads exactly what you read. You never edit a source file after it is written — with one exception: **a real password, token or other secret is never committed.** Replace the value with `<removed: secret>`, tell the operator, and treat the field as "test account — no password".

| The cases are… | Load them with | What lands in `source/` |
| --- | --- | --- |
| **Zephyr test cases** (keys `<PROJ>-T####`, or a whole Zephyr folder) | `npx igs-fetch-test-cases <KEY>... --app <App> --batch FEAT-<n>` (or `--folder "<Zephyr folder name>"`) — read-only; it never writes to Zephyr | `<KEY>.md` per case: name, status, priority, folder, objective, precondition, steps table, custom fields |
| **A Jira issue** (a test-type issue, or an issue whose description holds the cases) | `npx igs-fetch-jira-story <JIRA-KEY> --out <TEST_ARTIFACTS_DIR>/source` — **never the Jira browser URL** (it returns a JavaScript shell, not the issue) | `<JIRA-KEY>.md` (it may also write a `story-notes.md` there: ignore it — §3 uses the batch's own) |
| **A file** (Excel, CSV, Word, PDF, Markdown, text) | the path the operator gives; copy it into `source/` unchanged and read it with the tool for its format | the file, as given |
| **Pasted text** | the chat | `pasted-<YYYY-MM-DD>.md`, word for word, headed `relayed by <name>, <date>`; show it and continue only after the operator says it is complete |

- A Zephyr step that reads `Call to test <KEY>` reuses another case's steps: fetch that key into `source/` too, and import its steps in place of the call.
- Fetch errors: `Missing Zephyr configuration` / `Missing Jira configuration`, `401`, `403` → **ENVIRONMENT → human** (never print a token); `404` → a wrong key: confirm it with the operator; `Not in project` → the key belongs to another Zephyr project than `ZEPHYR_PROJECT_KEY`: STOP and ask (cases are pushed back to one project).
- **One source case → one row per case** for the rest of the skill. Number the source cases (`S1`, `S2`, … in source order) and keep a reference to each: `PROJ-T123`, `cases.xlsx row 4`, `PROJ-45 § "Login cases" #2`, `pasted #3`.

Also load: `apps/<App>/manifest.yaml` and the app's Page Objects (grounding, §4 *Consistent*), `apps/<App>/app-behaviour.md` (app-wide behaviour, owned by the Product Owners; an app without it keeps these facts in `app-knowledge.md` §3) and `apps/<App>/app-knowledge.md` (`PRE-##` recipes, environment facts) — if either is missing, tell the operator a person can create it from its template in `templates/`, and `templates/test-plan.md.template`, `templates/manual-test.md.template`, `templates/issues.md.template`, `templates/story-notes.md.template`, `templates/clarifications.md.template`.

## 3. Feature notes — before the check (stop here until they are set)

Test cases go stale like stories do: the app changed after they were written, a precondition lives in someone's head. Create `<TEST_ARTIFACTS_DIR>/story-notes.md` from `templates/story-notes.md.template` (title: the feature; one "Story vs app" row per source case, its reference in place of the AC). Never overwrite an existing one. Then follow `igs-plan-manual-tests` §1a exactly — ask the operator *"Anything about these cases the source doesn't say — behaviour that changed since they were written (by whom, when, where), preconditions or setup, test data, dependencies, open questions?"* — and do not start §4 while the Notes status line is `not filled yet`. Write `clarifications.md` from the notes as `igs-plan-manual-tests` §2a does (`CL-##`, confirmed / observed / question).

## 4. The 5 C's check — every case, before writing any

A case that fails this check becomes a plausible-looking test that asserts the wrong thing. Check each source case against all five, plus the automation check:

| C | Check | Fails when |
| - | ----- | ---------- |
| **Clear** | Every step and expected result has one reading; screens, fields, buttons and roles are named | An expected result says "works", "is correct", "details are shown", "as expected"; a step could mean two actions; an element is named too loosely to match a label without guessing |
| **Concise** | One case checks one behaviour; one step is one business action | One case strings two unrelated journeys or outcomes together; a step does several actions with their own results |
| **Complete** | Preconditions, role, test data and an expected result for every step that can be checked are all there | A step has no expected result; the role or account is missing; data the case needs is not named; "and so on" |
| **Consistent** | Names match the app and each other; cases in the batch don't contradict each other or an existing case | A field/screen/button name differs from `app-behaviour.md` (or `app-knowledge.md` §3) or the Page Objects for the same thing; two cases expect opposite results for the same action; the impact map's `--overlap` (§5) finds an existing case asserting otherwise |
| **Correct** | The expected behaviour is plausible for this app as it is now | A result contradicts `app-behaviour.md` (or `app-knowledge.md` §3), a `confirmed` clarification, or what the operator confirms on the live app; the case describes another app or a removed feature |
| *Automatable* | *Decides only `Automation Candidate`* | *Needs a CAPTCHA/OTP/biometric with no test path, a physical action, a subjective judgement ("looks good"), data nobody can set up, or an external system the test can't control → `No — <reason>`. Never blocking.* |

- **Do a real grounding check, not a rubber stamp.** Search `apps/<App>/` (Page Objects, manifest), `app-behaviour.md` and `app-knowledge.md` for each literal screen/field/button name. A name that **conflicts** with what the app calls that thing is a *Consistent* failure. A name with **nothing** to match yet (a screen not automated before) is not a failure: note it as *not grounded yet* — Part 2's `TASK-PO` grounds it on the live app.
- **Outcome per case.** Each failure is an `issues.md` row (source `5C-gate`, ref = the case's `S#` and source reference): which C, which step, what is missing or ambiguous, what you need. **Blocking** when the case cannot be written without guessing (Clear, Complete, Consistent, Correct); the case is **not imported** until the row is `fixed` / `resolved` / `deferred` / `deviation` — the other cases go on. **Concise** is fixed by splitting: one source case becomes two or more cases, each mapped back to `S#` (a minor row records the split; the operator sees it in the hand-off).
- **Use the notes first** (as `igs-plan-manual-tests` §2): a gap a `confirmed` note answers passes (cite its `CL-##`); an `observed` note makes the case `Automation Candidate: No — unconfirmed, CL-##` with a minor row; an open question is blocking.
- **Then check `app-behaviour.md` before raising an issue** (as `igs-plan-manual-tests` §2; an app without it: `app-knowledge.md` §3). For each doubt, read the section for that screen or feature. A `confirmed` row that answers it passes the case (cite the row: heading and source) with no issue; where it differs from the source case's wording, the case follows the row and the difference is a `resolved` `issues.md` row citing it, so the reviewer and the person who wrote the case see it. An `observed` row counts as an observed note. Only a doubt no row answers becomes an `open` issue, and it names the section checked ("app-behaviour › <screen>: no row on <the doubt>").
- **A case can pass with noted assumptions** — the check surfaces every doubt; it doesn't demand a perfect case.

## 5. Write the batch's test plan — the import register

Write `<TEST_ARTIFACTS_DIR>/test-plan.md` from `templates/test-plan.md.template`, so every later skill and tool (review, push, the impact map, Part 2) reads a batch exactly like a story:

- Title `FEAT-<n> · Test Plan — <feature name> (imported)`. Header: `**Jira story:** \`FEAT-<n>\`` (the batch ID stands in for the story key) and the line `**Source:** imported — <the source references>`; the Zephyr folder from §1.
- **Scope:** the source cases; out of scope: anything they don't cover (no new scenarios — §intro).
- **Coverage matrix — one row per case to write** (a split case gives one row per part): Requirement / AC = `SRC <source reference>` (e.g. `SRC PROJ-T123`); Scenario = the case's intent; Source = `IMPORTED` (or `CLARIFICATION` when it rests on an unconfirmed note); **Type** one of the template's eight; **Priority** from the source when it has P0–P3 (a Zephyr priority is copied as it is), otherwise propose one and list it in the hand-off for the operator to confirm; Automation Candidate from §4; Preconditions and Data needs in tester terms.
- **Existing coverage — run it, it matters most here.** Imported cases often restate cases the app already has. Run `npx igs-impact-map --app . --overlap <TEST_ARTIFACTS_DIR>/test-plan.md --json` and give every row a disposition exactly as `igs-plan-manual-tests` §4a (`NEW` / `DUPLICATE of` / `EXTENDS` / `SUPERSEDES` / `REGRESSION`). A `DUPLICATE` gets no new case; an `EXTENDS`/`SUPERSEDES` edits the existing case as `igs-author-manual-tests` §2a describes, with `**Changed by:** \`FEAT-<n>\``.
- Create `issues.md` from its template (`**Story:** FEAT-<n>`, `**Jira:** — (imported batch)`) with the §4 rows; the plan's Open items lists their IDs. Status `draft`.

## 6. Write the cases

For each `NEW` row without an open blocking issue, write `<TEST_ARTIFACTS_DIR>/test-cases/FEAT-<n>-TC##.md` from `templates/manual-test.md.template`, following **`igs-author-manual-tests` §3 in full** (title "Verify that …", Scenario Outline Objective, Preconditions vs Setup notes, generic wording with the value in brackets, data kinds, opening step from the app's recipe, one business action and one assertable expected result per step, Evidence). Then:

- **Header:** `**Jira story:** \`FEAT-<n>\``; **Zephyr key:** the source's key when the case came from Zephyr (so the push **updates** that case — never a second copy), else blank; add `**Source:** \`<source reference>\`` under the Case ID line.
- **Faithful, line by line.** Every source step and expected result is in the case — merged into a business-action step, split into two, or reworded generically — and nothing is in the case that the source, a `confirmed` note or the app's opening recipe doesn't give. A source expected result that is not assertable (Clear failure) was resolved in §4 — never invent the value.
- **Traceability:** Jira `FEAT-<n> (imported — no Jira story)`, or the Jira key the cases came from; the plan row's Manual TC cell gets the case ID.
- **Review / approval log:** `<today> | import-test-cases (Tier 2) | draft | imported from <source reference>; <what was normalised: split, merged steps, wording>`.
- Status `draft`.

## 7. Self-check before hand-off

- Every source case is accounted for: written (case ID), `DUPLICATE`/`REGRESSION` of an existing case, an edited existing case, or held by an open blocking issue — none silently dropped, none invented.
- Every case's meaning matches its source; every normalisation is in its log row.
- No password, token or secret in `source/`, the cases or the plan.
- `igs-author-manual-tests` §4's checklist holds for every case written (title, Objective, brackets, Preconditions vs Setup notes, envelope, step grain, data kinds, Automation Candidate with reason).
- Batch ID is `FEAT-<n>`; case files `FEAT-<n>-TC##.md`; IDs never renumbered on a re-run.

## 8. Hand off

Report: the batch (`FEAT-<n>`, feature, Zephyr folder, source references), the **5 C's result per case** (pass / fail per C, with the `issues.md` rows), the **source → case table** (`S#` / source reference → `FEAT-<n>-TC##`, or the disposition and existing `<MTC-ID>`, or the blocking row), splits and priorities you proposed, `Automation Candidate: No` cases with reasons, and `CL-##` entries still `observed` or `question`.

### Next stage

- **Review:** a **fresh** session runs `igs-review-manual-tests` for `FEAT-<n>` (never this session) — it reviews against the `source/` files, not a story.
- **Human approval**, then PR merge.
- **Zephyr — offer it, never assume.** Cases fetched from Zephyr keep their key: the push **updates** those Zephyr cases with the approved artifact (text and steps are overwritten — the artifact is the source of truth from now on; say so). Cases that are not in Zephyr: offer `igs-push-to-zephyr` to create them, and push only when the operator says yes; without a key, their tests run but report no result to Zephyr.
- **Automation:** `igs-plan-automation-tests` from `apps/<App>/test-artifacts/FEAT-<n>/` — Part 2 is the same as for a story.

## Rules

- **The story flow stays as it is.** A Jira story still goes through `igs-plan-manual-tests`; this skill never replaces that, and never plans from a story.
- **Import, don't redesign** — form changes only; a meaning change is a person's call in `issues.md`.
- **The 5 C's check runs on every case before any is written.** A batch imported without it carries every vague expected result into a test that passes on nothing.
- **`issues.md` is the closure gate** — the same rules as a story's.
- **Never write to Zephyr or Jira here.** Fetching is read-only; the push is `igs-push-to-zephyr`'s, after approval.
- **No automation planning** — no layer tasks, BFs or selectors (Part 2's job).

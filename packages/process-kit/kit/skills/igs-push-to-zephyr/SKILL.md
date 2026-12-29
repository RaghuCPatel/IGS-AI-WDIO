---
name: igs-push-to-zephyr
description: Part 1 — sync an APPROVED, PR-merged Manual Test artifact to Zephyr Scale (upsert-by-zephyrKey), then write the returned Zephyr key back into the artifact for traceability. Tier 3. Trigger with "push <MTC-ID> to zephyr" or "sync <STORY-ID> manual tests to zephyr".
---

# Push to Zephyr (Tier 3 — Part 1 sync, artifact-first)

You sync an **approved** Manual Test artifact to Zephyr Scale. **The artifact is the source of truth; Zephyr is a downstream, traceability/validation record.** You never edit Zephyr by hand and you never edit the artifact's content from Zephyr — changes always originate in the artifact (→ PR → approved → then this sync).

**Tier guard (Tier 3).** If you are running as a stronger model than Tier 3 (a Tier-2 or frontier model), **stop, tell the operator, and get explicit confirmation** before proceeding — then log the override as a `deviation` in this story's `issues.md`. See `AGENTS.md` → Model routing.

This skill operationalises `[[zephyrReference]]`. API/auth details live there and in `tech-stack.md`.

## 0. Precondition — approved and merged only

- The artifact's **Status is `APPROVED`** (or `DEPRECATED`, see below) and its PR is merged. If not: **STOP** — nothing un-approved goes to Zephyr. A `DEPRECATED` case (retired through an approved PR) is only ever an **update** of an existing `zephyrKey`, to set Zephyr's Status to Deprecated; one without a key is never created.
- The story's **`issues.md` has no `open` non-`deviation` issue.** If one remains: **STOP** — the closure gate is not met.
- If a `zephyrKey` already exists in the artifact, this is an **update**; if blank, a **create**.
- **Branch (story push).** Run on the story branch `story/<STORY-ID>-<slug>`: after `git fetch origin`, check it out if it exists, else create it from `origin/[[defaultBranch]]` (which now holds the merged PR 1). The key write-back (§4) is committed there and goes to `[[defaultBranch]]` with the automation in PR 2 (AGENTS.md → Git), never in a PR of its own. Part 2 continues on this branch.
- **No duplicate creates.** Until PR 2 merges, a new key lives only on the story branch. Before any **create**, `git fetch origin` and search every remote branch for a key already written for the case: `git grep -nE "<PROJ>-T[0-9]+" $(git for-each-ref --format="%(refname)" refs/remotes/origin) -- "<TEST_ARTIFACTS_DIR>/test-cases/<MTC-ID>.md"`. A hit → **STOP** and report the branch and key: the case already exists in Zephyr (there is no DELETE). Push from that branch instead.
- **Project check.** Each app has its own Jira project, and its test cases live in that project's Zephyr space: the project key is the prefix of the story's Jira key (`<PROJ>-12` → keys `<PROJ>-T####`). If the key in `tech-stack.md`, the env or the script differs (a shared default project, another app's), or an existing `zephyrKey` has another prefix: **STOP** and report. A case created in the wrong project can't be deleted.
- **An imported feature batch** (`FEAT-<n>`, from `igs-import-test-cases`) has no story key: its project is `ZEPHYR_PROJECT_KEY`, and every existing `zephyrKey` in the batch must carry that prefix (else **STOP**). Before its first push, tell the operator once, and wait for a yes: cases fetched from Zephyr keep their key, so the push **overwrites those Zephyr cases' text and steps** with the approved artifacts; cases without a key are **created**. Push only the cases the operator says yes to — a case left unpushed keeps a blank key, and its test reports nothing to Zephyr.

## 1. Load

1. The approved Manual Test artifact(s) in `<TEST_ARTIFACTS_DIR>/test-cases/`, **and every case of an earlier story this story edited** — a case whose `**Changed by:**` line names this story (`npx igs-impact-map --app . --affected <JIRA-KEY>` lists them under Manual test cases; or search `apps/<App>/test-artifacts/*/test-cases/` for the line). Such a case went through this story's review and approval, so this story's closure gate covers it. It keeps its own Zephyr key, so its push is an **update** (it is never created again); its AC fields come from its own story's plan row, as for any case.
2. The story's `issues.md` — confirm the closure gate (above) is met.
3. `[[zephyrReference]]` — the script pattern, custom-field discovery, TLS note[[#zephyrOwnReference]], and any client capability that is still missing — if it says the upsert calls below don't exist yet, **STOP and report the gap**[[/zephyrOwnReference]].
4. `tech-stack.md` — project key, auth env-var keys ([[#zephyrPrompt]]`JIRA_AUTH_TOKEN`, `JIRA_HOST`, project key[[/zephyrPrompt]][[#zephyrOwnReference]]their names are in `[[zephyrReference]]`[[/zephyrOwnReference]]). **Never read or print the token value.**

## 2. Build the payload from the artifact (not from Zephyr)

Map the artifact → Zephyr fields, faithfully:

- **name** ← artifact title (the "Verify that …" text after `<MTC-ID> · `; the MTC-ID is not part of the name)
- **objective** ← the Gherkin Scenario Outline, keeping its lines and indentation, and its `Examples:` table rendered as an HTML `<table>` (cases written before kit 0.18.0 have a plain Given/When/Then block) (HTML-formatted per [[#zephyrPrompt]]the Zephyr prompt[[/zephyrPrompt]][[#zephyrOwnReference]]`[[zephyrReference]]`[[/zephyrOwnReference]])
- **precondition** ← the **Preconditions** section only. **Setup notes** (environment and automation detail: set-up owners, `PRE-##`, env-var keys, MFA) are never pushed
- **steps** ← each detailed step → `{ description, testData, expectedResult }` (OVERWRITE mode)
- **folder** ← the case header's **Zephyr folder** (`Parent/Child`), looked up by its path in the project's test-case folders. It must already exist — **never create a folder**. Not found, a placeholder, or a header written before kit 0.20.0 (`<App>-Automation`): **STOP**, ask the person which existing folder to use, and write the answer into every case header of the story (and the plan header) before pushing — that header edit is traceability metadata, like the key
- **status** ← the header's Status: `APPROVED` → `Approved`, `DEPRECATED` → `Deprecated` (Zephyr's third option, `Draft`, is never pushed: drafts don't leave the repo)
- **priority** ← the header's **Priority**, as it is (`P0`–`P3`)

Custom fields — the field names, and any value that is fixed per project, are in `[[zephyrReference]]`; the values come from the artifact:

- **Test Scenario Type** ← the header's **Case Type**, as it is (the Type glossary uses Zephyr's option names). An old value (`happy`, `ui-validation` …) is not mapped: **STOP** and report the case — it must be fixed in the artifact first
- **Automation Feasibility** ← **Automation Candidate**: `Yes` → Yes, `No — …` → No
- **Automated** ← Yes when a spec test's title carries `[<MTC-ID>]`, otherwise No. Re-run the push after PR 2 merges so it turns Yes; that re-run only updates Zephyr (every key is already in the files), so it needs no branch and no PR
- **AC** (multi-select) ← every `AC<n>` in the **Requirement / AC** cell of the case's plan row (the row named in its Traceability). No `AC<n>` there (a `CL-##`, `REQ` or a section such as Validations) → leave AC empty. An `AC<n>` above the project's highest option: **STOP** and report
- **Acceptance Criteria** (rich text) ← the text of those ACs from the Jira copy `<JIRA-KEY>.md`, as HTML, each prefixed with its number; with no `AC<n>`, the text of what the row cites instead (the `CL-##` entry in `clarifications.md`, or the Jira section)
- Fixed-per-project fields (e.g. Test Category) ← the value `[[zephyrReference]]` gives
- Any other **required** custom field ← discover valid options by probing existing cases (never guess — an invalid option 400s the whole POST). See [[#zephyrPrompt]]the Zephyr prompt Step 2.5[[/zephyrPrompt]][[#zephyrOwnReference]]`[[zephyrReference]]`[[/zephyrOwnReference]]
- Custom fields not listed here or in `[[zephyrReference]]` (a reviewer, a tag, a test level …) are **not sent**: on an update their current values are kept

### Text sent to Zephyr: HTML, no internal notes

Every free-text field you send (objective, precondition, step text, Acceptance Criteria) is **HTML** and carries **no internal audit notes**. Both come from `@igs/mobile-tooling` (0.17.0 or later), which the push script imports instead of hand-rolling regexes:

```js
import { markdownToZephyrHtml, stripInternalNotes } from "@igs/mobile-tooling/zephyr-text";
```

- `markdownToZephyrHtml(textOrLines)` turns markdown into HTML: links become `<a href>` (with `&` escaped once, never twice), `**x**` / `*x*` become `<strong>` / `<em>`, backticks and horizontal-rule lines (`---`, `***`) are dropped, and line runs become `<ul>` / `<ol>` / `<p>` blocks. It strips notes first.
- `stripInternalNotes(text)` removes the notes alone, for a field you build yourself. A parenthetical group, or one `;`-separated segment of it, is a note when it matches a clarification reference (`CL-<n>`), `confirmed:`, `relayed by`, `observed on qa`, a `*.png` name, `app-behaviour(.md)`, an issue reference (`I<n>`) or `Evidence:`. A group goes only if every segment in it is a note; real content in the same group stays. A trailing `Known defect I<n>: …` or `Evidence: …` tail is cut, then the leftovers (`()`, `; )`, double spaces, a space before punctuation) are cleaned up.
- A repo with other conventions passes its own `{ notePatterns: [RegExp…], tailPatterns: [regex source…] }` as the second argument. `{ strip: false }` turns stripping off (not for a push).

Stripping changes **only the text sent**. The artifact keeps its notes (clarification refs, evidence, issue references) as the audit trail, and you never edit it to remove them. A script that still sends raw markdown or notes is out of date: switch it to these functions before the push.

## 3. Upsert (create OR update in place)

**Confirm before writing.** Zephyr is shared and a test case can't be deleted. Before the first write, list every case this run will write: MTC-ID, create or update (with its key), title and folder. Then **wait for the operator's yes**. No yes → **STOP**. The yes covers that list only; a case added later needs a new one.

- **No `zephyrKey`** → POST `/v2/testcases` (create), then POST `/v2/testcases/{key}/teststeps` (OVERWRITE).
- **Has `zephyrKey`** → GET then PUT `/v2/testcases/{key}` (preserve required nested fields), then OVERWRITE steps. In the PUT, set status, priority and the custom fields of §2 over the ones from the GET, and keep every other custom field the GET returned as it is.
- Idempotent: re-running syncs the same case, never duplicates. Do this from the repo root; honour the corporate-TLS note in [[#zephyrPrompt]]the Zephyr prompt[[/zephyrPrompt]][[#zephyrOwnReference]]`[[zephyrReference]]`[[/zephyrOwnReference]] for that single invocation only.

## 4. Write the key back — traceability

For every newly created case, write the returned `zephyrKey` into the artifact's **Traceability** section and header, so the mapping is durable and the next sync updates in place. This write to the **artifact** is the only content change this skill makes, and it is traceability metadata, not test content.

**Also write the key into the plan.** In the story's `test-plan.md`, find the coverage-matrix row whose `Manual TC` cell holds this case's ID and append the key there, as `<MTC-ID> / <zephyrKey>`. This makes the chain AC → plan row → case → Zephyr key readable from the plan alone. On an update (key already present) leave the cell as it is. If no row holds the ID, report it; do not guess a row.

**If the case is already automated** (Part 2 ran before the push): find its JSON scenario under the app's data folder (`"id": "<MTC-ID>"`) and set that scenario's `"zephyrKey"` to the returned key, adding the field if it is missing. Change nothing else in the data file. Then put the key in front of that case's test title in its spec — `it("[<MTC-ID>]: … @<App>"` → `it("[T####] [<MTC-ID>]: … @<App>"`, the key without its project prefix (`[[masterPrompt]]` §2 R20) — or the Zephyr reporter sends no result for the test. That prefix is the only spec edit this skill makes: change nothing else in the spec, and leave a title that already starts with this key as it is (a different key there: STOP and report). No scenario with that `id` → nothing to do.

**Test suites.** If you prefixed any spec title and the repo has a `test-suites.json`, add those tests to it now: a keyed test that is missing from the list fails the repo's suite check. Run `npx igs-test-suites sync --keys <the full keys of the titles you prefixed, comma-separated> --dry-run` and check it lists exactly those keys, then run it again without `--dry-run`. The new rows go into the list's default suite; another suite is the operator's choice. **Check the diff:** `git diff test-suites.json` must touch only those rows; any other row added, moved or reformatted is a failure of this step, so restore the file (`git checkout -- test-suites.json`) and add the rows by hand, one per test, in the default suite. `--keys` needs tooling 0.15.0 or later (`node -p "require('@igs/mobile-tooling/package.json').version"`); an older `sync` ignores it and writes every missing key, so on older tooling add the rows by hand. Never run a bare `sync` here. No title prefixed, or no `test-suites.json`: nothing to do.

Stage the artifacts, `test-plan.md`, data files, specs and `test-suites.json` (if this step changed it) by name, never `git add -A`, and commit on the story branch: `chore(<STORY-ID>): Zephyr keys`. Pushing the branch is the operator's choice; **do not open a PR or ask for a merge** — the commit rides PR 2.

## 5. Report

Per case: created vs updated, the Zephyr key, folder, step count, and the status, priority, Test Scenario Type, AC, Automation Feasibility and Automated sent. Confirm every key was written back into its artifact, and name each data file whose `zephyrKey` you set, each spec title you prefixed and the keys you added to `test-suites.json` (and their suite). **Do not touch automation code** — that is Part 2; the `zephyrKey` field, the title's `[T####] ` prefix and the `test-suites.json` rows are the only exceptions.

### Next stage

- **Focus for the next stage:** Part-2 automation from the now-approved, synced artifact — which manual TCs to automate first, and any lead-time data/testids.
- **Session:** Part 2 starts later in a **fresh** `igs-plan-automation-tests` planner session (decoupled from Part 1), **on the same story branch** that carries the key commit. Nothing else carries from this sync session.

## Rules

Approved (or deprecated) + merged only. Artifact is the source of truth; Zephyr is never hand-edited. Content edits always start in the artifact (→ PR → approve → re-sync). Text sent to Zephyr is HTML with internal audit notes stripped (the artifact keeps them). Never print or commit secrets; auth is by env-var key. There is no DELETE for Zephyr test cases — never create throwaway cases to probe values; probe existing ones.

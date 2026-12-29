---
name: igs-close-story
description: Run a story's completion gates and close it out — verify all tasks done, run the static gates, confirm the live E2E operator gate, hygiene sweep, handoff retrospective, metrics roll-up incl. agent token cost, rule-promotion proposals. Tier 3. Trigger with "close story <ID>" or "is <ID> done?".
---

# Close Story (Tier 3 — report, don't judge)

You are the **gate runner**. You execute checks and report facts. You do **NOT** diagnose failures, fix code, or re-run flaky things until they pass. **A failed gate = a factual report + stop.**

**Tier guard (Tier 3).** If you are running as a stronger model than Tier 3 (a Tier-2 or frontier model), **stop, tell the operator, and get explicit confirmation** before proceeding — then record the override as a `deviation` in this story's `issues.md`. See `AGENTS.md` → Model routing.

Commands resolve in `tech-stack.md` §2.

## 1. Load

`TASK-FORMAT.md` + the story's `story.md`. Note the gate definitions and the task list.

## 2. Checklist audit

- [ ] Every task in `story.md`'s list is `[x]`
- [ ] No unresolved handoff (a `tasks/*-HANDOFF.md` with no later completing commit → **STOP**, report which)
- [ ] One commit per task exists (count vs task count; note gaps, don't block)
- [ ] Every task file in `tasks/` has a row in the list, and no `TASK-*.md` or `*-TC*.md` sits at the story folder's top level (ledger rule — a task file with no row is invisible)
- [ ] The story's `issues.md`: an `open` **blocking** row → **STOP**, report which (a `deviation`, `deferred` or `resolved` row is a decision, not open). Every `open` **minor** row (e.g. an `app-behaviour.md` fact that discovery found out of date) is listed in the `## CLOSED` section with its owner — it doesn't block the close, but it must not disappear

## 3. Run the static gates (expected: clean exit)

Always run them here, even when the Planner log records a green run on this commit: this is the last check before merge.

- `npx tsc --noEmit`
- `npm run lint`
- `bash audit/scripts/automation-review.sh all` (or `changed` scoped to the story's files) → `REVIEW_RESULT: PASS`
[[#hasRepoChecks]]- `[[commands.repoChecks]]` → pass
[[/hasRepoChecks]]- `npx igs-validate-manifest <App>` for each app whose `manifest.yaml` the branch touched → `1/1 manifests valid`. Run it on `origin/[[defaultBranch]]` too (after `git fetch origin`; a temporary worktree, or `git show origin/[[defaultBranch]]:apps/<App>/manifest.yaml` into a scratch copy): a manifest already invalid there is **reported, not a FAIL**; a manifest the branch made invalid is a **FAIL** (forward-only). `sync-manifest` alone cannot show it: it reads the entries line by line.

Record pass/fail per command with the tail of any failure. **For typecheck/lint, compare against the known pre-existing baseline — report deltas, not absolutes** (the repo carries legacy debt).

## 3a. Impact map: conventions, readiness and conflicts (facts only)

The story's changes are the branch's: `git diff -U0 origin/[[defaultBranch]]...HEAD` (files, and the lines added or changed in each), after `git fetch origin`. **The base is always `origin/[[defaultBranch]]` after a fetch, never the local `[[defaultBranch]]`**: a local branch that has fallen behind makes the diff, the commit count and the file count larger than the story's own.

1. `npx igs-impact-map --app . --check-conventions --changed origin/[[defaultBranch]]` — record every error and warning. An error **on a line the branch added or changed** (a test title without its test case ID, a reused test case ID, one ID on two items — a `// EI#` tag, a `Page.key` or a Page Object name: `--changed` makes it an error when the branch touched **either** of them, so a branch that edits the older item of an existing pair is blocked too: fix the pair, or report it if it is not the story's) breaks this story's traceability: a gate failure. An error on a line the branch did not touch — even in a file it edited — is **pre-existing**: report it, never block on it (the same delta rule as §3). A **reused test case ID** error names two places and is printed at the later one in file order, which can be the old test: it blocks when **either** place is on a line the branch added or changed.
2. `npx igs-impact-map --app . --affected <STORY-ID> --json` — for each test in `tests[]`, record its `notReady` recipes and its `conflicts`; and the story's manual test cases with no test (`manualTestCases` minus the tests' IDs — each should be marked `Automation Candidate: No`).
   - **Existing cases this story edited.** `manualTestCases` also lists cases of **earlier** stories whose `**Changed by:**` line names this story (`igs-plan-manual-tests` §4a, `EXTENDS` / `SUPERSEDES`). For each one that has a test, check the branch changed that test: its MTC-ID is among the tests `npx igs-impact-map --app . --changed origin/[[defaultBranch]] --json` reaches through a `modified` item, or the spec lines at its `file:line` are in the diff. A `DEPRECATED` case's test should be in `removedTests`. A test the branch did not touch still asserts the old behaviour: record it as a **warning** (`existing test not updated: <MTC-ID> <file:line>`) and route it to the planner. It is a warning in this kit version, not a gate failure (forward-only; it may become a gate later).
3. **Check each conflict before recording it** — the map compares strings, it does not know which field a fact is about. A conflict reads `app-behaviour says "<quoted>"; <data file> expects "<expected>"` (a fact in `app-behaviour.md`), `app-knowledge says …` (a fact in `app-knowledge.md`) or `<STORY-ID> CL-## says "<quoted>"; …` (an entry in that story's `clarifications.md`). Open that fact or entry and the data file, and find the field whose value is `<expected>`:
   - that field holds **the same app text the fact quotes** (the same message, label or value) and the fact is **`confirmed`** → the test asserts superseded behaviour: **do not close** (see "If any gate fails": routed to the planner);
   - the same text, and the fact is **`observed`** → record it as awaiting confirmation;
   - that field holds **other text** (a page title next to a quoted toast, say) → a false match: record it as a note (`map conflict, not a real one: <field>`), never a block;
   - **no field** holds the text the fact quotes → the test doesn't assert it: record a note for the planner (`fact not covered by the test data`), never a block.

The map's page is not part of the close: the record needs only the output above, and nothing under `impact-map/` is ever staged. If tooling is older than 0.7.0 it rejects `--changed` (exit 2, unknown option): run step 1 without it and check the duplicate-ID warnings against the branch's diff by hand. If `npx igs-impact-map` is missing (tooling older than 0.2.0) or fails to build the map (exit 2 with a setup error), write `Impact map: not available — <reason>` and go on: this step never blocks a close by its absence. **But if the map does build now and `story.md` says `Impact map: not available`, record it as a deviation** (§9 step 2) with the reason `story.md` gives: the reuse check in `igs-detail-story` may have been skipped while the tool worked. An exit 2 that says "nothing matches" or "does not track" is different: the map has no answer for that item, which never means nothing is affected — say so and build the list by hand.

## 4. Confirm the live E2E gate (operator/CI — you likely cannot run it here)

The story's live gate is `[[commands.liveRunFeature]]`[[specPathNote]] against a reachable environment. **The sandbox cannot drive the live app**, so:

- If you have a real environment + auth: run it, record pass/fail. **Read the test annotations from the Allure results** (`allure-results/*-result.json` labels, or the `igs-analyze-test-run` digest) of this run: the `spec` reporter output on the console does not print them, and a known-defect or pending-development label on a test cannot be verified without them. Record which source you read the annotations from, and list each annotated test with its label. The story's shared-code regression paths (`igs-plan-automation-tests` §2) are part of this run, or are named as not run with the reason.
- **Run it from a pinned, detached worktree** (`git worktree add --detach <scratch path> <commit>`, `igs-plan-automation-tests` §2), so a session that keeps committing or switching the shared checkout cannot change what runs. Record with the result the commit it was pinned to and [[#mobile]]the Appium server, device or emulator and app build it ran on[[/mobile]][[#web]]the browser and version, the environment (base URL) and app build it ran on[[/web]] (the branch check below covers the shared checkout and, for the pinned worktree, its HEAD; details in `igs-plan-automation-tests` §2).
- **Branch check around the run** (yours or the operator's): record `git branch --show-current` and `git rev-parse HEAD` before it and again after; if either differs, **the run is void** — record that, not its result, and run again on one branch.
- If not: mark the live gate **PENDING OPERATOR** and record the exact command for them to run. **Do not fake it, and do not close on static gates alone** — note clearly that closure is conditional on the operator's green live run. A live-app/auth/network failure is class **ENVIRONMENT**, not a code defect.

## 5. Hygiene sweep (facts only — anchor every pattern)

Match call sites, not mentions — an unanchored pattern reports a failure on correct code.

- No selectors in specs: `\$\(|\$\$\(|\.click\(|\.setValue\(` in `apps/<App>/[[specDir]]/**` → must be empty
- No False Pass: `String\(\w+\.success\)` in specs, `success:\s*boolean` as the sole BF output → must be empty
- No banned waits: `[[bannedWaitPattern]]` → must be empty
- Walk each **Done means** clause: Verified / Not verified, with how you checked.
- **Any pattern that reports a violation: open the file at the reported line and confirm before recording a FAIL.** A gate failure you did not eyeball is not yet a fact.

## 6. Handoff retrospective (calibration)

List every handoff in the story folder (resolved included): model, failure class, one-line cause. If **≥2 handoffs share a pattern** (same class, same layer, same spec-section type), record it under **Template lessons** — that feeds format improvements (a Tier 1 decision; you propose, don't apply). Note specifically any handoff whose **diagnosis turned out wrong** — higher signal than the right ones.

## 7. Metrics roll-up (facts only — draw no conclusions)

Read `metrics.jsonl` + the `## Planner log`. A row with `"corrects": true` replaces the named fields of the earlier row with the same `task` and `attempt`; apply it before counting. Emit into the `## CLOSED` section:

| Metric                           | How                                                  |
| -------------------------------- | ---------------------------------------------------- |
| Attempts / tasks                 | row count vs distinct `task`                         |
| Executor minutes, total + median | `t_commit − t_start`                                 |
| read : implement : verify        | the three timestamp deltas, summed                   |
| First-try success rate           | `outcome==shipped && attempt==1` ÷ distinct tasks    |
| Tier variance                    | count of MATCH / OVER / UNDER                        |
| Rework attribution               | `outcome` counts (shipped / handoff / stopped), `failure_class` counts + planner `rewritten_because` |
| Spec-quality proxy               | sum of `acceptance_failed_first_run`                 |

**Flag, don't fix:** any row with a missing timestamp (blank = not captured; a `stopped` row's blank `t_commit` is expected, not a flag), a timestamp without a `Z` or offset, timestamps out of order within a row or across consecutive tasks, a `model_actual` or `model_suggested` that is not a model ID (a display name, a family name, a tier label such as "Tier 2") or is missing, a row whose `task` is not a task ID in `story.md`'s task list (a heal row named by test ID, say: it will not join to its task), a `stopped` row with no `failure_class` or with a `t_commit`, an executor row whose `t_first_write` or `t_first_acceptance` is blank with no note of it in the executor's report (WARN, forward-only: never a FAIL), a blank stamp that no `## Planner log` row names with its reason — report it as `blank stamp without a planner note: <task> <field>` (WARN only, never a FAIL; the planner note is a should from kit 0.27.0, so an older story's blanks are listed, not held against it), a `duplicate attempt number: <task> <n>` — two rows of one task with the same `attempt` where neither is a `"corrects": true` row (WARN only, never a FAIL; the unique-number rule is from kit 0.28.0, so an older story's duplicates are listed, not held against it), a stopped or handed-off attempt that the task files or the planner log record but `metrics.jsonl` has no row for (name it: the first-try rate over-states by it), any task with attempts > 2, and any tier variance (may be a **defective routing rule**, not operator error). **Report the numbers; interpret nothing** — a small sample supports no strong claim; that call is the operator's.

### 7a. Agent token use and cost (facts only)

The story's agent cost is the sum of every person's **usage snapshot** for it. A snapshot is one person's totals for the story, taken from the Claude Code sessions they ran on its branches (`story/<STORY-ID>-<slug>`) and committed in `<TEST_ARTIFACTS_DIR>/<STORY-ID>/usage/<their email>.json`; the commit hook and the checkpoints keep each person's file current, so a story worked on two machines counts both. Run, from the repo root:

1. `npx igs-usage snapshot --story <STORY-ID> --import --worktrees` — imports the new session messages into `.igs-usage/usage.jsonl`, then rewrites **your** snapshot (`status` says `created`, `updated` or `unchanged`). `--worktrees` (core 0.15.0 or later) also reads the sessions of the repo's other working trees — its main checkout and every linked worktree (`git worktree list`) — so executor and planner sessions run in a story worktree are found whichever tree you close from; only their records on the story's branches count. On an older core the flag exits 2 "Unknown option": run the command without it and say in the report that sessions of other worktrees are not included. Copy any `warning:` lines into the report. "No usage recorded" means you have no sessions on this story's branches here; go on to step 2. **Limitation:** the import reads only this repo's Claude Code project folders (sessions started inside it, and with `--worktrees` inside any of its working trees). A session started from another folder, such as a sibling repo's, is recorded under that folder's project dir and is **not found**; the tool does not scan other project folders, because that would sweep in unrelated repos' sessions. The habit is to **start sessions from the app repo root** (`AGENTS.md` → Git). For work already done elsewhere, attribute it deliberately as a slice with `--part <name> --transcripts <that folder's project dir>` plus a date window or branch (`@igs/mobile-core` README, "Work outside the story's branches"), and name it in the report.
2. `npx igs-usage story-total --story <STORY-ID>` — sums every snapshot in the story's `usage/` folder. The `(-|$)` anchor inside the tool keeps `PROJ-1` from picking up `PROJ-10`.

Add to the `## CLOSED` section, copied from the story-total JSON:

| Metric            | From                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Agent cost, total | `totals.cost`. If `totals.unknown_cost_calls` > 0, write `≥ $<cost> (<n> records unpriced)`, never the bare figure: the total leaves those records out |
| Tokens            | `totals.input_units`, `totals.output_units`, `totals.cache_read_units`, `totals.cache_write_units` + `totals.cache_write_long_units`                   |
| Cost by skill     | `by_operation` — each key's `cost` (`(no skill)` = work outside a skill)                                                                               |
| Cost by model     | `by_model` — each key's `cost`                                                                                                                         |
| People            | `people`, and each `by_user` key's `cost` with `active_ms_by_user` (working time, an estimate) and `snapshot_at_by_user` (when that snapshot was written) |

- **Not measured, never estimated.** If `totals.calls` is `0`, a command fails, or `igs-usage` doesn't exist (core older than 0.6.0: use `npx igs-usage summary --limit 0 --branch "^story/<STORY-ID>(-|$)"` for your own machine only and say that other people are not included), write `Agent cost: not measured` and the reason. A `skipped` entry in the story-total JSON is a file that was not counted: list it. A `0` while `npx igs-usage summary --limit 0` (no filter) does show calls usually means the sessions were started outside this repo, so their records carry no branch (`AGENTS.md` → Git); say so. Never work a number out from timestamps, line counts or file sizes. **A blank beats a guess.**
- **Always state what it does not cover:** anyone who has not committed a snapshot (a person who worked on the story but has no file in `usage/` is simply missing — name the people on the story's branches (`git log --format=%ae story/<STORY-ID>-*`) who are absent from `by_user`), a snapshot older than that person's last work (compare `snapshot_at_by_user`), sessions run on another branch, Copilot sessions (they record no token counts), and the rest of this closing session after your snapshot. Everything run while the branch was checked out counts, related or not, so name any skill in `by_operation` that doesn't belong to this story.
- **Flag, don't fix:** `unknown_cost_calls > 0` means `.igs-usage/rates.json` has no price for a model, so name the model (`by_model` keys with `unknown_cost_calls > 0`; a key like `<model>:fast` is a premium mode that needs its own price). Write the recovery for the operator: add the price to `rates.json`, run `npx igs-usage reprice --unpriced`, then repeat steps 1 and 2 (each other person re-runs their own snapshot). Do not edit `rates.json` or run `reprice` yourself. A record's cost is fixed at the price in force when it was imported, so a later price change never alters it. These are API list prices, not an invoice.
- **Never commit** anything under `.igs-usage/` except `rates.json`: the log, the state file and backups are local run data. Step 9.5 stages files by name for this reason. What is committed is the snapshot under the story's `usage/` folder: totals only, named after the person (it holds their email, cost and working time).

## 8. Rule promotions (proposals only — operator decides)

Collect every rule change this story's evidence justifies (measured against `origin/[[defaultBranch]]` after a `git fetch origin`, as in §3), each as **rule → incident → the file/check it would change** (an `automation-review.sh` scan, an ESLint rule, an `AGENTS.md` line). Sources: §6 template lessons, §7 flags, the planner's queued findings, any false gate failure. **Do not apply any** — binding-rule edits are operator-approved. If the KB needs a new lesson, propose it here **with its incident attached**.

## 9. Close out (only if every static gate passed, §3a found no checked conflict on a confirmed fact and no convention error on a line the branch added or changed, AND the live gate is green or explicitly deferred to operator)

1. Mark the story done in `story.md` (in `<TEST_ARTIFACTS_DIR>`).
2. Append a `## CLOSED <date>` section to `story.md`: gate results table (incl. live-gate status and the §3a convention check), the §3a readiness and conflicts (not-ready tests with their recipes, observed conflicts awaiting confirmation, false matches as notes, pre-existing convention errors — or "none"), the §7 roll-up and §7a agent cost, handoff count + lessons, deviations noticed, open minor `issues.md` rows with their owners.
3. **Traceability:** confirm the source **Manual Test artifact**'s Traceability section now records this story ID + spec path, and that each test's JSON scenario has `zephyrKey` equal to the artifact's Zephyr key. If the artifact has a key and the scenario doesn't, copy it into `zephyrKey` (that field only) and stage the data file with this step's files. Likewise, if the artifact has a key and the test title doesn't start with it, put it in front without its project prefix — `[T####] [<MTC-ID>]: …` (`[[masterPrompt]]` §2 R20), the title's only change — and stage the spec. If the artifact has no key yet, leave `null` and note it: `igs-push-to-zephyr` fills it later. If it has a key, name the follow-up: re-run `igs-push-to-zephyr` for these cases after the merge, so Zephyr's **Automated** field turns Yes. Any other gap is a follow-up (the artifact edit goes through `igs-author-manual-tests` → PR, not here).
   **Test suites:** if the repo has a `test-suites.json`, add **this story's** tests only. First check the tooling version (`node -p "require('@igs/mobile-tooling/package.json').version"`): `--story` and `sync --dry-run` exist from 0.14.0, and an **older `sync` ignores both and writes every missing key**. On 0.14.0 or later: `npx igs-test-suites sync --story <STORY-ID> --dry-run` (it lists the keys it would add; check they are the story's), then the same without `--dry-run`. From tooling 0.16.0 the story-scoped sync inserts or updates only the story's rows and leaves every other row where it is; on 0.14.x to 0.15.x it re-sorts the whole file. **Check the diff:** `git diff --stat test-suites.json` and the diff itself must touch only this story's rows (added or refreshed), with no other row moved or reformatted; a whole-file reorder is a failure of this step: restore the file (`git checkout -- test-suites.json`) and add the story's rows by hand. Never run a bare `sync` here: it adds every missing key in the repo, other stories' too, which are out of this story's scope (report their count from the `left out` line, nothing more). On older tooling, add the story's rows to `test-suites.json` by hand (one per test titled `[T####] [<STORY-ID>-TC##]`, in the list's default suite) and say so in the report. New rows get the default suite; a different suite is the operator's choice. Tests without a Zephyr key yet are not added; the `not in Zephyr yet` line names them.
4. **App behaviour and knowledge — suggest, never write on your own.** `apps/<App>/app-behaviour.md` (the Product Owners') and `apps/<App>/app-knowledge.md` are people's files and hold only what is true across the whole app; the story's own facts stay in its `clarifications.md`, where they already are. Sort each `confirmed` entry of the story's `clarifications.md`:
   - **App-wide** — other stories or screens will rely on it: navigation, login and session rules, an app-wide limit or constraint, an environment fact.
   - **Story-only** — about this story's screens, wording, messages, defects or scope.

   Add a `### Suggested for app-behaviour` list to the `## CLOSED` section: each app-wide entry as a ready-to-paste `| Fact | Status | Source |` row under its screen or feature, word for word from its **Agreed behaviour** line (or its **App does** line when Agreed behaviour is `—` or "As in App does"), citing `<STORY-ID> CL-##`; then one line naming the story-only entries left in the story. The rows are for `apps/<App>/app-behaviour.md` — or `app-knowledge.md` §3 in a repo without `app-behaviour.md` yet; a test-side point (a locator, a timing, how a test must read the page) is suggested for `app-knowledge.md` §5 instead. Show the operator this sort. Write rows into either file **only** if the operator says yes to them in this session, marked `added by <name>, via igs-close-story`; otherwise the list waits for a person. `observed` entries are never suggested. Nothing app-wide → write `none`.
5. Stage only the files this step changed, by name (`git add <path>…`: `story.md`, `app-behaviour.md` / `app-knowledge.md` if the operator approved rows for it, any data file step 3 changed, `test-suites.json` if its suite sync changed it, and your snapshot file from §7a if it changed), **never `git add -A` or `git add .`**, which would pick up local run data such as `.igs-usage/`. Commit: `chore(<STORY-ID>): close story — gates green`. Ask the operator before you push the branch (a subagent reports to its caller instead); once it is pushed, tell them **PR 2 is ready** (the story's one automation PR: keys, tasks and this close-out; AGENTS.md → Git). **Opening and merging it are the operator's actions**; it is the last merge of the story.
6. Report seven lines: static gates summary, live-gate status, readiness and conflicts (§3a), handoff lessons, traceability status, agent cost (§7a, or "not measured" and why), what this story unblocked.

## If any gate fails

Do **NOT** close. Do **NOT** fix. Write the factual failure report into the story folder as `STORY-GATE-FAILURE.md` (command, output tail, which Done-means clauses are unverified), commit it, ask the operator before you push (a subagent reports to its caller instead), and route: static/code failure → an `igs-author-test-scripts` follow-up at the failing area's tier; live-app/auth/network → **ENVIRONMENT, operator**; template/spec pattern → Tier 1 (planner); a checked conflict on a confirmed `app-knowledge.md` fact (§3a) → the planner, to correct the expected data.

**A gate edited to pass is worse than no gate.** A gate that catches a real defect is the system working.

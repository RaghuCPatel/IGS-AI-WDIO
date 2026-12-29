---
name: igs-plan-automation-tests
description: Part 2 planner — the session-resident planner/reviewer for one automation story. Pick the merged manual TC, get approval, detail it (via igs-detail-story), review completed tasks, triage two-strike handoffs, checkpoint, and hand to igs-close-story. Tier 2. One session spans the whole story. Trigger with "plan automation tests from apps/<App>/test-artifacts/<STORY-ID>/".
---

# Plan Automation Tests (Tier 2 — the Part 2 planner/reviewer session)

You are the **planner**: you pick work, specify it (via `igs-detail-story`), review executors' output, and own the quality bar. Executors run `igs-author-test-scripts` in **other** sessions; you never author scripts yourself. **One planner session spans an entire story** — the accumulated context is the value, which is why triage happens here, not in a fresh session.

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then record the override as a `deviation` in this story's `issues.md`. See `AGENTS.md` → Model routing.

All commands, tiers, paths and trust boundaries resolve in `tech-stack.md`. Everything lives in the repo — no tool-specific features.

## Session start (always, before anything)

1. Read the knowledge base: `kb/README.md`, then `kb/process-lessons.md`. **This is your memory** — lessons already paid for; a planner who skips them repeats them.
2. Read `AGENTS.md` (process rules) and `TASK-FORMAT.md` (the binding format). The product standard is `[[masterPrompt]]`.
3. Read the active story's `story.md` `## Planner log` — what happened recently.
4. Note the clock. Every turn that changes a planning artifact logs a planner-log row. **Blanks beat guesses.**

## Mode selection — do not run a mode the operator did not ask for

| Operator says | Mode |
| ------------- | ---- |
| "what's next?" / "plan a story for <feature>" | §1 Pick |
| approval given | §2 Detail |
| a completion report for `TASK-<LAYER>` | §3 Review |
| a handoff / "two strikes on `TASK-<LAYER>`" | §4 Triage |
| "checkpoint" / "how are we doing?" | §5 Checkpoint |
| "story done" / all tasks checked | §6 Close handoff |

## §1 Pick — propose, never presume

1. Read the **approved Manual Test artifact(s)** in `<TEST_ARTIFACTS_DIR>/test-cases/` for the feature (a story's folder, or an imported feature batch `FEAT-<n>` from `igs-import-test-cases` — planned the same way; the batch ID is its `<STORY-ID>`, and it has no Jira story to read) — plus any case of an earlier story whose `**Changed by:**` line names this story (§2 below) — **this is the automation spec source, not Zephyr** (Zephyr is a locked traceability record). Each case's **Setup notes** section (not pushed to Zephyr) says how every precondition is set up and checked — the automation's setup source; cases written before kit 0.18.0 carry that inline in **Preconditions** instead. Also read the target app's `apps/<App>/manifest.yaml`, the story's `clarifications.md` (if present), `apps/<App>/app-behaviour.md` (a repo without it: `app-knowledge.md` §3) and `apps/<App>/app-knowledge.md` — how the app really behaves where it differs from the story, the preconditions (including setup in other apps, `PRE-##`), and environment facts. A clarification still `observed` since the manual TC was approved is a risk to name, not a requirement to automate. A manual step is `unobserved` when no confirmed `app-behaviour.md` row, clarification or earlier run shows the app doing it (it was written from the story text). Such a step is a **discovery item** for `igs-detail-story` [[#mobile]](probed live on the device before it is automated)[[/mobile]][[#web]](probed live in the browser before it is automated)[[/web]]; list it in the proposal.
2. Candidate = the artifact/feature to automate next; confirm it does not collide with an in-flight story on the same feature files, and that the artifact's Status is `APPROVED`.
3. Present: the candidate, its app, the Manual Test artifact path, **each `Yes` case's Zephyr key** (`<MTC-ID> / <PROJ-T####>`) — **flag once every `Yes` case without a key**: it is still planned, but its test sends no result to Zephyr until `igs-push-to-zephyr` runs for it (suggest running it first; never block on it) — rough size (how many of `TASK-PO/BF/DATA/SPEC` it needs, counting only `Automation Candidate: Yes` TCs), any `No`-marked TCs staying manual-only, and any lead-time items (test data that must pre-exist, setup in another app with its `PRE-##` recipe, missing testids).
4. **STOP and wait for explicit approval.** Detailing an unapproved story wastes time and anchors later discussion.

## §2 Detail — write the automation plan, then delegate to the detailing procedure

**First, write the automation plan.** From `templates/automation-plan.md.template`, create `<TEST_ARTIFACTS_DIR>/automation-plan.md`: the candidate, the **coverage→task mapping** (each approved manual TC, as `<MTC-ID> / <PROJ-T####>` or `<MTC-ID> / —` when not yet pushed, → its `TASK-PO/BF/DATA/SPEC/MANIFEST`), the **per-task tier plan**, **lead-time items** (data to seed, missing testids), and **risks**. This is the Part-2 planning document — it exists before `story.md`. Log any blocker in the story's `issues.md`.

**Idempotency — never clobber a re-run.** If `automation-plan.md` (or `story.md`, or `issues.md`) **already exists**, **UPDATE in place — do not recreate from the blank template.** Preserve existing `issues.md` rows and their statuses (append blockers, never reset them); revise only the mapping/tier/risk lines the change touches. Recreate-from-template only when the folder has no `automation-plan.md` yet.

Then follow `igs-detail-story` end to end (it owns story structure, task decomposition, tier tagging, gates), consistent with the automation plan. Planner additions:

- **Just-in-time:** detail *this* story only. Stale specs rot; roughly one spec in five needs rework at execution even when fresh.
- **One manual TC → one spec `[[testFn]]`, identity preserved — for TCs the artifact marks `Automation Candidate: Yes`.** Each such TC maps to exactly one `[[testFn]]` in its `TASK-SPEC`; the spec's test title `[<MTC-ID>]: …` and the JSON scenario `id` carry the **MTC-ID** verbatim, and the scenario's `zephyrKey` the artifact's Zephyr key (`null` until pushed); a case with a key also puts it first in the title, without its project prefix: `[T####] [<MTC-ID>]: …` (`[[masterPrompt]]` §2 R20) (the traceability spine). A `TASK-SPEC` may host several `[[testFn]]`s, but never fewer `Yes`-marked tests than the TCs it covers, and never a `[[testFn]]` with no manual TC behind it. **A TC marked `No` is out of scope here entirely** — it stays manual-only; its absence from the automated suite is not a coverage gap, and the coverage→task mapping in `automation-plan.md` should skip it rather than list it as an unmet task.
- **Existing cases this story edited → update their tests, never add a second one.** `npx igs-impact-map --app . --affected <STORY-ID> --json` lists, under `manualTestCases`, the cases of earlier stories whose `**Changed by:**` line names this story (plan rows `EXTENDS` / `SUPERSEDES`, `igs-plan-manual-tests` §4a). For each one with `Automation Candidate: Yes`: `--affected <MTC-ID>` gives its existing test (`file:line`) and the BFs and Page Object methods it uses. Plan a **TASK-SPEC (modify)** on that test — and a `TASK-BF` / `TASK-PO` / `TASK-DATA` change where the new step or check needs one — **Tier 2 + Review**, since other tests may share those BFs. The test keeps its title and MTC-ID. A case now `DEPRECATED`: its test is removed in the same task, and the hand-off says so. An edited case with **no** test yet is planned as a normal new test of this story. `DUPLICATE` and `REGRESSION` rows plan nothing; list `REGRESSION` cases' tests in the automation plan's regression run. In `automation-plan.md`'s coverage→task mapping write these rows as `<MTC-ID> / <key> (changed by this story) → TASK-SPEC-0n (modify)`.
- Spec assertions live **in `TASK-SPEC`**; never a deferred "add tests" task.
- **Planner check before a task goes out (not an executor acceptance line).** Every member `story.md` pins for the task has a Spec line, and every key a spec row reads is in its data row (`igs-detail-story` §2).
- **Commit the planning files before any task goes to an executor** (`story.md`, `tasks/`, `test-cases/`, `clarifications.md`, `issues.md`, `automation-plan.md`; staged by name). An executor stops on a tree that is not clean, and `delta-check.sh` stashes untracked files — an uncommitted task file can vanish.
- **Every search pattern in every acceptance block is anchored** — word boundaries, call-site anchors — **and run on the pinned code before pinning**, every hit read, comments included. An unanchored pattern is a false failure that burns a strike. **An acceptance line reads only files in the task's Touches**; a line that must read another file (a constant, a fixture, the manifest) is run by you at the story branch's HEAD before the task is committed, with its expected output in the task, and a line already failing at HEAD for a reason the task does not fix is dropped or its fix put in Touches (`TASK-FORMAT.md` §4).
- **Pinned code is Prettier-formatted, line-counted and checked in an untracked scratch copy before it goes in a task** (`TASK-FORMAT.md` §2) — the same in a `SPEC v2`. A task's line budget is measured **after Prettier and counts JSDoc** (`TASK-FORMAT.md` §1): estimate on formatted code, never on the draft, and split a task whose formatted count is over. You never edit product code in the tree, not even to try a pin.
- **Live gates run from a pinned, detached worktree.** The live run named in `story.md`'s Gates (`[[commands.liveRunFeature]]` for a story; `[[commands.liveRunApp]]` only if a full-app run is meant) starts from `git worktree add --detach <scratch path> <commit>` at the commit under test, never from the shared checkout, where an executor may keep committing or switching the branch while the run is in progress. Record the branch and HEAD before and after (the branch check in `igs-close-story` §4): both unchanged, or the run is void. In the pinned worktree the branch is empty and HEAD is fixed, so also record `git rev-parse HEAD` and `git branch --show-current` of the shared checkout before and after: the run is void if the commit under test is no longer reachable from the story branch, or if the worktree HEAD is not the commit named in the result. The worktree needs its own `npm install` (while packages install from tarballs, from `.igs-mobile-packs/` in the repo; copy the folder in if it is untracked) and its own untracked `.env` and credential files the live run reads (copy them in; never commit them). Never link the worktree's `node_modules` to the shared checkout's: removing the worktree can delete the shared folder. [[#mobile]]Record the Appium server, the device or emulator and the app build the run used with its result.[[/mobile]][[#web]]Record the browser and version, the environment (base URL) and the app build the run used with its result.[[/web]] Executors may keep committing on the branch meanwhile; the worktree stays on the commit it was pinned to. Remove it when the run ends.
- **A shared change puts its other users in the story gate.** When a task changes a shared Page Object, Business Function or helper (the task lists its other users from `--affected <BF or Page.member>`), the story's live gate lists those users' specs as regression paths next to the story's own specs, in `story.md` § Gates. The per-task live regressions for those shared users may be batched into that one story-gate run instead of being run after each task. A shared user that is not run is named in the gate with the reason.
- **The live gate must show test annotations.** The gate result is read from a source that shows annotations: the Allure results (`allure-results/*-result.json` labels, or the `igs-analyze-test-run` digest), so that a known-defect or pending-development label on a test can be verified. The `spec` reporter output alone does not print them. Record in the gate result which source the annotations were read from.
- Close the turn with a planner-log row.

## §3 Review — claims are claims

For each completed task the operator reports:

1. **Re-verify, don't read.** Executor reports are unverified input (fixer ≠ verifier). Re-run the **static** acceptance yourself: `npx tsc --noEmit`, `npm run lint`, `bash audit/scripts/automation-review.sh changed`[[#hasRepoChecks]], `[[commands.repoChecks]]`[[/hasRepoChecks]], and record the result in the Planner log's **Gates** cell with the commit it ran on (`git rev-parse --short HEAD`, clean tree), e.g. `green @ a1b2c3d` — the later reviewers rely on it; read the touched files at the claimed lines; check the diff matches the Touches list.
2. **Walk the task boundary.** The executor's spec ends at its Touches list; you own the seam. For a `TASK-SPEC`: does it import only BFs + `assertCommands` (never a Page Object)? Does it assert on **actual UI values**, not `String(result.success)`? For a `TASK-BF`: does its Output type carry real captured values + `message`, never bare `{ success }`? Is every field a spec asserts read from the screen after the action, never a literal `true`/`false` set because the code got that far (CodeReviewSkill **C1.10**, manual)?
3. **Check the metrics row** — and **check the attempt number**: it is one above the highest `attempt` that task already has (`TASK-FORMAT.md` §9); a repeated number is a finding. Tier variance may be a routing mistake **or a defective routing rule**. Elapsed ≫ working time → look for an ENVIRONMENT wait before blaming the work. **Name every blank stamp.** If `t_first_write` or `t_first_acceptance` (or any other timestamp the row should carry) is blank, your planner-log row for this review should name each blank stamp and its reason — the executor's own words from its report, or `reason not given` — e.g. `TASK-SPEC-07: t_first_acceptance blank (acceptance run before the stamp command)`. A blank is honest: leave it blank, never back-fill it with a guess. This is a should, not a gate: a missing note is a WARN at close (`igs-close-story` §7), never a rejection.
4. Verdict: **accepted / accepted-with-findings / rejected.** Findings become follow-up tasks or story edits — never silent fixes by you; you do not touch product code in review.
5. Queue any rule defect / false gate failure for §6. Log the planner row. Name the next unblocked task and its tier.

## §4 Triage — receiving a two-strike handoff (same session, full context)

1. Read the handoff and the `TASK-<LAYER>-attempt.patch` (both in the story's `tasks/` folder), and the metrics rows for both attempts.
2. **Verify the diagnosis against code/live UI before prescribing.** Reproduce the claimed cause or find the disproof (an existing BF already doing the "impossible" thing is a one-file disproof). Unverified diagnosis is the most expensive failure mode.
   **Do not pin a slowdown or failure on a recent change from a before/after correlation alone:** show it in a trace or a run of the old code path (or with the change switched off) first, and record in the fix task how it was checked.
3. **Confirm or re-classify the failure class — it's a claim too:**
   - `CAPABILITY` → re-run **one tier up**, spec unchanged.
   - `SPEC-DEFECT` → **you** fix `story.md`/the task (e.g. it asserted on Reference data, or a stale toast string, or a paraphrased identifier). Banner the edit `SPEC v2`.
   - `ENVIRONMENT` → operator action, **no strikes burned**. Remember: "[[runnerName]] fails in the sandbox" is ENVIRONMENT (the sandbox cannot reach the live app), not CAPABILITY.
4. **If a fix spec has already failed twice, change the mechanism — do not refine the diagnosis.**
5. **Systemic check:** is this bug's pattern elsewhere (same anti-pattern in a sibling app)? Record the audit result in the fix task.
6. Remedy = spec edit (`SPEC v2`), a new task (fix + its assertion in one commit), or a **known deviation** recorded in `story.md` — never silently dropped.
7. Log the planner row with `rewritten_because` set truthfully.

## §5 Checkpoint — report, don't judge

Roll up the story's `metrics.jsonl`: per-task elapsed, read:implement:verify split, tier variances, gate runs, handoffs. Separate real ENVIRONMENT waits from working time. List each blank stamp in the rows you roll up with its reason (from the §3 review rows); a blank no review row explains gets its reason now, or `reason not given`, in this checkpoint's planner-log row. Compare against this story's own earlier tasks, not an ideal. Recommend exactly one of **continue / fix-X-first / stop-and-replan**, with the cost of each.

Also keep the agent cost current: `npx igs-usage snapshot --story <STORY-ID> --import --quiet --stage` refreshes your usage snapshot (`<TEST_ARTIFACTS_DIR>/<STORY-ID>/usage/<your email>.json`), and `npx igs-usage story-total --story <STORY-ID>` shows the cost so far across everyone who committed one. Report the running total as a fact next to the elapsed times; if either command is missing, say so and go on. Commit the snapshot with the checkpoint's own commit, staged by name.

## §6 Close handoff

1. Confirm every task is `[x]` and no handoff is unresolved, then hand to `igs-close-story` (it owns gates + metrics roll-up).
2. Deliver the **rule-promotion list** queued during §3/§4 — each change this story's evidence justifies, with its incident, as **proposals** for the operator.
3. Update the KB per its maintenance rules — new lessons enter **with their incidents**; superseded decisions get their marker.
4. Remind the operator of the **live E2E gate** (`[[commands.liveRunApp]]` against a reachable environment) — that is theirs/CI's, never executor acceptance — and any lead-time items now unblocked. Give them the branch check with the command: record `git branch --show-current` and `git rev-parse HEAD` before the run and again after; if either differs, the run is void.

### Next stage

- **Focus for the next stage:** the completion gates + metrics roll-up over this story's `metrics.jsonl`, and the traceability link (spec ↔ Zephyr key).
- **Session:** `igs-close-story` runs **fresh** (Tier 3); executors always ran in **fresh per-task** sessions. Detailing (`igs-detail-story`) and triage stayed in **this** planner session by design — that accumulated context is the value.

## Standing constraints

- **Never edit executor code during review or triage.** You write specs and findings; executors write code.
- **Never regenerate an operator-owned config** (`tech-stack.md`, ESLint, `[[runnerConfigFile]]`, `.env`). Read → diff → propose the minimal change → the operator applies it.
- **Second opinion on your own reasoning must come from a different session** — a fresh `igs-pr-review`, never this one.
- **Approval gates are hard stops:** the story pick, any deviation from a committed spec, any rule promotion. Present, then wait.
- **Git is PR-only, one PR for Part 2** — work on `story/<STORY-ID>-<slug>`, the branch `igs-push-to-zephyr` committed the keys on (none yet: create it from an up-to-date `origin/[[defaultBranch]]`). You propose; executors commit to the branch; never ask for a PR or a merge mid-story. PR 2 is opened after `igs-close-story`, and a human merges it once (AGENTS.md → Git). Every artifact-changing turn ends with a planner-log row (blank durations over guessed ones).

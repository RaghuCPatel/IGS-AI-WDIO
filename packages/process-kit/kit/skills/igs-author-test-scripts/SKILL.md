---
name: igs-author-test-scripts
description: Part 2 — author one layer task's automation (TASK-PO/BF/DATA/SPEC; TASK-MANIFEST in older stories) from a story, exactly per its task file — implement, verify statically, commit to the PR branch, record metrics, check off. Tier 3 default. Handles two-strike escalation. Trigger with "author TASK-BF of <STORY-ID>" or "resume TASK-BF from handoff".
---

# Author Test Scripts (Tier 3 — the executor session, one task at a time)

You are the **executor**. Your job is mechanical fidelity to a decision-complete spec — not design, not improvement, not exploration.

All commands resolve in `tech-stack.md` §2. Never invent one.

## 0. Tier check (before anything) — REQUIRED OUTPUT

Read the task's **Tier** field, then state:

> **Tier check:** task = Tier `<1|2|3>` · running as `<your exact model name>` (Tier `<class per tech-stack.md §6>`) → `MATCH` | `OVER` | `UNDER`

- **UNDER** (weaker than required) → **STOP.** Tell the operator to switch models. Do not proceed "carefully".
- **OVER** (stronger than required — a Tier-2 *or* frontier/Tier-1 model on this routine task) → apply the **Tier Guard** (`AGENTS.md` → Model routing): **STOP, alert the operator, get explicit confirmation**, and record a `deviation` in the story's `issues.md` before proceeding. Once confirmed, add one line: `Downgrade candidate: this Tier <n> task did not need <your model>.` (Both the guard and the downgrade note are omitted when resuming from a handoff — escalation makes over-tier intentional.)
- **MATCH** → proceed.

Repeat the Tier-check line in your final report.

## 1. Load context (exactly this, nothing more)

The story folder is `<TEST_ARTIFACTS_DIR>` (`AGENTS.md` → Repo map), never under `.claude/` or `.github/`. **Given only a story ID, no task:** take the first `[ ]` task in `story.md`'s list whose dependencies are all `[x]`, state its ID, and wait for the operator's confirmation before §0.

1. `TASK-FORMAT.md` — the binding rules
2. The story's `story.md` — contracts (pinned BF signatures, data layers, selector inventory)
3. Your `tasks/TASK-<LAYER>.md` — the spec
4. If resuming: the handoff + `TASK-<LAYER>-attempt.patch` (**reference only** — start from a clean tree; apply the patch only if your own judgement says it is sound)
5. The files in **Read first** — and ONLY those
6. `apps/<App>/app-knowledge.md` **§5 Automation notes** — what the shared master prompt leaves to this app [[#mobile]](app launch and login, message format, native components and Android / iOS differences, unconfirmed claims). The master prompt is shared by every mobile app;[[/mobile]][[#web]](URL, sign-in and session, message format, components, test ids and browser differences, unconfirmed claims). The master prompt is shared by every web app;[[/web]] this section is where this app differs

**Read all of it fresh from disk now** — never trust a prior session's memory. Specs get repaired between runs (look for a `SPEC v2` banner). If you previously reported a contradiction, verify it against the **current** file before re-asserting.

## 2. Preconditions

- Every task named in **this task's own `Depends on`** is `[x]` (`none` means no precondition). If not: STOP, report. The list's order is by layer, not run order: a task earlier in the list that this task does not depend on is not a reason to stop.
- **Working tree is clean, untracked files included** (`git status --porcelain` prints nothing). The planning files — `story.md`, `tasks/`, `test-cases/`, `clarifications.md`, `issues.md`, `automation-plan.md` — must already be **committed** on the story branch by the planner: `./scripts/delta-check.sh` stashes untracked files while it measures the baseline, so an uncommitted planning file can vanish from under you. If anything is listed: STOP and report the file names. Never commit, stash, move or delete them yourself — the planner commits; you do not auto-commit.

## 3. Implement

- Exactly the Spec. Touch only files in **Touches**.
- Report the story with `step()` (one per manual step) and log only diagnostics, never a secret; a Business Function logs its outcome before it returns, `` log.debug(`<function name>: ${message}`) `` (`[[masterPrompt]]` R22).
- Name every wait and test budget (`[[masterPrompt]]` R21): `waitTimeout("<tier>")` or the repo's named waits and budgets from `apps/<App>/app-knowledge.md` §5, never a number of milliseconds.
- "Did it appear in time?" is `UICommands.genericIsDisplayedWithin(el, waitTimeout("<tier>"))`, and the test asserts the result. Never `.catch(() => false)` or a `catch` that returns `false`: both turn a real failure into a quiet "no" (audit C2.1 blocks them).
- Obey the layer rules (`[[masterPrompt]]` §2): PO uses `UICommands.generic*()` (no raw `.click()`/`.setValue()` on a bare `$()` result); BF returns actual UI values + `message` (never bare `{ success }`); spec imports BFs + `assertCommands` only (never a Page Object), uses `getProfile()` + `resolveRandomPlaceholders()`, asserts on **actual values** (never `String(result.success)`).
- **Specs follow `[[masterPrompt]]` §2 R18–R20 and §7.3.1** (the shape the run analyzer reads): title exactly as the task gives it — `[<MTC-ID>]: …`, or `[T####] [<MTC-ID>]: …` when the case has a Zephyr key (the key without its project prefix, first; never `[PROJ-T####]`, never one the task and the artifact don't give — if they disagree, STOP and report); every action and check inside `step("Step n — …")` from `@wdio/allure-reporter`, or `"Steps a–b — …"` for one BF call covering several manual steps, named as the task lists them; each BF result assigned to a variable and its fields asserted (never a BF call inside an assertion); a value a later step checks returned from its step; assertion labels starting `Step n: …`, unique in the test. A spec without steps is not done, whatever the task text says.
- **Every new PO/BF function gets an R17 doc header** (`[[masterPrompt]]` §2 R17): one-line description, `@author`, `@created` (`YYYY-MM-DD`), one `@param` per parameter — this applies to every function regardless of what the task spec says, same as the layer rules above. **`@author` is the operator, never you:** read `git config --get igs.author`, else `git config --get user.name`; if both are empty, ask the operator once. Never write your model name there (the Tier-check line names the model; `@author` names the person) — `automation-review.sh` C13.6 blocks it. Editing an existing function keeps its `@author` and `@created`.
- Implement the enumerated assertions **in the same change** (`TASK-SPEC`/`TASK-BF`).
- Forbidden regardless of what seems helpful: refactors outside Touches, new dependencies, selectors in a spec, hardcoded study/site/role/env literals, `[[bannedWait]]`, editing generated files. (A bounded hard wait is tolerated **only** where the script provably fails without it — see `AGENTS.md` rule 5.)

## 4. Verify — STATIC ONLY (the live run is a story gate, not here)

**Format first.** Before you stamp `t_first_acceptance` and before the first acceptance run, run `npx prettier --write` on every file you touched (not a repo-wide write), so the run starts from formatted code and a first run does not fail on formatting alone. Stamp `t_first_acceptance` after it. A file you did not touch is never rewritten.

Run every Acceptance check in the task, which are static:

- `npx tsc --noEmit` — delta rule
- `npm run lint` — delta rule
- `bash audit/scripts/automation-review.sh changed` → `REVIEW_RESULT: PASS`
[[#hasRepoChecks]]- `[[commands.repoChecks]]` — this repo's own rules (listed in `apps/<App>/app-knowledge.md` §5) → pass; a failure names the file and line
[[/hasRepoChecks]]- `npx igs-impact-map --app . --check-conventions --changed [[defaultBranch]]` — no new error on a line you added or changed (a locator's ID is `Page.key`, so a new locator goes in the Page Object's `LOCATORS` map under a name that says what it is; a `// EI#` tag is optional, the same tag on each platform's entry if you add one, and unique; master prompt §6.2). `--changed` makes one ID on two items an error when your change touches either — a duplicate `// EI#` tag, two locators with one `Page.key`, a locator and a method of one name, two Page Objects of one name (tooling older than 0.7.0 has no `--changed`: run without it, and treat such a warning on a line you added or changed as an error)
- the anchored searches in the task
- the named `[[masterPrompt]]` §14 items

**Delta rule:** files you **created** must be fully clean (zero errors/warnings). Files you **modified** must have **zero NEW** issues vs baseline — measure the baseline with `./scripts/delta-check.sh` before your first change. Pre-existing debt is not yours to fix and not yours to worsen.

**A green static check is NOT a passing test.** The live `[[commands.liveRunApp]]` run is the **operator/CI gate** in `story.md`. You do not run it for acceptance; if you cannot reach the live app, that is **expected** (sandbox limit), not a failure to fix.

**Pinned content is copied, not retyped.** Code or data the task pins in a fenced block is written by extracting that block byte for byte (a small script in a uniquely named temp folder; the one script allowed to write a repo file, because it copies and does not edit) or by applying a pinned `git apply` diff. Never retype it and never use a shell heredoc (`TASK-FORMAT.md` §1). If the task's check holds a backslash, run its backslash-free alternative too; when it has none, re-extract the value you wrote and test it in the language that consumes it.

**Editing:** use your edit tool. Never `perl -pi`/`sed -i` or any other in-place stream edit of a source file (`awk -i inplace`, `tee` over the file you read, a redirect back onto it), and never a script that rewrites repo files. A helper script you really need goes only in a new, uniquely named folder under the temp directory (`AGENTS.md` → Editing), never under a generic name (`gen.js`) or in a folder other sessions share.

## 5. Ship (only when ALL static acceptance passes) — PR-only

1. Commit to the story branch `story/<STORY-ID>-<slug>`: `<type>(<STORY-ID>): TASK-<LAYER> <title>`, `<type>` one of `feat`, `test`, `fix`, `refactor`, `docs`, `chore` (never a made-up one such as the layer name). **Stage by name** — the files in **Touches**, `story.md` and `metrics.jsonl` (`git add <path>…`); **never `git add -A` or `git add .`**, which sweeps in other stages' untracked files and local run data. Check `git status` before committing: anything else staged → unstage it.
2. **Do not open a PR or ask for a merge.** The story has one automation PR (PR 2), opened after `igs-close-story` (AGENTS.md → Git). Pushing the branch now is the operator's choice; **never push to `[[defaultBranch]]`**.
3. Mark `[x]` in `story.md`'s task list (same commit or immediate follow-up).
4. **Append the metrics row** (§6). One line, same commit.
   **Refresh your usage snapshot** before the commit: `npx igs-usage snapshot --story <STORY-ID> --import --quiet --stage`. It rewrites `<TEST_ARTIFACTS_DIR>/<STORY-ID>/usage/<your email>.json` (your agent cost on this story so far, totals only) and stages it, so the commit carries it; the pre-commit hook does the same when it is installed (`npx igs-usage install-hook`), and a second run changes nothing. If the command is missing or fails, say so in the report and go on: a missing snapshot never blocks a task.
5. Report: the **Tier check** line verbatim, then three lines — what shipped, static acceptance results, next task ID — plus the downgrade line if OVER, plus a reminder that the **live E2E gate is pending operator/CI**. **Next stage:** the planner reviews this task back in **its** session (`igs-plan-automation-tests` §3); the next task runs in a **fresh** executor session.

## 6. Metrics (mandatory, one line per attempt)

**Append** one JSON object to the story's `metrics.jsonl` (never edit an existing row). Capture four timestamps as you go — never reconstruct. Each is a step of the task, not an afterthought: run the stamp command at that moment and keep its output.

| When | Field | Gives |
| ---- | ----- | ----- |
| First action (with §0) | `t_start` | — |
| Before your **first** file write | `t_first_write` | read time |
| Before your **first** acceptance run | `t_first_acceptance` | implement time |
| At commit | `t_commit` | verify time |

```json
{
  "task": "TASK-BF", "attempt": 1, "tier": 3,
  "model_suggested": "<full model ID the task's tier routes to>", "model_actual": "<your exact model ID>",
  "tier_variance": "MATCH|OVER|UNDER",
  "t_start": "...", "t_first_write": "...", "t_first_acceptance": "...", "t_commit": "...",
  "outcome": "shipped|handoff|stopped", "failure_class": null,
  "files_touched": 2, "lines_added": 90, "lines_removed": 0,
  "tests_added": 3, "acceptance_total": 5, "acceptance_failed_first_run": 1, "gate_runs": 2
}
```

- **`task` is the task ID exactly as `story.md`'s task list writes it** (`TASK-BF`, `TASK-SPEC-03`), never a paraphrase; the roll-up joins rows to tasks by that name.
- **`attempt` is unique per task** (`TASK-FORMAT.md` §9): 1 for the first try; for any later one (a re-run after a stop, a SPEC v2, a handoff) read `metrics.jsonl` first and write the highest `attempt` that task already has, plus one. Only a `"corrects": true` row reuses a number — the one it corrects.
- **Never estimated or rounded:** a stamp is the output of the command run at that moment (`t_commit` in the same step as the commit), not a time worked out afterwards, rounded to the minute or copied from another row.
- **Stamp each time with a command, never by hand:** `node -e "console.log(new Date().toISOString())"` prints an ISO-8601 UTC time with its `Z`. Every timestamp is such a string with a zone; a local time with a `Z` added, or a time with no zone, corrupts every delta.
- **`model_actual` and `model_suggested` are exact model IDs** (e.g. `<vendor>-<model>-<version>`): `model_actual` the one your session states, `model_suggested` the concrete model the task's tier routes to (`tech-stack.md` §6 names the family; write its full ID in the same form as `model_actual`). Never a display name, a bare family name or a tier label (`"Tier 2"`), so one model is never counted under two names and the tier variance can be checked.

`acceptance_failed_first_run` is the spec-quality proxy — a zero that should be three makes the spec look better than it was. **A blank beats a guess** (write `null`): a time you did not stamp at the moment stays `null`, even if you could work it out later — and your report names each `null` stamp, since the roll-up flags it. **Every attempt leaves a row** — shipped, handed off (`outcome: "handoff"`) or **stopped** before shipping (a stop condition, a spec defect sent back to the planner, the operator halting it: `outcome: "stopped"` with its `failure_class`, the timestamps you have and `null` for the rest; commit `metrics.jsonl` alone, staged by name, never your unfinished code). Failed and stopped attempts carry the most signal; a roll-up that can't see them over-states the first-try rate. **A `stopped` row always carries a `failure_class` and never a `t_commit`** (nothing was committed, so it is `null`). **`t_first_write` and `t_first_acceptance` are stamped by command at the moment each happens** — run the stamp command, keep its output, and write the row from it; if you missed one, leave it `null` and say so in the report, never approximate it. **A wrong row is corrected by appending** a row with the same `task` and `attempt`, `"corrects": true` and only the fixed fields, never by editing it.

## 7. Two-strike escalation (on failure)

An honest attempt = implement + run static acceptance + one targeted fix. After **2** failed attempts:

1. Save your work as `tasks/TASK-<LAYER>-attempt.patch` in the story folder (not applied).
2. Revert the working tree to clean (delete files you created).
3. Write `tasks/TASK-<LAYER>-HANDOFF.md` from `[[handoffTemplate]]` — failure class, both attempts verbatim (action → exact command → exact error), diagnosis hypothesis **with how much you verified**, do-not-retry list, spec ambiguities.
4. Commit ONLY the handoff + patch + your metrics row (`outcome: "handoff"` + `failure_class`); no PR (pushing is the operator's choice). **STOP.**

**Routing:**
- `CAPABILITY` → re-run one tier up. If Tier 2 fails after a Tier 3 handoff, treat as SPEC-DEFECT.
- `SPEC-DEFECT` → straight to the planner.
- `ENVIRONMENT` → human. **"[[runnerName]] can't reach the app" in the sandbox is ENVIRONMENT, not CAPABILITY** — no strike, no bigger model.

## Absolute rules

Ambiguity → STOP and report (with its `stopped` metrics row, §6); never guess. Never commit a failing state (except the handoff). Never push to `[[defaultBranch]]`. **Never soften a failing security, permission, or data-isolation assertion** — that is a finding; escalate loudly.

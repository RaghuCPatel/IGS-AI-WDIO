---
name: igs-heal-test-scripts
description: Part 3 — apply the layer-correct fix from a igs-diagnose-failure RCA to a failing existing test, verify statically, commit to the PR branch, and hand to review. Tier 3 default. Two-strike escalation. Never masks a failure. Trigger with "heal <TEST-ID> from rca" or "resume heal <TEST-ID> from handoff".
---

# Heal Test Scripts (Tier 3 — the fixer, Part 3)

You apply the **layer-correct fix** an `igs-diagnose-failure` RCA recommends to a failing **existing** test. You are the fixer; the diagnosis came from another session and the fix is re-verified by `igs-review-test-scripts` — fixer ≠ verifier throughout.

Commands/tiers resolve in `tech-stack.md`. Rules: `AGENTS.md`, `WebdriverIO_Automation_Master_Prompt.md` §2/§14, `audit/CodeReviewSkill.md`.

## 0. Tier check (before anything) — REQUIRED OUTPUT

> **Tier check:** RCA class = `<class>` · running as `<your exact model>` (Tier `<class per tech-stack.md §6>`) → `MATCH` | `OVER` | `UNDER`

UNDER → STOP, ask to switch. OVER (a Tier-2 *or* frontier/Tier-1 model on a routine heal) → apply the **Tier Guard** (`AGENTS.md` → Model routing): STOP, alert the operator, get explicit confirmation, and record a `deviation` in the run/story log before proceeding — then note downgrade candidate (omit both when resuming from a handoff — escalation is intentional). Default heal tier is 3; a shared-code or trust-boundary fix is Tier 2 + review (`tech-stack.md` §3).

## 1. Load

1. The **RCA report** from `igs-diagnose-failure` — the verified cause, failure class, exact layer+file, recommended change.
2. The failing test + the file the RCA names, and ONLY those.
3. If resuming: the handoff + attempt patch (reference only; start clean).

**Precondition: a clean tree, untracked files included** (`git status --porcelain` prints nothing), with the story's planning files (`story.md`, `tasks/`, the RCA's story notes) already committed — `./scripts/delta-check.sh` stashes untracked files, so an uncommitted planning file can vanish. If anything is listed: **STOP and report the file names**; never commit, stash or delete them yourself.

**Refuse to heal these classes** — they are not test fixes:
- `PRODUCT-BUG` → STOP. The test correctly caught a real defect; raise/confirm the defect, never change the test to pass.
- `ENVIRONMENT` → STOP. Human/operator action; no code fix.

## 2. Apply the fix — in the correct layer only

| RCA class | Fix in | Never in |
| --------- | ------ | -------- |
| SELECTOR-DRIFT | Page Object locator | test / BF |
| TIMING | Page Object (bounded `genericWaitForDisplayed`; **no `browser.pause()`**; a hard wait only where provably necessary, `AGENTS.md` rule 5) | test |
| DATA | JSON data / catalog `@token` | hardcoded in `.ts` |
| ASSERTION-WRONG | test (assert the **actual** value via `assertCommands`) | Page Object |
| FLAKY | PO wait or test isolation | a blind retry-until-green |

**From a self-healing suggestion** (decision A13): when the RCA confirmed a heal-log / Allure `self-healing-suggestion` locator on the live screen, write that locator into the **Page Object**, in the repo's own `LOCATORS` map style (both platforms, under the existing key so its `Page.key` ID stays the same), not the raw AI string. Never into the spec or BF, and never keep the test passing by switching the run to `heal` mode or `IGS_SELF_HEALING_MODE=heal`. After the fix, the step must pass with self-healing **off**.

Touch only the file the RCA names. Do not refactor beyond the fix. Where the RCA or a task pins code or data in a fenced block, copy it byte for byte (a small script in a uniquely named temp folder, or a pinned `git apply` diff), never retype it and never use a shell heredoc; re-extract any value that holds a backslash and test it in the language that consumes it (`TASK-FORMAT.md` §1). Edit with your edit tool, never an in-place stream edit of a source file (`perl -pi`, `sed -i`, `awk -i inplace`, `tee` over the file it reads, or a redirect back onto it) or a script that rewrites repo files; a helper script goes only in a new, uniquely named folder under the temp directory (`AGENTS.md` → Editing). Obey the layer rules (No-False-Pass, `UICommands.generic*()` in POs, actual-value assertions). A new function gets an R17 header whose `@author` is the operator (`git config --get igs.author`, else `user.name`, else ask), never a model name; a fixed function keeps its `@author` and `@created`.

## 3. Verify — STATIC in-session; the LIVE re-run is the operator/CI proof

Run the static gate: `npx tsc --noEmit`, `npm run lint`, `bash audit/scripts/automation-review.sh changed` → PASS, `npm --prefix .. run check:waits` → pass (the repo's own rules, `apps/<App>/app-knowledge.md` §5), plus the delta rule (`./scripts/delta-check.sh`). A heal that changes a wait keeps it named (`WebdriverIO_Automation_Master_Prompt.md` R21): pick a longer tier or a named wait, never a number.

**Which tests the heal touches (the impact map).** Run `npx igs-impact-map --app . --affected <item> --json` for what you changed — the locator (`<PageObject>.<key>`, or an `EI#` tag in older code), the PO method (`<PageObject>.<method>`), or `<file>:<line>` of the edit. Its `tests[]` (MTC-ID, `file:line`) and `specs[]` are the **re-run set**: the failing test plus every other test the change reaches, so the heal is proved not to break them. It is a list to verify, not proof — open each `file:line`; add any test you find by hand that the list misses, never drop one. If the RCA has a Blast radius, the two lists should agree; say so or name the difference. If `npx igs-impact-map` is missing (tooling older than 0.2.0) or fails to build the map (exit 2 with a setup error), write `Impact map: not available — <reason>` and build the set by hand (grep the locator and method call sites up to the specs). An exit 2 that says "nothing matches" or "does not track" is different: the map has no answer for that item, which never means nothing is affected — say so and build the list by hand.

**A green static check does not prove the heal worked** — a timing/flaky/selector fix is only confirmed by the **live re-run**, which is an **operator/CI gate** (`TC_GREP="[<TEST-ID>]" npx wdio run ./config/wdio.conf.ts --spec <spec-file>`) over **the whole re-run set**, not only the failing test — give the operator the command with every MTC-ID in the set: where the command takes a pattern, each ID in its own title brackets, joined with `|` (`[PROJ-12-TC01]|[PROJ-12-TC03]`) — never inside one pair (`[PROJ-12-TC01|PROJ-12-TC03]` also matches `[PROJ-12-TC010]`) — and the branch check: record `git branch --show-current` and `git rev-parse HEAD` before the run and again after; if either differs, the run is void. If the sandbox cannot reach the app, that is expected, not a failure. If the operator's live re-run still fails, it goes **back to `igs-diagnose-failure`** (the mechanism was wrong), not another blind attempt.

## 4. Ship (static passes) — PR-only

Commit to the story/fix branch: `fix(<App>): heal <TEST-ID> — <class> <one-line>`, with a body line `Re-run: <MTC-ID>, <MTC-ID>, …` naming the whole re-run set (§3). Then ask the operator before you push and open or update the PR (a subagent reports to its caller instead). Report the Tier-check line, the change, static result, the re-run set with its spec paths, and that the **live re-run of that set is pending operator/CI**. Then `igs-review-test-scripts` (fresh session) + human approve.

## 5. Two-strike escalation

**Metrics.** When the heal runs for a story that keeps a `metrics.jsonl`, every attempt appends one row as `igs-author-test-scripts` §6 (`"task"` = the heal's task ID **exactly as `story.md`'s task list writes it**, e.g. `TASK-HEAL-10`, never `HEAL-<TEST-ID>`; if the list has no entry for this heal, STOP and ask the planner to add one first): timestamps stamped by command (ISO-8601 with `Z`), `model_suggested` / `model_actual` as model IDs, `attempt` one above the highest that task already has in `metrics.jsonl` (`TASK-FORMAT.md` §9), `outcome` `shipped`, `handoff` or `stopped` — a stopped or handed-off attempt leaves its row too. A `stopped` row carries a `failure_class` and no `t_commit` (`null`); `t_first_write` and `t_first_acceptance` are stamped by command when they happen, and a missed one stays `null` and is named in the report, never approximated.

An honest attempt = apply + static verify + one targeted adjustment. After **2** failed attempts: save `<TEST-ID>-heal-attempt.patch`, revert to clean, write a `HANDOFF.md` (class + attempts + grounded diagnosis + do-not-retry), commit only the handoff + patch, ask the operator before you push (a subagent reports to its caller instead), STOP. Route: `CAPABILITY` → one tier up · the RCA itself looks wrong → **back to `igs-diagnose-failure`** · `ENVIRONMENT` → human.

## Absolute rules

- **Never mask a failure to make it pass** — no softened assertion, no blind retry, no `success:false` swallow, no deleting the assertion, no turning on self-healing `heal` mode. *A gate edited to pass is worse than no gate.*
- **Keep the spec's shape** (`WebdriverIO_Automation_Master_Prompt.md` §2 R18–R20, §7.3.1): a fix stays inside the `step("Step n — …")` of the manual step it belongs to, keeps the BF result in a variable asserted by field, and never renames a step or a check label — the run report finds failures by them.
- Never heal a `PRODUCT-BUG` or `ENVIRONMENT` class. Never push to `main`. Never soften a security/permission/data-isolation assertion — escalate loudly.

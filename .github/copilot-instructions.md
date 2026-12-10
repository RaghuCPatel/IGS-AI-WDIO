# GitHub Copilot — instructions (thin shim)

**This is a pointer, not a source of truth.** All binding rules live in [`AGENTS.md`](../AGENTS.md) (process) and [`WebdriverIO_Automation_Master_Prompt.md`](../WebdriverIO_Automation_Master_Prompt.md) (product standard). Never let a rule live only in this file — it would be lost the moment we switch tools.

- **Process** (roles, sessions, model routing, escalation, git): `AGENTS.md`.
- **Product standard** (4-layer architecture, No-False-Pass, locators, Section 14): `WebdriverIO_Automation_Master_Prompt.md`.
- **Commands, tiers, trust boundaries:** `tech-stack.md`.
- **Story/task format + two-strike protocol:** `TASK-FORMAT.md`.
- **Skills** in `.github/skills/` (grouped by workflow part):
  - _Part 1 — Manual Authoring:_ `plan-manual-tests`, `author-manual-tests`, `review-manual-tests`, `push-to-zephyr`
  - _Part 2 — Test Automation:_ `plan-automation-tests`, `detail-story`, `author-test-scripts`, `review-test-scripts`, `close-story`
  - _Part 3 — Run & Maintain:_ `analyze-test-run`, `diagnose-failure`, `heal-test-scripts`
  - _cross-cutting:_ `pr-review` (independent review / second opinion, any time)
- **Process knowledge base** (read first as planner): `kb/`.

Default model routing is **Tier 3 (Haiku-class); escalate to Tier 2 on evidence; Tier 1 only at `tech-stack.md` §3 trust boundaries with a named reason.** A **Tier Guard** applies per skill: a stronger-than-sanctioned model must stop, get explicit operator confirmation, and record the override as a deviation (see `AGENTS.md` → Model routing).

**⚠ Known repo-state gaps** (see `audit/README.md` → "Paying the backlog down" for detail): no `utilities/utils/log.ts`, no `utilities/web/generateAndStore.ts`, no `{{RANDOM}}` resolver under `utilities/config/`, and no specs, page objects or business functions yet under `apps/SampleApp/` (see `apps/README.md`). (`utilities/web/uiCommands.ts`, `utilities/web/assertCommands.ts` and the Zephyr test-case upsert now exist, from the shared `@igs/mobile-*` packages — see `utilities/zephyr/README.md` for the upsert.) Every skill that touches these is written to degrade gracefully — it fixes what it can and flags what it can't, rather than inventing the missing shared code silently.

## The end-to-end flow (quick reference — canonical in `AGENTS.md`)

Each box is a **fresh chat session** (Option A). `[T]` = model tier. **HUMAN APPROVE** and **PR merge** are human gates. The **Manual Test artifact** lives in the consolidated per-story folder (`apps/<App>/test-artifacts/<STORY-ID>/`, or `app/<App>/...` for the current single-app layout) and is the canonical reference — **automation reads it, never Zephyr**.

```
Jira Story
   │
   ▼ ══════════════ PART 2 · Manual Authoring ══════════════
   plan-manual-tests [T2]      WHAT to test → test-plan.md
   │
   ▼
   author-manual-tests [T2]    draft Gherkin cases ─► Manual Test artifact
   │                                                 (canonical; automation reads THIS, not Zephyr)
   │   ◄───── findings loop (may revise the plan) ────┐
   ▼                                                    │
   review-manual-tests [T2] ──────────────────────┘
   │
   ▼  HUMAN APPROVE ─► PR merge ─► push-to-zephyr [T3]   (traceability, upsert-by-key)
   │
   ▼ ══════════════ PART 3 · Test Automation  (from the merged artifact) ══════════════
   plan-automation-tests [T2] ─► detail-story [T2]
   │     spits out tasks:  TASK-SPEC (script) · TASK-DATA (dataset) · TASK-PO · TASK-BF · TASK-MANIFEST
   ▼
   author-test-scripts [T3]  per task, fresh ──(2 strikes)──► HANDOFF ──► back to spec generation
   │                         CAPABILITY→tier up · SPEC-DEFECT→re-spec · ENVIRONMENT→human
   ▼  all tasks done → run the whole set:
   review-test-scripts [T2]   automation vs artifact + code rules   (+ operator/CI live E2E)
   │
   ▼  HUMAN APPROVE ─► PR merge ─► close-story [T3]   (gates + metrics + links spec ↔ Zephyr)
   │
   ▼ ══════════════ PART 4 · Run & Maintain  (when a live/CI run fails) ══════════════
   analyze-test-run [T3]       Allure digest: prioritized failures + flaky
   │
   ▼
   diagnose-failure [T2]       verified root cause + failure class — NO fix
   ├─ test-side (selector/timing/data/assertion/flaky) ─► heal-test-scripts [T3] ─► review-test-scripts ─► approve ─► merge
   ├─ PRODUCT-BUG ─► raise a defect (never change the test to pass)
   └─ ENVIRONMENT ─► human
        (operator live re-run still red ─► back to diagnose-failure)
```

**Principles that hold across all parts:**

- **Two planning moments, deliberately apart:** test planning (`plan-manual-tests`, Part 1) decides WHAT to test; automation planning (`plan-automation-tests`, Part 2) is **deferred until the manual TC is merged** — the manual journey reshapes scenarios, so planning automation upfront wastes work. Automation inherits coverage through the approved artifact.
- **Executor acceptance is static only** (`tsc` + `lint` + `automation-review.sh` + Section 14). The live `wdio run` against a device/emulator is an **operator/CI gate** (AWS Device Farm via `.github/workflows/devicefarm.yml`, or BrowserStack); a sandbox-unreachable-app failure is **ENVIRONMENT → human, no strike**.
- **The 2-strike loop returns to spec generation** (the planner re-specs / splits the task), not the same failing attempt.
- **Never mask a failure to go green** — a product bug → defect; environment → human; only genuine test issues get healed.
- **`pr-review` [T2]** is the cross-cutting second-opinion reviewer (shared-code changes, a spec, a diagnosis) — any time, outside the main line.
- **Modes:** _integrated_ (all parts in one sprint) or _decoupled_ (Part 1 now, Part 2 later). The artifact is the durable bridge.
- **Golden rule:** every change starts in the artifact → PR → approved → then `push-to-zephyr` syncs it. Zephyr is never hand-edited.

**Driving any step:** open a **new chat**, pick the tier's model (`T2 = Sonnet-class`, `T3 = Haiku-class`), invoke the skill once with `/`, then drive it. **Reviewers must never be the author's session.** Human rows below are yours, not a skill.

## Part 1 — Manual Authoring

Jira Story → the approved, merged **Manual Test artifact** + its Zephyr record.

| #   | Step                      | Session        | Model | Invoke                 | Then say                                         |
| --- | ------------------------- | -------------- | ----- | ---------------------- | ------------------------------------------------ |
| 1   | Plan the tests (coverage) | NEW            | T2    | `/plan-manual-tests`   | `plan manual tests for <JIRA-KEY>`               |
| 2   | Draft cases from the plan | NEW            | T2    | `/author-manual-tests` | `author manual tests for <JIRA-KEY>`             |
| 3   | Review the drafts         | NEW (not #2's) | T2    | `/review-manual-tests` | `review manual tests for <JIRA-KEY>`             |
| 4   | Approve                   | —              | —     | —                      | **human**: approve, then merge the PR            |
| 5   | Sync to Zephyr            | NEW            | T3    | `/push-to-zephyr`      | `push <MTC-ID> to zephyr` (approved+merged only) |

## Part 2 — Test Automation

Starts **only from a merged manual TC**. Automation reads the artifact, never Zephyr.

| #   | Step                         | Session                | Model       | Invoke                   | Then say                                                                                                                                                                         |
| --- | ---------------------------- | ---------------------- | ----------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6   | Generate the automation spec | NEW planner            | T2          | `/plan-automation-tests` | `plan automation tests from apps/<App>/test-artifacts/<STORY-ID>/`                                                                                                               |
| 7   | Spit out the tasks           | **same** #6            | T2          | —                        | `approved — detail it` → `TASK-SPEC/DATA/PO/BF/MANIFEST`                                                                                                                         |
| 8   | Automate one task            | NEW per task           | T3          | `/author-test-scripts`   | `author TASK-SPEC of <STORY-ID>`                                                                                                                                                 |
| 9   | Task finished                | **same** #6            | T2          | —                        | `TASK-SPEC done — <report>`                                                                                                                                                      |
| 10  | Two strikes → re-spec        | **same** #6            | T2          | —                        | `TASK-DATA hit two strikes` (loops back to spec gen)                                                                                                                             |
| 11  | Resume after a fix           | NEW                    | task's tier | `/author-test-scripts`   | `resume TASK-DATA from handoff`                                                                                                                                                  |
| 12  | Review the whole set         | NEW (not the author's) | T2          | `/review-test-scripts`   | `review test scripts for <STORY-ID>`                                                                                                                                             |
| 13  | Approve                      | —                      | —           | —                        | **human**: approve, then merge the PR                                                                                                                                            |
| 14  | Live E2E run                 | operator/CI            | —           | —                        | the command in the story's `story.md` § Gates, verbatim (e.g. `npx wdio run config/wdio.conf.ts --spec <path>`); "On request only" tests need your yes (not executor acceptance) |
| 15  | Close the story              | NEW                    | T3          | `/close-story`           | `close story <STORY-ID>`                                                                                                                                                         |

- Steps 6→7→9→10 are the **same planner session** (its context is the value). Every other row is a fresh session.
- **Escalate a tier only on evidence** — a T3 CAPABILITY strike → rerun step 11 one tier up (T2). Reach **T1 (Opus-class)** only at a `tech-stack.md` §3 trust boundary, with a named reason.

## Part 3 — Run & Maintain (as needed, when a live/CI run fails)

| Step                    | Session                | Model | Invoke                 | Then say                                                |
| ----------------------- | ---------------------- | ----- | ---------------------- | ------------------------------------------------------- |
| Analyze the run         | NEW                    | T3    | `/analyze-test-run`    | `analyze the last run for <App>`                        |
| RCA a failure           | NEW (not the healer's) | T2    | `/diagnose-failure`    | `diagnose <TEST-ID>`                                    |
| Heal it                 | NEW                    | T3    | `/heal-test-scripts`   | `heal <TEST-ID> from rca`                               |
| Re-review + live re-run | NEW / operator         | T2    | `/review-test-scripts` | review, then operator re-runs the device/emulator suite |

- **Diagnostician ≠ healer** — RCA and the fix are separate sessions (fixer ≠ verifier).
- **Never mask a failure to go green.** Only genuine test issues (selector/timing/data/assertion/flaky) get healed; a **product bug → raise a defect**; **environment → human**. Still-red after a heal → back to `diagnose-failure`.

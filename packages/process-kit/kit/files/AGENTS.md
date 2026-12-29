# [[productName]] Test Automation — Agent Rules

<!--
THE canonical, tool-agnostic process file. Lives at the repo root.
Tool-specific files (.github/copilot-instructions.md, CLAUDE.md, GEMINI.md,
.cursor/rules) must be THIN SHIMS that point here — never let a binding rule live
only in a tool-specific file.
This file owns PROCESS (roles, sessions, routing, escalation, git).
The PRODUCT standard (4-layer architecture, return-type rules, locators, the
Section 14 checklist) lives in `[[masterPrompt]]` — referenced,
never duplicated here.
-->

**This is a test-automation workspace. The suite is the only signal of release quality — a false pass (a test that asserts nothing real) is worse than a red one.** Every rule below exists to keep that signal honest.

## Repo map (read only what the task touches)

| Path | What | Also read |
| ---- | ---- | --------- |
| `apps/<App>/` | Per-app tests: `pageObjects/`, `businessFunction/`, `data/`, `[[specDir]]/`, `manifest.yaml` | the app's `manifest.yaml` first (reuse index) |
| `[[utilitiesDir]]/` | Shared machinery: `config/` (catalog + resolver), `web/assertCommands.ts`, `utils/` | — |
| `tech-stack.md` | **All commands, tiers, trust boundaries — resolve everything here** | — |
| `TASK-FORMAT.md` | The binding task/story format + two-strike protocol | read before detailing or executing |
| `templates/` | `story.md` / `task.md` / `HANDOFF.md` / `app-knowledge.md` / `app-behaviour.md` / `story-notes.md` / `clarifications.md` templates | — |
| `apps/<App>/app-behaviour.md` | **How the app behaves** — screens, flows, roles, business rules and messages that every story relies on, in plain words. **Owned by the Product Owners.** An app without it yet keeps these facts in `app-knowledge.md` §3. Skills read it and never edit it (`igs-close-story` only suggests additions) | planners, reviewers and `igs-diagnose-failure` read it first |
| `apps/<App>/app-knowledge.md` | **What testers need across the whole app** — shared setup recipes (`PRE-##`), environment facts, §5 automation notes. **Nothing about one story.** People edit it; skills read it (`igs-close-story` only suggests additions) | planners, reviewers and `igs-diagnose-failure` read it first |
| `<TEST_ARTIFACTS_DIR>` | The **consolidated per-story folder** (`apps/<App>/test-artifacts/<STORY-ID>/`): the Jira copy `<STORY-ID>.md` · **`story-notes.md`** (what people know about this story that Jira doesn't say — AC changes, story vs app, preconditions, test data, open questions; written by the fetcher, filled by people **before planning**) · Part-1 `test-plan.md` · `clarifications.md` (the story's `CL-##` entries, written by the planner from `story-notes.md`) · `issues.md` (closure gate) · Part-2 `automation-plan.md` · `story.md` · `metrics.jsonl`. **Two subfolders:** `test-cases/` holds the manual cases (`<JIRA-KEY>-TC##.md`, one per case) and `tasks/` holds the layer tasks (`TASK-*.md`) with their handoffs and attempt patches; everything else sits at the story folder's top level. A **feature batch** imported from test cases (`igs-import-test-cases`) is the same folder named `FEAT-<n>` (cases `FEAT-<n>-TC##`), plus `source/` — read-only copies of the cases it was imported from. **Runtime JSON data stays in `apps/<App>/data/`** | the story's `issues.md` first |
| `[[masterPrompt]]`, `[[testDataStrategyDoc]]` | **The shared coding standard and test-data strategy** — the same for every [[platformLabel]] app, rendered by `npx sync-kit` (never edited here; change them in the kit). Where an app differs: its `app-knowledge.md` §5 | authors and reviewers, before writing or reviewing code |
| `kb/` | Process knowledge base — lessons with incidents. Planner's first read | — |
| `audit/` | Code-quality knowledge + the deterministic gate (`automation-review.sh`, C1–C13) | — |
| `.github/skills/`, `.claude/skills/` | Skills — identical copies written by `npx sync-kit` from the shared kit; never hand-edited | — |

**Where each kind of fact lives — one place each.** A fact kept in two places goes stale in one of them, so look it up in its home and never copy it elsewhere:

| Kind of fact | Its one home | Kept by |
| ------------ | ------------ | ------- |
| The coding standard: layers, R-rules, code patterns, checklist (same for every [[platformLabel]] app) | `[[masterPrompt]]` (shared, kit-rendered) | the kit (mobile-common PR, then `npx sync-kit`) |
| Commands and config values of this repo | `tech-stack.md` | people |
| How the app behaves where every story relies on it: screens, flows, roles, business rules, messages | `apps/<App>/app-behaviour.md` (until a repo creates it: `app-knowledge.md` §3) | Product Owners (skills read it, and flag a stale fact in `issues.md`) |
| Shared setup recipes, environment facts, and (§5) where the app differs from the shared coding standard: [[#mobile]]app launch and login, message format, native components and platform differences |[[/mobile]][[#web]]URL, sign-in and session, message format, components, test ids and browser differences |[[/web]] `apps/<App>/app-knowledge.md` | people (skills read it, and flag a stale fact in `issues.md`) |
| What people know about one story that Jira doesn't say (AC changes, story vs app, its preconditions, test data, open questions) | `<TEST_ARTIFACTS_DIR>/story-notes.md` | people (a skill writes there only what the operator gave and approved in the session) |
| One story's agreed answers, numbered (`CL-##`) | `<TEST_ARTIFACTS_DIR>/clarifications.md` | `igs-plan-manual-tests` |
| Code: locators, Page Object methods, Business Functions, tests and what calls what | the code itself, read through the impact map (`npx igs-impact-map`) | the code |
| The Business Function reuse index | `apps/<App>/manifest.yaml` | the `TASK-BF` that adds the BF |
| Reference data: users, roles, profiles, environments | the env catalog under `[[utilitiesDir]]/config/` | people |
**Never read or search:** `node_modules/`, `allure-results/`, `allure-report/`, screenshot/log output folders, the session-state folder (`tech-stack.md` §3), archives. Scope searches to `apps/**` and `[[utilitiesDir]]/**`.

## Workflow — three stages

**The end-to-end flow** (the overview — not a numbered stage itself): Manual Authoring (Part 1) → Test Automation (Part 2) → Run & Maintain (Part 3), bridged by the **Manual Test artifact** (`<TEST_ARTIFACTS_DIR>`, per-app) — the canonical, editable reference; **automation reads the artifact, never Zephyr** (Zephyr is a locked traceability record). Runs **integrated** (in-sprint) or **decoupled** (Part 1 now, Part 2 a later sprint).

- **Part 1 — manual authoring:** Jira Story → `igs-plan-manual-tests` (**test coverage plan — WHAT to test**) → `igs-author-manual-tests` (draft cases from the plan) → `igs-review-manual-tests` (independent) → **human approve** → **PR 1 merge** → `igs-push-to-zephyr` (upsert-by-key, traceability; the key write-back is committed on the story branch and rides PR 2).
  - **No story, only test cases** (one case or a feature's worth — in Zephyr, a Jira issue, a file, or pasted): `igs-import-test-cases` (5 C's check of **each case**, then the same artifacts, in a feature batch folder `apps/<App>/test-artifacts/FEAT-<n>/`) → `igs-review-manual-tests` → **human approve** → PR merge → `igs-push-to-zephyr` (offered; cases already in Zephyr keep their key) → Part 2 as for a story. The story flow above is unchanged.
- **Part 2 — automation** (starts only from a **merged** manual TC): **Automation Spec generation** (`igs-plan-automation-tests` → `igs-detail-story`) spits out the tasks (`TASK-SPEC`=script, `TASK-DATA`=dataset, `TASK-PO/BF` — the BF task also adds its manifest entry) → `igs-author-test-scripts` per task → a **two-strike handoff loops back to spec generation** → all tasks done → `igs-review-test-scripts` over the whole set + operator/CI live E2E → `igs-close-story` (links spec ↔ Zephyr key, on the same branch) → **human approve** → **PR 2 merge**.
- **Part 3 — run & maintain** (when a live/CI run fails): `igs-analyze-test-run` (Allure digest) → `igs-diagnose-failure` (RCA — **verified** cause + failure class, no fix) → route: test-side → `igs-heal-test-scripts` (layer-correct fix, two-strike, **never masks**) → `igs-review-test-scripts` → **human approve** → PR merge · **product bug → raise a defect** (never change the test to pass) · **environment → human**.

**Story vs app as built:** a Jira AC can be out of date by the time it is tested. What people know about the story goes in its `story-notes.md` (filled before planning — `igs-plan-manual-tests` stops until it is); `igs-plan-manual-tests` turns it into the story's `clarifications.md`. Only what holds across the whole app goes in `apps/<App>/app-behaviour.md` (behaviour) or `apps/<App>/app-knowledge.md` (setup, environment, automation notes). Only a **confirmed** entry (agreed by a named person — a Product Owner or SQA; the person's name is all that is recorded, never a role, link or where they said it, and the operator's own name when they are that PO or SQA) overrides the AC; an **observed** one is a `CLARIFICATION` scenario, not a requirement — an unconfirmed difference from the AC is a possible defect.

**Golden rule for Zephyr:** every change starts in the artifact → PR → approved → then `igs-push-to-zephyr` syncs it. Zephyr is never hand-edited.

## Roles — fresh session per role (Option A)

Each role is a **separate chat session**. A role's skill is invoked once, then you drive it. Isolation is a designed property, not a limitation.

| Part | Role | Skill | Session | Tier |
| ---- | ---- | ----- | ------- | ---- |
| 1 | **Test planner** | `igs-plan-manual-tests` | one session per Jira story | 2 |
| 1 | **Manual author** | `igs-author-manual-tests` | one session per Jira story | 2 |
| 1 | **Test-case importer** (no story) | `igs-import-test-cases` | one session per feature batch (`FEAT-<n>`) | 2 |
| 1 | **Manual reviewer** | `igs-review-manual-tests` | **fresh, never the author's** | 2 |
| 1 | **Zephyr sync** | `igs-push-to-zephyr` | fresh, approved+merged only | 3 |
| 2 | **Planner** | `igs-plan-automation-tests` | one session spans the whole story | 2 |
| 2 | **Planner (spec-out)** | `igs-detail-story` | same planner session | 2 |
| 2 | **Script author** | `igs-author-test-scripts` | **fresh session per task** | 3 default |
| 2 | **Script reviewer** | `igs-review-test-scripts` | **fresh, never the author's** | 2 |
| 2 | **Reviewer (general)** | `igs-pr-review` | **fresh, never the author's** | 2 |
| 2 | **Closer** | `igs-close-story` | fresh session | 3 |
| 3 | **Run analyst** | `igs-analyze-test-run` | fresh session per run | 3 |
| 3 | **Diagnostician (RCA)** | `igs-diagnose-failure` | **fresh, never the healer's** | 2 |
| 3 | **Healer** | `igs-heal-test-scripts` | fresh session per fix | 3 default |

- **Executor sessions are fresh by design:** a task that only works because a previous session is still in memory is a defective spec — surface it.
- **Reviewer ≠ author:** a session reviewing its own output is theatre. If you produced the thing under review in this same session, say so and stop.
- **Human approval gates** end Part 1 and Part 2 — the skills draft and review; a human approves before the artifact goes to Zephyr and before automation merges.
- A skill is invoked **once per session**. Skills, templates, this file and the audit gate come from the shared process kit: add or change them there, then run `npx sync-kit` in this repo — never hand-edit or hand-add them here (`npx sync-kit --check` catches drift).

## Model routing — Tier 3 default, escalate on evidence

Tiers and the trust-boundary overrides live in `tech-stack.md` §3, §6. In short:

- **Default Tier 3 (Haiku-class).** Test authoring from a decision-complete task is pattern-cloning; the deterministic gate is what makes a cheap model safe.
- **Tier 2 (Sonnet-class)** for planning, review, shared-code work, and the healer cycle — or when a Tier-3 attempt fails (CAPABILITY strike, one tier up).
- **Tier 1 (Opus-class) is rare** — one-time system design and the `tech-stack.md` §3 trust-boundary paths only. It needs a strong, named reason; it is never the routine authoring path.

**Tier Guard (per skill, enforced).** Every skill declares its **sanctioned tier** and self-checks the running model at session start. A model **stronger** than the skill's tier is a deliberate override, not a free upgrade: the skill **STOPS, alerts the operator, and waits for explicit confirmation** before proceeding, then records the override as a **deviation** — in the story's `issues.md` for Parts 1–2, or the run/planner log for Part 3 — with a **named reason**. A frontier (Tier 1) model never runs a routine Tier-2/3 skill silently. A model **weaker** than the skill's tier does not stop, but the skill **flags it to the operator** once at session start and notes it in the same log, so a Tier-2 planning or review turn on a Tier-3 model is visible. (Executor skills already emit the `MATCH | OVER | UNDER` Tier-check line; this guard makes the `OVER`/frontier case a confirm-and-record stop, not just a note.)

## Non-negotiable rules (each paired with its check)

Full product rules: `[[masterPrompt]]` §2 (the R-rules) and §14. Full check catalog: `audit/CodeReviewSkill.md` (C1–C13). The binding minimum:

1. **Layer integrity** — Tests → Business Functions → Page Objects → Utilities; never skip. *Check:* `automation-review.sh` (C3.1) + ESLint.
2. **No selectors in tests** — no `$()`/`$$()`/`.click()`/`.setValue()` in specs. *Check:* `automation-review.sh` (C3.1).
3. **No False Pass** — Business Functions return **actual UI values** (toast text, counts, state) + a `message`, never bare `{ success: boolean }`; assertions check real values, not `String(result.success)`. A read of a name is not enough when the same name can appear in more than one record or dataset: the test also asserts an identifier or code that ties the read to the intended record. *Check:* `automation-review.sh` (C1.1/C1.2).
4. **No hardcoded reference/env data in `.ts`** — use `getProfile()`, `resolveRandomPlaceholders()`, `@token` refs, `getUserCredential()`. *Check:* `automation-review.sh` (C6) + `igs-pr-review`.
5. **No hard waits / no `[[bannedWait]]`** — prefer bounded `[[boundedWait]]`. *Check:* `automation-review.sh` (C2.2/C4.1). **⚠ Caveat (team decision, 2026-08):** a bounded hard wait is tolerated **where a script provably fails without it** — kept as a binding preference, not an absolute ban, and flagged for revisit next iteration if the team reports failures. `[[bannedWait]]` stays banned.
6. **Anchor every acceptance search** — word boundaries / call-site anchors; prefer an exact expected count. An unanchored pattern is a false failure that burns a strike. *Check:* planner writes them; `igs-pr-review` verifies.
7. **Executor acceptance is static only** — `automation-review.sh` + `tsc --noEmit` + Section 14. A green static check is **not** a passing test; the live [[runnerName]] run is an **operator/CI gate**, and any live-app/auth/network failure is class **ENVIRONMENT → human, no strike** (executor sandbox cannot drive the live app).
8. **Immutable data** — Zephyr test-case records are updated by **upsert-by-`zephyrKey`** (never blind-overwrite); `allure-results/` is append-only per run.

## Verification

All commands live in `tech-stack.md` §2. Never hard-code them into a task file.

- Every change: `npx tsc --noEmit` + `npm run lint` + `bash audit/scripts/automation-review.sh changed`[[#hasRepoChecks]] + `[[commands.repoChecks]]` (this repo's own rules, listed in `apps/<App>/app-knowledge.md` §5)[[/hasRepoChecks]] + `npx igs-impact-map --app . --check-conventions --changed [[defaultBranch]]` (no new error on a line you added or changed; the same delta rule — `--changed` also makes one ID on two items an error when your change touches either — even only the older one: a `// EI#` tag, a `Page.key`, a Page Object name; fix the pair, or report it if it is not yours. Tooling older than 0.7.0 rejects `--changed`: run without it and treat such a warning on a line you touched as an error).
- **Delta rule:** files you *created* must be fully clean; files you *modified* must have **zero new** issues vs baseline — measure with `./scripts/delta-check.sh`. Pre-existing debt is not yours to fix and not yours to worsen.
- Live E2E (`[[commands.liveRunApp]]`) is an **operator/CI gate**, not executor acceptance (rule 7).
- **Branch check around a live run.** Before the operator's live run, record `git branch --show-current` and `git rev-parse HEAD`; after it, record both again. If either differs, **the run is void** (the shared working tree changed under it): discard its result, say why, and run again on one branch. Nobody switches branches or commits in that working tree while the run is going.
- **Any live run of a story's tests uses the command in its `story.md` § Gates verbatim** — not a wider one of your own (a whole folder, the whole app). Tests that § Gates lists as **on request only** (they lock an account, send a real message, or have another side effect) run only after the operator says yes to that run.

## Editing

Use your agent's **edit tool**. Do **not** shell out to in-place rewriters or stream edits of a source file (`perl -pi`, `sed -i`, `awk -i inplace`, `tee` over the file it reads, or a redirect back onto it): the edit tool is reviewable, produces a clean diff, does not prompt, and cannot mangle a file on a bad pattern.

**Helper scripts.** Never write a script that rewrites repo files when the edit tool can make the change. A helper script you do need (a generator, a one-off check) goes **only in a new folder with a unique name under the temp directory** (for example `<tmp>/<task-or-session-id>-<random>/`), never in the repo, and never under a generic name (`gen.js`, `fix.js`, `tmp.js`) or in a scratch folder other sessions share: a same-named file from another session gets run instead of yours and can corrupt repo files. Delete the folder when you are done.

**Self-healing locators (decision A13).** Off by default, and left off until the team's security approval for it is recorded. Then CI runs at most `suggest`: a missing element still fails, and the run logs a replacement locator to verify. A **healed** pass (`heal` mode) is **not** a pass, because the test ran on a locator the page object doesn't have. `heal` is a local-only override and never committed (*Check:* `automation-review.sh` C1.6). A suggestion is evidence for `igs-diagnose-failure`, not a fix. The fix is a page-object change made through `igs-heal-test-scripts`, then a PR and human approval. Mobile: native screens only, and the screen's page source goes to an AI service (ids and short text, emails and long numbers masked, never typed values), so a repo turns it on only with client / security approval.

## Git — PR-only

- Work on a branch: `story/<STORY-ID>-<slug>`. **Start the agent session from this repo's root with that branch checked out** — a session started from another folder records no branch, so its token cost can't be counted against the story (`igs-close-story` §7a). Claude Code records a session under the project folder of the directory it started in, and the usage snapshot reads only this repo's folder (and sessions started inside it), so a session started from a sibling repo's folder is not found.
- One commit per task: `<type>(<STORY-ID>): TASK-<LAYER> <title>` (e.g. `[[exampleCommit]]`), `<type>` one of `feat`, `test`, `fix`, `refactor`, `docs`, `chore`.
- **Planning files are committed before an executor starts.** The planner commits `story.md`, `tasks/`, `test-cases/`, `clarifications.md` and `issues.md` on the story branch, because `./scripts/delta-check.sh` stashes untracked files. An executor (author or heal) that finds the tree not clean — untracked files included — **stops and reports the file names**; it never commits, stashes or deletes them itself.
- **Stage files by name** (`git add <path>…`), never `git add -A` or `git add .`: a story folder holds other stages' untracked files, and the repo holds local run data.
- **Never push directly to `[[defaultBranch]]`.** Open a PR; a human merges after review. An agent asks before it pushes a branch or opens a PR.
- **Two merges per story.** **PR 1** holds Part 1 (story notes, clarifications, test plan, `issues.md`, manual cases); a human merges it after approving the cases, **before** the Zephyr push. **PR 2** holds the rest, on `story/<STORY-ID>-<slug>` cut from `[[defaultBranch]]` after PR 1 merged: the Zephyr key write-back, the Part 2 planning files, every task and the close-out commit. It is opened once the review is done, the live run passed and `igs-close-story` ran, and a human merges it once. In between, commit every step; **pushing the branch is the team member's choice**, and no skill asks for a PR or a merge. A heal (Part 3) is its own PR.
- Never rewrite shared history (force-push, hard reset, history filters). Never commit secrets or `.env`/session-state files.

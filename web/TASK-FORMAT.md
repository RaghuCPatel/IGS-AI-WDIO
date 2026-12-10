# TASK-FORMAT.md — how stories and tasks are specified

The binding format for `igs-detail-story` (writes tasks) and `igs-author-test-scripts` (executes them). Commands, tiers and trust boundaries resolve in `tech-stack.md`. Product rules: see `WebdriverIO_Automation_Master_Prompt.md` §14.

> **Vocabulary:** **Story** = the shared-context container (the kit's "epic"): contracts, task list, gates, "done means"; one planner session spans it. **Task** = one layer of one slice (the kit's "micro-task"). *Epic* is reserved for the rare cross-story/cross-app initiative.

---

## 1. The unit of work

**One task = one layer of one slice.** Concretely: **≤3 files (not counting a `TASK-BF`'s own `manifest.yaml` entries), ≤~200 new lines, one app, at most one referenced procedure.** If it doesn't fit, **split it — never stretch it.**

A story decomposes bottom-up into these tasks (skip any layer the slice doesn't need):

| Task ID | Layer | Typical files |
| ------- | ----- | ------------- |
| `TASK-PO` | Page Object (Layer 3) | `apps/<App>/pageObjects/<feature>/<Name>.ts` (+ Element Inventory ref) |
| `TASK-BF` | Business Function (Layer 2) | `apps/<App>/businessFunction/<domain>BusinessFunction/<name>.ts` — **one exported BF per file** — plus its `apps/<App>/manifest.yaml` entry |
| `TASK-DATA` | JSON test data | `apps/<App>/data/<feature>/<role>-scenarios.json` |
| `TASK-SPEC` | Test spec (Layer 1) | `apps/<App>/test/specs/<feature>/<role>-scenarios.spec.ts` |
| `TASK-MANIFEST` | Manifest patch — **older stories only**; new stories add the entry in the `TASK-BF` that creates the BF | `apps/<App>/manifest.yaml` |

**Never use `T-##` / `T####` for task IDs** — that space belongs to Zephyr test-case IDs.

**Per-task line budget: 200 new lines** (framework unit). The audit's budgets (C10.1) are: spec ≤ 300 lines, each `step()` ≤ 50, any other source file ≤ 400. A size figure in a task is an estimate; a line cap in an acceptance check is always one of these budgets, chosen by file type. Where a full role-scenario spec would exceed 200, split it into smaller `describe`/`it()` blocks or files rather than stretch the task. *Legacy specs are out of scope for retro-fitting.*

**The budget is measured after the formatter, and JSDoc counts.** A task's lines are the lines of its files as Prettier leaves them (`prettier --write`, then count), including every JSDoc header and comment — never the lines of the draft. A wrapped call, a multi-line object or a required R17 header adds lines the draft did not have, so a planner **estimates on formatted code** (format the pinned code first, §2) and splits the task when the formatted count is over, instead of stretching it or leaving the executor to find out.

## 2. Decision-completeness — the planner's real job

> Could a competent junior implement this without asking one question? If no, the missing decision is **yours to make now**, not the executor's to guess later.

Every deferred decision becomes an executor guess or a failed task. Specifically:

- **Pin shared signatures in `story.md`.** When `TASK-SPEC` calls the `TASK-BF` function, the exact Input/Output `type`, parameter order and defaults go in the story contract verbatim; both tasks point there. *(Two tasks guessing different argument orders for the same call is individually-correct, jointly-broken — unit tests can't see it.)*
- **Name literal identifiers, never paraphrased ones.** Copy-paste testids, field names, toast strings, `@token` paths, route paths from code / live UI. A toast you assert must be the **body text only** — the app's toast format (any status word the UI adds in front) is recorded in `WebdriverIO_Automation_Master_Prompt.md` §10, confirmed against the live UI.
- **A reference value names its form.** A study, site or other reference value a task names says which form the field wants — its label, title or code — as the live list or picker shows it, and the data field that carries that form (`studyTitle`, not `study`).
- **Reference vs Generated vs Expected data is decided in the spec** (Test_Data_Strategy layers): reference → `@token`/`getProfile`; generated → `{{RANDOM}}`; expected → inline.
- **A named target must exist.** "Add it beside X" is decision-complete only if you confirmed X exists and how it works — against the live UI or the code.
- **Pinned code is formatted, measured and checked before it is pinned.** Run Prettier on it first, then count each function's lines against the repo's function-length rule and each file against its budget (C10.1); any line count, cap or acceptance count in the task comes from the formatted code, **JSDoc included**, never an estimate (a wrapped call adds lines, and an estimated cap stops an executor on correct code). Check it in an **untracked scratch copy** — a temporary `git worktree` or a gitignored scratch folder: `npx tsc --noEmit`, ESLint, `prettier --check`, `automation-review.sh` — and never by editing product code in the working tree (the planner does not touch product code; a half-edited tree also breaks the next executor's clean-tree check).
- **Copy pinned content, never retype it.** An executor writes pinned code or data by extracting the fenced block from the task file byte for byte (a small script in its own uniquely named temp folder), or by applying a pinned `git apply` diff. It never retypes the block and never writes it through a shell heredoc, which rewrites backslashes and quotes. *(A regex in pinned JSON lost its backslashes on a retype, and a check would have silently tested the wrong thing.)*
- **Keep pinned acceptance commands backslash-free where possible.** A backslash does not survive every hop (task file, shell, JSON string, regex literal). Where a pattern needs one, give a backslash-free check alongside it, for example a `node -e` that parses the file and tests the value. After generating a task file from a script, re-extract every value that holds a backslash and test it in the language that consumes it.
- **A story's Zephyr-key table lists automated cases only** (`Automation Candidate: Yes`). A `No`, deprecated or manual-only case in it reads as a test to write, and its key gets copied into data.

## 3. Contracts live once, in `story.md`

Tasks **point at** contracts; they never restate them. `story.md` holds: scope boundary (explicit non-goals), the pinned BF signatures, the test-selector inventory, the REUSE/GAP table, gates, and an observable "done means". See `templates/story.md.template`.

## 4. Acceptance blocks — executable and honest (STATIC ONLY)

The executor sandbox cannot drive the live app, so **executor acceptance is static**:

- [ ] `npx tsc --noEmit` → no new errors vs baseline (delta rule)
- [ ] `npm run lint` → no new issues vs baseline
- [ ] `bash audit/scripts/automation-review.sh changed` → `REVIEW_RESULT: PASS`
- [ ] `<anchored search>` → exactly `<n>` (say what the `<n>` is of)
- [ ] the relevant `WebdriverIO_Automation_Master_Prompt.md` §14 checklist items

**Anchor every search.** Word boundaries; call-site anchors when you mean a call. `\bexecuteSampleWebAppSignIn\(` not `executeSampleWebAppSignIn`. Prefer an exact expected count over "must be empty" when a legitimate occurrence exists. **An executor cannot tell a false failure from a real one** — an unanchored pattern burns a strike.

**Run every pattern on the pinned code before pinning it, and read each hit — comments included.** A bare word hits prose: `\bas\b` for a type cast also matches "as" in a comment. Anchor on the code's shape (a cast needs a type after it: ` as (const|unknown|any|[A-Z]\w*)\b`) and count non-comment lines only (drop lines starting `//` or `*` before counting); say so in the check.

**An acceptance line reads only files in the task's Touches.** A line that must read another file (a constant, a fixture, the manifest) is run by the planner against the story branch's HEAD before the task is committed, and the task states the expected output. A line that already fails at HEAD for a reason the task does not fix (a pre-existing Prettier or YAML failure) is a spec defect: drop that file from the line, or put the fix in the task's Touches.

**The live run is NOT executor acceptance.** `npx wdio run ./config/wdio.conf.ts --spec "apps/<App>/test/specs/**/*.spec.ts" --mochaOpts.grep "@<App>"` runs as an **operator/CI gate** in `story.md`. A live-app / auth / network failure is class **ENVIRONMENT → human, no strike**.

## 5. Tests belong in the implementing task

The spec's assertions are written in the same `TASK-SPEC` change — never a deferred "add tests later" task. (Deferred test tasks compound: context is lost and the defect spreads.)

## 6. Tier assignment

Per `tech-stack.md` §3/§6. Default **Tier 3**. A task touching a §3 trust-boundary path → **Tier 1 + review**. Shared BFs/POs, credential access → **Tier 2 + review**. When genuinely torn between 2 and 3 for shared code, choose 2 — a mis-tiered handoff costs more than the tier delta.

## 7. Two-strike escalation

An honest attempt = implement + run acceptance + one targeted fix. After **2** failed attempts the executor **stops** and:

1. Saves work as `tasks/TASK-<LAYER>-attempt.patch` in the story folder (reference only, **not applied**).
2. Reverts the tree to clean.
3. Writes `tasks/TASK-<LAYER>-HANDOFF.md` (see `templates/HANDOFF.md.template`): **failure class**, both attempts verbatim (action → exact command → exact error), a diagnosis hypothesis **with how much was verified**, a do-not-retry list.
4. Commits only the handoff + patch + metrics row (`outcome: "handoff"`). Opens/updates the PR. **Stops.**

**Failure classes:**

| Class | Meaning | Routes to |
| ----- | ------- | --------- |
| `CAPABILITY` | Spec fine, model too weak | re-run **one tier up**, spec unchanged |
| `SPEC-DEFECT` | The spec is wrong/impossible (e.g. asserting on Reference data, a changed toast) | **planner** repairs `story.md`/task |
| `ENVIRONMENT` | Live app down, auth/MFA, network, sandbox limit | **human** — no strike burned |

If Tier 2 fails a task Tier 3 already handed off, treat it as SPEC-DEFECT — a bigger model brute-forcing is not a fix.

## 8. Stop conditions (executor)

**Order.** A task's own **Depends on** line decides when it can run: every task it names must be `[x]`. The task list in `story.md` is ordered by layer (bottom-up), not by run order, so an executor never stops because an earlier-listed task, one it does not depend on, is still open. The planner writes **Depends on** to list every task whose output this task reads.

Stop and report — never improvise — if: the Spec is ambiguous; a fix needs a file outside **Touches**; an acceptance check fails twice; or a security/permission/data-isolation assertion fails (**escalate loudly, never soften the assertion**).

## 9. Metrics (one row per attempt)

Append one line to the story's `metrics.jsonl` per attempt (never per task). Capture the four timestamps at the moment (`t_start`, `t_first_write`, `t_first_acceptance`, `t_commit`), each an ISO-8601 string with its zone (`…Z`), stamped by a command — **a blank beats a guess**, but stamping each one at its step is part of the task. Record the suggested and the actual model, both as model IDs (never a tier label such as "Tier 2"). **The row's `task` is the task ID exactly as `story.md`'s task list writes it** (`TASK-BF`, `TASK-SPEC-03`, `TASK-HEAL-10`) — a heal attempt is no exception, so a heal task is listed in `story.md` before it starts (the planner adds it) and its row never uses a made-up form such as `HEAL-<TEST-ID>`. The roll-up joins rows to tasks by that name. **A `stopped` row carries a `failure_class` and no `t_commit`** (nothing was committed). **Executor rows stamp `t_first_write` and `t_first_acceptance` by command at the moment each happens**; a stamp that was missed stays blank (`null`) and the report says so, never approximated. Failed attempts carry the most signal — never skip the row on a handoff **or on a stop** (an attempt stopped on a stop condition or handed back to the planner: `outcome: "stopped"` with its `failure_class`). **`attempt` is 1 for the first try** and, for every later one (a re-run after a stop, a SPEC v2, a handoff), the highest `attempt` already in `metrics.jsonl` for that task plus one. Read the file before writing the row. Two rows of a task never share a number, except a `"corrects": true` row, which reuses the number it corrects. Schema: see `igs-author-test-scripts`.

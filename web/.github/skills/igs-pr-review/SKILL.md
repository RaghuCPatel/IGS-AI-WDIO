---
name: igs-pr-review
description: Independent review in a fresh session — either (A) code changes against the binding rules before merge, or (B) a second opinion on planner output (a story, a task spec, a diagnosis, a proposed rule). Tier 2. Trigger with "review my changes", "second opinion on <STORY-ID>", "is this diagnosis right?".
---

# PR Review (Tier 2 — the independent reviewer)

Two modes. Pick from what the operator gave you: **a diff → §A** · **a story, spec or diagnosis → §B**. If both, run §A then §B.

**The rule both modes share: you are the independent check, so claims are claims.** Re-run what you can and read the actual code — never accept a summary as evidence. **If you produced the thing under review in this same session, say so and stop** — a session reviewing its own output is theatre.

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then record the override as a `deviation` (the story's `issues.md`, or the run/planner log if there is no story). See `AGENTS.md` → Model routing.

Commands and boundaries resolve in `tech-stack.md`. Rules: `AGENTS.md`, `WebdriverIO_Automation_Master_Prompt.md` §2/§14, `audit/CodeReviewSkill.md` (C1–C13).

---

## §A — Review code changes

1. Gather all changes on the branch/PR (staged and unstaged).
2. Load the rules for the changed paths: `AGENTS.md` always, plus any nested per-app rules.
3. Re-run the **static gate** yourself — do not trust a report: `npx tsc --noEmit`, `npm run lint`, `bash audit/scripts/automation-review.sh changed`, `npm --prefix .. run check:waits`. **Exception, story branches only:** if the latest Planner log **Gates** cell in the story's `story.md` says `green @ <commit>`, that commit is `git rev-parse --short HEAD`, and the tree is clean, cite it instead — a session other than the author ran it on this exact code. `igs-close-story` re-runs the gates before merge regardless. Read the output at the reported lines before recording a finding.
4. Verify conformance, specifically:
   - **Layer integrity** — spec imports BFs + `assertCommands` only (no Page Object import, no `$()`/`$$()`/`.click()`/`.setValue()`); BF calls POs; PO uses `UICommands.generic*()`.
   - **No False Pass** — BF Output carries actual UI values + `message`, never bare `{ success }`; assertions check **actual values**, not `String(result.success)`.
   - **Data** — no study/site/role/env literals in `.ts`; `getProfile()`/`@token`/`resolveRandomPlaceholders()`/`getUserCredential()` used; no credentials in JSON.
   - **Function doc headers** (§2 R17) — every new PO/BF function has a JSDoc block: description, `@author`, `@created`, one `@param` per parameter. Not gated by the script — this is the actual enforcement point. `@author` names a person, never a model or tool (C13.6 blocks the common names).
   - **Step structure** (§2 R18–R20, `WebdriverIO_Automation_Master_Prompt.md` §7.3.1) — in a changed spec, every action and check is inside a `step("Step n — …")` (from `@wdio/allure-reporter`) named after its manual step, BF results are asserted through a variable (never a BF call inside an assertion), and the title carries `[<MTC-ID>]`, after `[T####]` (the scenario's `zephyrKey` without its project prefix) when the case has one. Not gated by the script — this is the enforcement point.
   - **Trust boundaries** (`tech-stack.md` §3) — is anything here at a boundary (catalog/resolver, `assertCommands`, the auth/session mechanism, the gate/config files, manifest schema), and was it treated with the right tier + this review?
   - **Immutable data** — Zephyr writes are upsert-by-`zephyrKey`, not blind overwrite.
   - **Waits** — no `browser.pause()`; a hard wait only where provably necessary (`AGENTS.md` rule 5).
   - **Delta rule** — created files clean; modified files no worse than baseline.
5. **Cross the task boundary.** A change can be correct alone and break its consumer — check `TASK-SPEC`↔`TASK-BF`: does the spec call the BF with the pinned signature? Do the return fields it asserts on actually exist in the Output type?
6. Report violations explicitly, each with `file:line` and its check ID (e.g. `C1.1`). Optionally offer to fix — but you do not commit; findings route back to the author/planner.

## §B — Second opinion on planner output

For a `story.md`, a task spec, a two-strike diagnosis, or a proposed rule. You are **not** the planner: propose nothing into the artifacts, write no product code. Report.

1. **Read the artifact and the code/UI it claims to describe.** Never review a spec against its own prose.
2. **Grounding check — the highest-value pass.** For every concrete identifier the artifact asserts — BF name, method, testid, `@token` path, toast body text, file:line — confirm it exists as written. Paraphrased identifiers and non-existent BFs are the recurring spec defect. **A single disproof — an existing BF already doing the "impossible" thing — kills a wrong diagnosis outright.**
3. **Decision-completeness.** Could a competent junior implement each task without one question? Name the specific missing decision, not "needs more detail".
4. **Diagnoses:** has the claimed cause been **verified against code/live UI**, or only reasoned? If a fix has already failed twice, the move is **change the mechanism, not refine the diagnosis**. And check the class: "WebdriverIO fails in the sandbox" is **ENVIRONMENT**, not CAPABILITY.
5. **Seams and blast radius.** What consumes this? Is the pattern being fixed present in a sibling app (the systemic check)?
6. **Acceptance blocks:** is every search pattern anchored? An unanchored pattern is a future false failure that will burn a strike.
7. **Proposed rules:** does the rule carry its incident, and is it **enforceable by a check** (a `automation-review.sh` scan / ESLint rule) — or will it drift?
8. Verdict per item: **sound / sound-with-findings / not sound**, each finding with evidence. **Say plainly when you agree** — a second opinion that manufactures objections is as useless as a rubber stamp.

---

## Reference

`kb/process-lessons.md` is the incident record behind most checks above — read it if a finding needs justification.

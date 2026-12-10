# Process Lessons — working with AI executors

**Provenance:** seeded from the Playwright-side repo's `kb/process-lessons.md`. That file's first four lessons cited real incident evidence from _that_ codebase's own audit (tag-casing collision counts, reference-data spelling variants, hard-wait counts) — evidence about a different repo, not this one, so they were dropped rather than copied with a false attribution. Only the lessons below generalize to any AI executor regardless of which browser/mobile-automation library drives the UI. **Add this repo's own incidents as they occur** (KB rule 1: a lesson enters only with its incident) — this file should grow from this repo's real history, not stay a permanent import.

---

## 1. Executor claims are claims — verify against code

**Rule:** Reviews and triage re-run the static gate and read the touched files. A completion report is unverified input. **Fixer ≠ verifier**, always.

## 2. The executor sandbox cannot drive the live app — that is a failure class, not a bug

**Rule:** Executor acceptance is **static only** (`tsc` + `lint` + `automation-review.sh` + Section 14). The live `wdio run` against a device/emulator is an operator/CI gate. A live-app / auth / network failure inside the sandbox is class **ENVIRONMENT → human, no strike** — never CAPABILITY, and no bigger model fixes a login or a device connection the sandbox can't reach.

## 3. Stop at two strikes and route by failure class

**Rule:** honest attempt = implement + static acceptance + one targeted fix. After two, revert to clean, write a handoff with the failure class and **how much of the diagnosis was verified**, commit only the handoff + patch + metrics row. `CAPABILITY` → one tier up · `SPEC-DEFECT` → planner · `ENVIRONMENT` → human. Refining a wrong diagnosis is the most expensive thing you can do.

## 4. A rule only exists if a check enforces it

**Rule:** Pair every binding rule with a check that fails, and **prove the check red first** — deliberately violate it, watch it fail, restore. A documented-only rule drifts and is still cited. Allow-lists are debt registers: every exception names the task that removes it.

**This repo's own resolved instance of the lesson (2026-09-18):** `audit/scripts/automation-review.sh` used to scan both `apps/**` and `app/**` because the only real app lived at the singular `app/demoApp/` (an earlier pilot app). Once that pilot app was removed, the script was simplified back to scanning `apps/**` only — the documented-only-rule risk this lesson describes is what motivated fixing it immediately rather than leaving the dual-path shim in place indefinitely.

## 5. A routing override names a path, not a word

**Rule:** Every tier override in `tech-stack.md` §3 is a repo-relative **path prefix**, never a bare noun — a bare word matches every layer in every app and sweeps trivial work onto an expensive tier. A repeated tier variance on the same override is a defect in the rule, not an operator error.

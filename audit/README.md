# Automation Audit & Code-Review Skill

This folder contains a reusable, tool-agnostic **code-review skill** for the WebdriverIO automation framework. The skill lets you review the whole workspace — or just the files changed in a branch/PR — against the standards in [CodeReviewSkill.md](CodeReviewSkill.md), so quality is enforced consistently before a PR is created.

> **No Claude / AI required.** The enforcement floor is a plain `git` + `grep` shell script. AI and human reviewers are optional layers on top.

> **⚠ Provenance note:** the original Playwright-side folder also contained `ArchitecturalAudit.md` and `GapAnalysis.md` — a point-in-time investigation report of the _actual Playwright codebase_ (real console.log counts, real per-app compliance percentages, a ranked roadmap). Those are evidence from a real audit, not a reusable template, so they are **not** carried over here as-is. Once your WebdriverIO suite has enough real code to audit, run [CodeReviewSkill.md](CodeReviewSkill.md) against it (`automation-review.sh all`) to produce the WDIO-side equivalent — a genuine findings report, not a translated one.

---

## What's in this folder

| File                                                         | What it is                                                                                                                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **[CodeReviewSkill.md](CodeReviewSkill.md)**                 | **The skill.** The full check catalog (C1–C13), severity→gate rules, report format, and integration guide. Start here.                                                           |
| [scripts/automation-review.sh](scripts/automation-review.sh) | The deterministic gate — pure `git`+`grep`, no AI. What hooks/CI call. **⚠ Needs a WDIO-pattern pass** — see the note at the end of [CodeReviewSkill.md](CodeReviewSkill.md) §3. |
| [AuthHandling.md](AuthHandling.md)                           | Session/token strategy (backs check C5). **⚠ Pending your team's WDIO session-persistence decision** — see `tech-stack.md` §3/§9.                                                |
| [test-data-strategy.md](test-data-strategy.md)               | Data catalog + resolver model (backs check C6). Framework-agnostic — carried over unchanged in substance.                                                                        |

---

## Quick start

Run the deterministic gate from the repo root:

```bash
# review only what changed (staged → working tree → branch vs origin/main)
bash audit/scripts/automation-review.sh changed

# review the entire workspace
bash audit/scripts/automation-review.sh all
```

- Prints violations grouped by severity, ending with `REVIEW_RESULT: PASS` or `REVIEW_RESULT: FAIL`.
- **Exit code `1`** if any 🔴 MUST-FIX is found, else `0` — so hooks and CI can gate on it directly.

That's it for the enforceable part. The AI/human pass (below) adds the judgment checks grep can't do.

---

## The three ways to run the skill

The skill is designed so everyone on the team can use it, regardless of tooling access:

### 1. Script (no AI) — the enforcement floor

`bash audit/scripts/automation-review.sh [changed|all]`. This is what pre-commit and CI run. It catches the mechanical MUST-FIX violations (hard `browser.pause()`, selectors in tests, tautological assertions, committed secrets, `.only`, etc.).

### 2. Any AI assistant — the judgment pass

Give your assistant (Claude, Copilot Chat, Cursor, …) the file **[CodeReviewSkill.md](CodeReviewSkill.md)** plus the diff, and ask for the §5 report. The AI adds what grep can't decide: _does each test actually assert product state?_, _does a workflow mask a failure?_, _is this literal really catalog Reference data?_, _is this one coherent behaviour or a coupled monolith?_

Example prompt:

> "Review the staged changes using audit/CodeReviewSkill.md. Run the deterministic checks, then do the judgment pass (C1.3, C2.4, C6.2/6.3, C10.2/10.4). Output the §5 report and the §6 verdict."

### 3. Human reviewer — the PR checklist

Open [CodeReviewSkill.md](CodeReviewSkill.md) §3 (the catalog) and §4 (workflow). It doubles as a manual PR-review template — cite the check ID (e.g. `C1.1`) in review comments so authors can look up the rationale.

---

## Understanding the output

Severity maps to a gate action (full table in [CodeReviewSkill.md](CodeReviewSkill.md) §2):

| Marker | Severity              | Gate                                                        |
| ------ | --------------------- | ----------------------------------------------------------- |
| 🔴     | MUST FIX (Critical)   | **Blocks** commit/PR — never merge                          |
| 🟠     | SHOULD FIX (High)     | Required on **changed** code; tolerated in untouched legacy |
| 🟡     | NICE TO HAVE (Medium) | Advisory — fix on touch                                     |

**Golden rule:** new or changed code must be clean at MUST-FIX _and_ SHOULD-FIX. Legacy is graded MUST-FIX only until it's edited (then it must come up to standard).

Each finding cites a **check ID** (`C1.1`, `C5.3`, …). Look it up in [CodeReviewSkill.md](CodeReviewSkill.md) §3 for the rule.

---

## Wiring it into your workflow

### Pre-commit (runs before the PR is created)

Add the deterministic gate to `.husky/pre-commit`, after the existing `lint-staged`:

```sh
# .husky/pre-commit
npx lint-staged
bash audit/scripts/automation-review.sh changed || {
  echo "❌ Automation review failed — fix the 🔴 MUST-FIX items above."
  echo "   (Override only with reviewer sign-off: git commit --no-verify)"
  exit 1
}
```

> Keep pre-commit **deterministic and fast** — do not put an AI call here (slow, and not everyone has access). The script is the floor everyone shares.

### Optional: npm scripts for convenience

Add to `package.json` `"scripts"`:

```jsonc
"review": "bash audit/scripts/automation-review.sh changed",
"review:all": "bash audit/scripts/automation-review.sh all"
```

Then run `npm run review` / `npm run review:all`.

### CI (gate G3 — runs for everyone, no AI dependency)

```yaml
- run: npm run lint:pre-commit # G1 lint
- run: npx tsc --noEmit # G2 type-check
- run: bash audit/scripts/automation-review.sh changed # G3 structural policy → gates the PR
```

---

## Extending & maintaining

- When a new anti-pattern is found: add a row to the catalog in [CodeReviewSkill.md](CodeReviewSkill.md) §3 **and** a matching `scan …` line in [scripts/automation-review.sh](scripts/automation-review.sh). Keep the two in lock-step.
- **Ratchet** a category from SHOULD-FIX → MUST-FIX once the codebase is clean of it (start with C1/C2 on the pilot app).
- The approved-tag registry (C9) and the data catalog (C6) are the authorities — the skill points at them; it doesn't duplicate them.
- **Once real WDIO code exists in volume**, run a genuine audit (a real-codebase investigation report, the way `ArchitecturalAudit.md`/`GapAnalysis.md` document their own method) rather than assuming any prior findings apply — a fresh framework starts with a different risk profile.

---

## Paying the backlog down

A full-workspace run (`bash audit/scripts/automation-review.sh all`) grades the
whole codebase against the target standard — see the FAQ below. There is no
dedicated remediation skill in this repo: fix a finding in the story that
touches the file, or through `heal-test-scripts` when a run fails, with the
usual rigor (tier checks, static-only verification, PR-only, two-strike).

**Shared machinery the "correct" patterns use:** the data resolver
(`utilities/config/resolveTestData.ts`, `@refs` and `{{RANDOM}}`, for C6.4) over the
catalog `utilities/config/testEnvironment.ts`, `utilities/web/assertCommands.ts` (§9,
for C1.3) and `utilities/web/uiCommands.ts` (§7–8, for C3.3) exist; the last two
re-export the shared `@igs/mobile-wdio` package. `utilities/utils/log.ts`
and `utilities/web/generateAndStore.ts` come as re-export shims over
`@igs/mobile-core` when they are first needed.

---

## FAQ

**Do I need Claude or any AI to use this?**
No. The script (`automation-review.sh`) is plain shell and is the enforceable gate. AI is an optional layer for the judgment checks.

**Why does a full run report thousands of hits?**
It's grading the codebase against the target standard. For day-to-day work use `changed` mode — you're only responsible for what you touch (see the golden rule above).

**Can it auto-fix?**
No. The script reports and gates only. Fix findings by hand (see "Paying the backlog down" above), then re-run to confirm `REVIEW_RESULT: PASS`.

**Where's the equivalent of the old audit report?**
Not carried over — see the provenance note at the top. It needs a real pass over your actual WDIO code once there's enough of it to audit meaningfully.

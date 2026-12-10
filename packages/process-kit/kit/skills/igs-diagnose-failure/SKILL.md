---
name: igs-diagnose-failure
description: Part 3 — root-cause a specific test failure (or cluster) from igs-analyze-test-run. Verify the cause against code/live UI, classify the failure, and recommend the layer-correct fix. Tier 2. Diagnoses only — applies NO fix (fixer ≠ verifier). Trigger with "diagnose <TEST-ID>" or "RCA for <TEST-ID>".
---

# Diagnose Failure (Tier 2 — RCA, Part 3)

You find the **root cause** of a failing test and recommend the layer-correct remedy. **You diagnose; you do not fix** — the fix is applied by `igs-heal-test-scripts` in another session, and re-verified by `igs-review-test-scripts`. This separation is the point: fixer ≠ verifier.

**Tier guard (Tier 2).** If you are running as a stronger model than Tier 2 (a frontier / Tier-1 model), **stop, tell the operator, and get explicit confirmation** before proceeding — then note the override as a `deviation` in the RCA report. See `AGENTS.md` → Model routing.

Standards: `[[masterPrompt]]` §2/§10/§14, `audit/CodeReviewSkill.md`, `kb/process-lessons.md`. Paths resolve in `tech-stack.md`.

## 1. Load

1. The failure from `igs-analyze-test-run` (or the test ID) — the failing step, error signature, spec path.
2. The failing spec + its BF(s) + PO(s) + JSON data — the actual code, not a summary.
3. **`apps/<App>/app-behaviour.md`** (a repo without it: `app-knowledge.md` §3), **`apps/<App>/app-knowledge.md`** and the story's **`clarifications.md`** — known behaviour, confirmed changes to the story, setup recipes (`PRE-##`) and environment facts. Read them **before** classifying `PRODUCT-BUG` or `ENVIRONMENT`: a `confirmed` entry that matches what the app did makes it a test-side class (the test asserts the old story); an `observed` entry that matches is still unconfirmed — say so and route the confirmation to a human; a missing `PRE-##` setup points to `ENVIRONMENT` — when several tests fail at once, check each shared recipe's **Check it's in place** and **Breaks when** rows first. [[#mobile]]§5 (app launch and login; message format; native components and Android / iOS differences)[[/mobile]][[#web]]§5 (URL, sign-in and session; message format; components, test ids and browser differences)[[/web]] says how this app behaves where the shared master prompt leaves it open.
4. If needed, the **live UI** to see current behaviour — through the WebdriverIO MCP server (`wdio-mcp`) when the repo configures it, otherwise a throwaway WDIO session / `npx wdio repl <capability>`; [[#mobile]]see `tech-stack.md` §7's MCP row for the device sources and scope. Start an MCP session with `autoAcceptAlerts: false` and `autoGrantPermissions: false` so an alert or permission prompt in the failing flow stays visible, and read each tool result (failures come back as text). Navigate only as far as the failing state (tap, type, swipe through the flow the test runs); nothing that changes app or backend state beyond that, and never `execute_script` or `upload_app` (start from a build already installed or uploaded).[[/mobile]][[#web]]see `tech-stack.md` §7's MCP row for the browsers and scope. Read each tool result (failures come back as text). Navigate only as far as the failing state (click, type, scroll through the flow the test runs); nothing that changes app or backend state beyond that, and never `execute_script`.[[/web]] It applies no fix, and what it shows is evidence for the RCA, not a re-run of the test.

## 2. Diagnose before prescribing — VERIFY the cause (the rule that matters most)

**Never write a cause from a theory.** Reproduce the claimed cause against code or the live UI, or find the disproof. *A single disproof — an existing BF already doing the "impossible" thing, or the selector still present in the DOM — kills a wrong theory outright* (`kb/process-lessons.md` #1/#4). State **how much you verified**, not just a label.

- Read the failing step and walk backwards to the **first** thing that actually went wrong (a timeout is usually a *symptom* of an earlier silent failure — find that).
- **Test the old code path before naming a cause.** When a slowdown or failure appears after a change, a before/after correlation alone does not make that change the cause. Show it in a trace or a run of the old code path (or with the change switched off) before you name it, and say in the RCA how it was checked. A fix task written on an unchecked correlation can leave the real cause, in older code, untouched.
- **Self-healing evidence** (repos that turned it on — decision A13): an Allure `self-healing-suggestion` or `self-healed` tag, or a heal-log line (`.igs-healing/heal-log.jsonl` unless the repo set another `dir`), gives the proposed replacement locator. It is **evidence to verify, never the cause**: the AI saw a sanitized snapshot of the screen's page source, not the product's intent. Confirm on the live screen that the proposed element is the one the step meant (same purpose, not merely similar text), on **both platforms** when the locator map has both; only then is the class `SELECTOR-DRIFT` with that locator as the recommended PO change. A `no_candidate` or `unverified` outcome, or a proposal that is the wrong element, points away from drift — check `PRODUCT-BUG` (the element should be there) and `ENVIRONMENT` first. A **healed** pass is a hidden failure: diagnose it like a failed test.
- Check the live UI where the evidence is ambiguous: is the selector still there? did the toast text change? did the API return success?

## 3. Classify the failure

| Class | Signal | Layer-correct remedy |
| ----- | ------ | -------------------- |
| `SELECTOR-DRIFT` | testid/role/text changed; element present under a new locator | Page Object |
| `TIMING` | element/toast appears late; API not awaited | Page Object (bounded `[[boundedWait]]`; **not** `[[bannedWait]]`; a hard wait only if provably necessary) |
| `DATA` | expected value/toast/count changed; stale reference literal | JSON data / catalog `@token` |
| `ASSERTION-WRONG` | the assertion asserts the wrong thing (or a tautology) | Test |
| `PRODUCT-BUG` | the app genuinely misbehaves; the test correctly caught it | **Raise a defect — do NOT change the test to pass.** Route back to Jira / the manual test. |
| `ENVIRONMENT` | app down, SSO/MFA, network, sandbox can't reach app | **Human.** No fix. |
| `FLAKY` | passes on retry; race/order dependence | Page Object wait or test isolation — never a blind retry-until-green |

## 4. Recommend (no fix)

Produce an **RCA report** (save under `reports/<App>-rca-<TEST-ID>.md`): the verified root cause, the failure class, the **exact layer + file** to change, and the specific change recommended (with the correct pattern, e.g. a PO `[[boundedWait]]` gate, a catalog `@token`, an `assertCommands` call on the actual value). If **PRODUCT-BUG** → a defect description, not a test change. If **ENVIRONMENT** → the operator action.

**Systemic check (the impact map):** run `npx igs-impact-map --app . --affected <item> --json` for the item the recommended fix changes — the locator (`<PageObject>.<key>`, or an `EI#` tag in older code), the PO method (`<PageObject>.<method>`), or `<file>:<line>`. Add a **Blast radius** section to the RCA from its answer: the affected tests (`tests[]`: MTC-ID and `file:line`), the manual test cases (`manualTestCases`) and the setup recipes they need (`setupNeeded`). It is **a list to verify, not proof**: open each `file:line` and say how many you checked. Then name the shared signature — one fix may cover many, or the fix must be applied consistently; the same selector in a sibling app's repo is outside the map, so check it by hand. If `npx igs-impact-map` is missing (tooling older than 0.2.0) or fails to build the map (exit 2 with a setup error), write `Impact map: not available — <reason>` and build the list by hand (grep the locator and method call sites). An exit 2 that says "nothing matches" or "does not track" is different: the map has no answer for that item, which never means nothing is affected — say so and build the list by hand.

## 5. Hand off

Report the class + one-line cause + the recommended remedy + the blast radius (affected test count) and where it routes: `igs-heal-test-scripts` (test-side classes) · defect (PRODUCT-BUG) · human (ENVIRONMENT). **You never edit product or test code.**

### Next stage

- **Focus for the next stage:** applying the layer-correct fix exactly as the RCA names it (test-side classes only), then a live re-run to prove it.
- **Session:** `igs-heal-test-scripts` runs in a **fresh** session (fixer ≠ verifier — never this diagnostician's). A PRODUCT-BUG raises a defect; an ENVIRONMENT class goes to a human — neither is healed.

## Rules

- **Verify against code/live UI before prescribing.** An unverified diagnosis that reads as confident is the most expensive thing in this framework.
- **Never recommend masking a real failure** — no softening an assertion, no blind retry, no `success:false` swallow. A gate edited to pass is worse than no gate.
- If two diagnoses on one theory have already failed, **change the mechanism, not the wording**.

---
name: igs-analyze-test-run
description: Part 3 — analyze a live test run's Allure results into a prioritized failure digest (summary, categories, flaky detection, failing-step trace, per-app/tag rollups). Tier 3 (deterministic digest); Tier 2 only to name a root cause across a novel cluster. Trigger with "analyze the last run" or "analyze allure-results for <App>".
---

# Analyze Test Run (Tier 3 digest — Part 3, run & maintain)

You turn a live run's Allure results into a **prioritized, diff-able failure digest** that feeds `igs-diagnose-failure`. **Most of this is deterministic** — `npx igs-analyze-run` reads the JSON; do not guess. Escalate to Tier 2 **only** to name a root cause across a *novel/uncategorized* cluster[[#hasRationaleDocs]] (the audit's "gate the LLM to the residue", `[[rationaleDocsPath]]GapAnalysis.md` FT-4)[[/hasRationaleDocs]].

**Tier guard (Tier 3).** If you are running as a stronger model than Tier 3 (a Tier-2 or frontier model) for anything beyond the sanctioned novel-cluster escalation, **stop, tell the operator, and get explicit confirmation** — then note the override as a `deviation` in the run-analysis report. See `AGENTS.md` → Model routing.

Paths resolve in `tech-stack.md`. `allure-results/` is append-only (§4).

## 1. Run the analyzer (deterministic — no model)

```bash
npx igs-analyze-run --app <App>          # reports/<App>-run-analysis.md + .json, RUN_RESULT line
```

It reads `allure-results/` (WebdriverIO's `@wdio/allure-reporter` output; `--app` keeps the specs under `apps/<App>/`) and writes the digest: the summary (total · passed · failed · broken · skipped · flaky · self-healed · duration), failures by category (ASSERTION · TIMEOUT · SELECTOR · NETWORK · INFRA · OTHER), spec file and tag, and for **each failure where it failed** — the manual step (`step("Step n — …")`), the failing UI command step, the Business Function, Page Object and test `file:line` (from UICommands' "Called from" attachment), the locator (their "Locator" attachment), the asserted check and the Business Function field its value came from, expected/received, the screenshot path, the last "Console Log" lines — plus shared signatures and failed mocha hooks (P1), flaky and self-healed tests kept apart from passes, and the **logging gaps** (evidence the run did not record). Read the `.json` for the facts; do not re-derive them by hand.

- **Known defects are reported apart** (tooling 0.11.0 and later). A failed test whose result carries a `known-defect` label is listed under "Known defects" with priority `KD`, never among the new failures, the P1/P2 ranking or the shared signatures; it still counts as failed and `RUN_RESULT` stays `FAIL`. **The convention**: a test calls `addLabel("known-defect", "<what is wrong, one line>")` (from `@wdio/allure-reporter`) **at runtime, only when the defect's signature is actually present** (the observed wrong state, read from the app), **and the test still fails** — the label names the failure, never excuses it (no `this.skip()`, `it.skip`, pending test, softened assertion or retry). **Never a static tag or an unconditional label for an intermittent defect**: it would label a different failure with the same name. A `known-defect` tag or a step named `known-defect: <text>` counts too. Older tooling ignores the label: list those failures by hand in a "Known defects" section.
- **Exit 2** (no results for the app): stop and tell the operator the run left nothing to analyze. Fall back to `allure-report/widgets/summary.json` only for the counts.
- **Command missing** (tooling older than 0.5.0): build the same digest by hand with `node`/`jq` over `allure-results/*-result.json` (never PowerShell: macOS/Linux CI) — each carries `status`, `statusDetails.message`/`.trace`, `steps` (failing step = the **last non-passed** step), `labels`, `historyId` (flaky + trend), `fullName` (`<spec>#<describe>.<title>`) — and say so in the report.
- **Older wdio package** (before 0.8.0): its UICommands attach no "Locator" or "Called from", so the analyzer names the locator from the step name and the message only and lists `NO_BF_CONTEXT` / `NO_LOCATOR` gaps; say the package is older in the report.

## 2. Add what needs judgement (append to the digest)

The analyzer's sections are facts you keep as they are. Append these sections to `reports/<App>-run-analysis.md`:

- **Self-healing** (only when the repo has turned it on — `configureSelfHealing`, decision A13): list **healed** tests (Allure tag `self-healed`) and **suggested** ones (Allure tag `self-healing-suggestion`) in their own section, each with the step, the failed selector and the proposed one, from the Allure attachment or the heal log (`.igs-healing/heal-log.jsonl` unless the repo set another `dir`; `outcome` = `healed` · `suggested` · `no_candidate` · `ungrounded` · `unverified` · `healer_error`). **A healed test is not a pass** — count it apart from passed, like flaky. A suggested test is an ordinary failure whose suggestion goes to `igs-diagnose-failure` as evidence.
- **Shared code (the impact map):** for each hard failure, take the first stack-trace frame inside a Page Object and **drop its column** (a frame ends `<file>:<line>:<col>`; the map takes `<file>:<line>`). Run `npx igs-impact-map --app . --affected <file>:<line> --json` **once per distinct frame**, not once per failure (each run builds the map); its `matched` item is the PO method (or the file's code outside a method) the failure ran through. **Group the failures by that item**, and list each group with its failing tests. Two or more failures through one PO method are a P1 systemic candidate below. Failures through different methods can still share a locator: for each locator the failing step names (`Page.key`, or an `EI#` tag in older code), `--affected <Page.key> --json` lists under `code` every PO method that uses it — when two groups' methods are both there, merge them under that locator. A group is a fact about where the failures ran, not a cause: the cause is `igs-diagnose-failure`'s. A failure with no Page Object frame stays ungrouped. If `npx igs-impact-map` is missing (tooling older than 0.2.0) or fails to build the map (exit 2 with a setup error), write `Impact map: not available — <reason>` and group by error signature alone. An exit 2 that says "nothing matches" or "does not track" is different: the map has no answer for that item, which never means nothing is affected — say so and build the list by hand.
- **Known defects:** copy the analyzer's "Known defects" section as it is, apart from the prioritized list below, with each one's label text. They are not diagnosed again as new failures. A known defect whose signature stops appearing (the test passes, or fails differently) goes back to the normal list.
- **Prioritized failure list** (new failures only; known defects are listed above) — start from the analyzer's P1 (a failed mocha hook, or one signature across tests) and P2 (single failure). Raise a P2 to P1 when the impact-map groups above put it with others; mark P3 the slow or one-off ones. Each entry: test ID, spec path, failing step, error signature.
- **Logging gaps:** copy the analyzer's list into the report as it is. A gap is not a failure cause; it says which evidence `igs-diagnose-failure` will have to get from [[#mobile]]the screenshot, the Appium log or a re-run.[[/mobile]][[#web]]the screenshot, the browser console log or a re-run.[[/web]]

## 3. Hand off

The digest is `reports/<App>-run-analysis.md` (overwritten per run, with your sections appended). Report the P1/P2 list. **You do not diagnose or fix** — each prioritized failure goes to `igs-diagnose-failure` (fresh session) for a grounded root cause.

### Next stage

- **Focus for the next stage:** a grounded, verified root cause for each P1/P2 failure — start with P1 systemic signatures (one fix may clear many).
- **Session:** `igs-diagnose-failure` runs in a **fresh** session (never the healer's). Nothing carries from this digest session except the report file.

## Rules

- **Deterministic first.** ~80–90% of triage needs no model[[#hasRationaleDocs]] (`[[rationaleDocsPath]]GapAnalysis.md` FT)[[/hasRationaleDocs]]. Only escalate to Tier 2 for the *uncategorized* residue — naming a root cause across a novel cluster.
- **Flaky is a category, not a pass.** A passed-on-retry test is a signal, not a green. The same holds for a **self-healed** test: it passed on a locator the page object doesn't have.
- Report facts; do not prescribe fixes. That is `igs-diagnose-failure`.

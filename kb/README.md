# Knowledge Base — conventions

The project's memory across sessions, models and tools. **A planner session's first read is this file, then `process-lessons.md`.**

This KB holds **process** knowledge — how AI agents go wrong doing test-automation work. It is distinct from `audit/`, which holds **product** knowledge (what's wrong with the test code/architecture). Cross-link; do not duplicate.

| File                      | Holds                                                                                  | Read when                          |
| ------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------- |
| `process-lessons.md`      | Rules for working with AI executors, each with its incident                            | Always — the core                  |
| `decision-history.md`     | Chronological decisions, with pointers to the canonical doc (create when first needed) | Before revisiting a decision       |
| `measurement-findings.md` | The numbers from `metrics.jsonl`, and what each one changed (create when first needed) | Before any pace/process discussion |

## Maintenance rules

1. **A lesson enters only with its incident attached.** A rule without the story of what it cost is a platitude that gets ignored.
2. **Entries summarise and point; they do not replace.** The canonical doc (`AGENTS.md`, `TASK-FORMAT.md`, `WebdriverIO_Automation_Master_Prompt.md`, `audit/`) wins on disagreement — then fix the KB.
3. **Update at story close, not mid-task** (the `close-story` rule-promotion step feeds this).
4. **Keep the failure stories.** Regressions and wrong diagnoses are the highest-value content — do not sanitise.
5. **Numbers are measured, not quoted** — reference the command/metric that computes them.

## Supersession

`decision-history.md` is chronological — an entry is true _as of its date_. When a decision is replaced, the old entry **stays** and gains, inline: **`⚠ [SUPERSEDED <date> → <where the current rule lives>]`**. An unmarked entry is current; a marked entry is history with a forward pointer. Marking is the fix — never delete, never edit the old text to look correct.

## Provenance note

This KB was seeded from the Playwright-side repo's own `kb/`, structure and maintenance rules unchanged (they're framework-agnostic). Its `process-lessons.md`, however, was **not** copied verbatim: that file's first four lessons cited real incident data from the Playwright codebase's own audit (tag-casing collision counts, reference-data spelling variants, hard-wait counts) — evidence about _that_ codebase, not this one. Carrying those numbers over here would misattribute findings to a repo they never happened in. Only the lessons that generalize to any AI executor (the process, not the Playwright-specific evidence) were kept — see `process-lessons.md`'s own provenance note. Add this repo's own incidents as they occur (Maintenance rule 1).

# @igs/mobile-kit

The AI-assisted QA workflow shared by every mobile (WebdriverIO + Appium) app repo, rendered into
each repo from its `framework.config.json` by the `sync-kit` command: skills, templates, rules
and the WebdriverIO audit gate.

The web framework's kit (`@igs/web-kit`) shares the skills and templates; this copy
renders only the WebdriverIO wording and audit gate, and has no API skills (they need
Playwright's API client).

**Web apps on WebdriverIO (kit 0.33.0).** A repo that tests a web app in a desktop browser sets
`"platform": "web"` in its `framework.config.json` (default `"mobile"`). The same skills, master
prompt, audit gate and templates render with their web wording: one flat `LOCATORS` map per Page
Object (no `getPlatform()`), the web locator priority (test id → `id` / `name` → accessible name
or text → CSS → XPath), `resetBrowserState()` in `utils/BrowserHelper.ts` instead of
`resetAppUnderTest()`, the `createWebWdioConfig` factory (`@igs/mobile-wdio` 0.11.0) and a C8.1
WARN scan for generated classes and position-only selectors. A repo without `platform` renders
exactly as before. Worked example: [`examples/igs-web.framework.config.json`](examples/igs-web.framework.config.json).

## What the kit owns

| Tier                       | Files                                                                                                                       | Behaviour                                                               |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Kit-owned                  | 14 skills (`.github/skills/` + `.claude/skills/`), 11 `templates/`, `AGENTS.md`, `TASK-FORMAT.md`, `scripts/delta-check.sh` | rendered by `sync-kit`, drift-checked by `--check`                      |
| Kit-owned, audit gate      | `audit/scripts/automation-review.sh`, `audit/CodeReviewSkill.md` (`kit/files.webdriverio/`)                                 | same                                                                    |
| Kit-owned, shared standard | the master prompt (`masterPrompt`) and the test-data strategy (`testDataStrategyDoc`), in `kit/files.webdriverio/`          | same; `sync-kit` warns once when it replaces a repo's own copy          |
| Repo-owned (never touched) | `kb/`, `audit/README.md`, `tech-stack.md`, `apps/<App>/app-knowledge.md`, `apps/<App>/app-behaviour.md`, everything else    | `kb` lessons carry each repo's own incidents — local evidence by design |

`npx sync-kit --list` prints the exact kit-owned paths for a config (46 files).

## The master prompt and test-data strategy: one shared standard (mobile decision E2)

Since kit 0.16.0 the kit renders the coding standard into every mobile repo:
`kit/files.webdriverio/[[masterPrompt]]` and `[[testDataStrategyDoc]]`, app-neutral (`Example…`
names, story `PROJ-12`), filled in with the repo's product name, utilities folder, canonical tags
and default branch. It replaces decision E1, under which each repo owned its master prompt (the
mobile twin of web decision E2, web kit 0.11.0).

- **Where an app differs** from the shared standard — app launch, login and session (5.1);
  messages, toasts and alerts (5.2); native components and Android / iOS differences (5.3);
  claims not yet confirmed (5.4) — goes in its `apps/<App>/app-knowledge.md` **§5 Automation
  notes** (`templates/app-knowledge.md.template`). The repo's commands and config values go in
  its `tech-stack.md`.
- **What every mobile repo provides** for the shared text: the re-export shims in the utilities
  folder, the data resolver `config/resolveTestData.ts` there (core ≥ 0.8.0, re-exporting
  `getUserPin` and `getProfileUserKey`), and `resetAppUnderTest()` in `utils/AppHelper.ts`.
  Imports are relative (no `tsconfig.json` path aliases).
- `npx sync-kit --check` reports a local edit as drift. `npx sync-kit` warns once when it
  replaces a repo's own copy (one without the "Shared standard" banner): move the app's facts to
  `app-knowledge.md` §5 and `tech-stack.md` **before** syncing; git keeps the old copy.
- [`kit/master-prompt.json`](kit/master-prompt.json) is the checklist of what the kit cites from
  the prompt: each section's number and a word its heading must contain, plus the R-rules that
  must appear in §2. `test/master-prompt.test.mjs` fails when the kit cites a section that isn't
  on the list, the list names one the kit no longer cites, or the kit's own prompt lacks one.
  **Adding a citation to the kit means adding it to the list.** A web repo is checked against
  the list's `webdriverio-web` entry, which differs only in §6.4 ("locator map").

| Sections the kit cites                                                                                                                                                                                                                                                                                                                                                         | Rules in §2        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| §2 non-negotiable rules · §6.1 element inventory · §6.2 locator traceability · §6.3 locator priority · §6.4 platform-keyed locator · §7.1 page object · §7.2 business function · §7.2.1 no false pass · §7.3 test · §7.3.1 run-analysis · §7.4 JSON data · §9 assertion · §10 toast · §12 test independence · §12.1 cross-test · §12.2 precondition · §14 validation checklist | R17, R18, R19, R20 |

## Story knowledge: `story-notes.md`, `clarifications.md`, `app-behaviour.md` and `app-knowledge.md`

A Jira AC can be out of date by the time it is tested. Four files carry what people know instead,
one home per kind of fact:

- **`<TEST_ARTIFACTS_DIR>/story-notes.md`** — edited by people, one per story: AC changes agreed
  outside Jira, story vs app as built, preconditions including setup in other apps, test data,
  dependencies, open questions. The Jira fetcher (`igs-fetch-jira-story`, tooling 0.4.0) writes
  it with the story from `templates/story-notes.md.template`, one row per AC; `igs-plan-manual-tests`
  creates it when missing. Planning **stops at a notes step** until its "Notes status" line is set
  (filled, or "no changes known"); an answer given in chat is written in only after the operator
  approves the rows.
- **`<TEST_ARTIFACTS_DIR>/clarifications.md`** — written by `igs-plan-manual-tests` from the story's
  notes: numbered `CL-##` entries with a status and an "Effect on testing" line, cited by the test
  plan, the manual cases and the automation tasks.
- **`apps/<App>/app-behaviour.md`** (kit 0.25.0) — repo-owned, **owned by the Product
  Owners**, app-wide only (created once by a person from `templates/app-behaviour.md.template`):
  how the app behaves where every story relies on it — screens, flows, roles, business rules,
  messages — in plain words, as `Fact | Status | Source` rows under a heading per screen or
  feature. A Product Owner's row is `confirmed`; the pull request that adds it is the reference.
- **`apps/<App>/app-knowledge.md`** — repo-owned, edited by the testers, **app-wide only**
  (created once by a person from `templates/app-knowledge.md.template`): shared setup recipes
  (`PRE-##`, "Needed by" `all` or left blank — stories cite the recipe in their own notes),
  environment facts and §5 automation notes. §1 is only a pointer to the story folders; §3 only
  a pointer to `app-behaviour.md`. A repo that has not created `app-behaviour.md` yet keeps its
  behaviour facts in §3: they are still read everywhere, and
  `igs-impact-map --check-conventions` warns about §3 rows only once `app-behaviour.md`
  exists.

Only a **confirmed** entry (agreed by a named Product Owner or SQA; the name is enough, and the operator may confirm when they are one) overrides the AC; an **observed** one
is a `CLARIFICATION` scenario and isn't automated until confirmed. The manual planners and
reviewers, both automation planners, `igs-review-test-scripts` and `igs-diagnose-failure` (before calling
a product bug) read them. No skill writes `app-behaviour.md` or `app-knowledge.md` on its own: `igs-close-story`
**suggests** the story's app-wide facts in its close report, and writes them only when the
operator approves in that session. Same change as the web framework's kit 0.2.0, 0.9.0
and 0.32.0.

## Impact map in the skills

Nine UI skills call `npx igs-impact-map --app . --affected <item> [--json]` (tooling 0.2.0) and
treat the answer as **a list to verify, not proof**: every item carries a `file:line` to open
first. No hook runs it and no skill skips a gate because of it. An exit 2 for an item the map has
no answer for ("nothing matches", "does not track") never means nothing is affected. The map's
conflict check compares strings, so a skill checks the field in the data file before acting on one.

| Skill                       | Uses the map to                                                                                                                                                                                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `igs-review-test-scripts`   | find knowledge conflicts and not-ready tests: a checked conflict with a confirmed fact fails the review, an observed one is a warning                                                                                                                                             |
| `igs-diagnose-failure`      | add the blast radius to the RCA: affected tests, manual TCs, setup recipes                                                                                                                                                                                                        |
| `igs-heal-test-scripts`     | re-run exactly the affected tests after the fix, and name them in the commit                                                                                                                                                                                                      |
| `igs-analyze-test-run`      | group failures by the PO method or locator they ran through                                                                                                                                                                                                                       |
| `igs-detail-story`          | check PO methods and mobile-common commands for reuse, not only the BF manifest                                                                                                                                                                                                   |
| `igs-plan-manual-tests`     | name the existing stories and manual cases on the same screen for its regression-impact scenarios (read-only; no automation notes); with `--overlap` (tooling 0.9.0), mark each scenario NEW / DUPLICATE / EXTENDS / SUPERSEDES / REGRESSION against the cases of earlier stories |
| `igs-import-test-cases`     | run `--overlap` on an imported batch's register (no Jira story): mark each imported case NEW / DUPLICATE / EXTENDS / SUPERSEDES / REGRESSION against the cases the app already has                                                                                                |
| `igs-review-manual-tests`   | run `--overlap` on the written cases: a new case with a strong existing match, or an existing case the plan says to edit but nobody did, is a finding                                                                                                                             |
| `igs-plan-automation-tests` | find the earlier cases this story edited (`**Changed by:**`) and their tests, and plan a TASK-SPEC (modify) instead of a second test                                                                                                                                              |
| `igs-close-story`           | run the convention check and record readiness and conflicts; block only on a new convention error or a checked conflict with a confirmed fact                                                                                                                                     |

**Existing coverage (kit 0.20.0).** A new story's plan marks every scenario against the manual cases the app already has: `NEW`, `DUPLICATE of`, `EXTENDS`, `SUPERSEDES` or `REGRESSION` an existing `<MTC-ID>`. An `EXTENDS` / `SUPERSEDES` row edits the existing case in its own story's folder (same MTC-ID and Zephyr key, a `**Changed by:** <STORY>` line); the push updates it in Zephyr, and Part 2 updates its existing test. Missing dispositions are a minor finding, and only on plans written with 0.20.0 or later (AGENTS.md rule 5).

**Zephyr key in the test title (kit 0.20.0).** Once a case has a Zephyr key, its test is titled `[T####] [<MTC-ID>]: <title> @<App>` — the key without its project prefix, first — because the Zephyr reporter (`@igs/mobile-wdio`, through `@igs/mobile-core/zephyr`) reads the key only from the title's first brackets. A test still titled `[<MTC-ID>]: …` sends no result; `igs-push-to-zephyr` and `igs-close-story` put the key in front. **Zephyr folder per story (kit 0.20.0):** the plan asks which existing Zephyr folder the story's cases go in, every case header carries it, and the push uses it and never creates a folder.

A repo whose tooling is older than 0.2.0 still works: each skill writes `Impact map: not
available — <reason>` and does the check by hand, as before (AGENTS.md rule 5).

## WebdriverIO MCP server in the skills

`igs-detail-story` §2 (locator grounding) and `igs-diagnose-failure` §1 (the live look) use the
WebdriverIO MCP server (`wdio-mcp`, package `@wdio/mcp`) **only when the repo's `tech-stack.md`
§7 has an MCP row that configures it**; otherwise they use a throwaway WDIO session, the REPL or
Appium Inspector (kit 0.9.0). The kit does not ship `tech-stack.md`, so a repo that opts in
writes that row itself, with:

- **Configured:** yes / no, the pinned `@wdio/mcp` version, and the client config files
  (`.mcp.json` for Claude Code, `.vscode/mcp.json` for Copilot — the same server and pin).
- **Device sources:** each one usable or not yet (local Appium, a cloud provider, a device farm),
  with what it needs (Appium drivers, credentials and where they come from).
- **Scope:** grounding and looking only — never writing code, never executor acceptance, nothing
  it does counts as a passing test; sessions start with `autoAcceptAlerts: false` and
  `autoGrantPermissions: false`.
- **Data:** test accounts only, and whether sending app screens to the AI model is approved —
  `get_screenshot`, `get_elements` and `get_accessibility_tree` send screen contents, and a
  password typed through the server passes through the chat.

## Use it in an app repo

1. Commit `framework.config.json` at the repo root — schema
   [`framework.config.schema.json`](framework.config.schema.json), worked examples in
   [`examples/`](examples/).
2. Render: `npx sync-kit` writes **real files** (no symlinks). Files the kit doesn't own are never
   touched or deleted.
3. Gate: add `npx sync-kit --check` to CI — exits 1 when a kit-owned file has drifted.
4. Add every path from `npx sync-kit --list` to `.prettierignore`. The kit owns their exact
   bytes; a repo's Prettier reformatting them would make `--check` fail forever.
5. **Re-run `npx sync-kit` after every upgrade of this package.** Unlike the code packages, which
   app repos re-export, the rendered files are copies: they only change when `sync-kit` runs.

Dry run / review: `npx sync-kit --config <file> --out <dir>` renders into a folder only.

## Config keys the kit uses

Beyond paths and commands: `productName` (document titles), `exampleBf` / `exampleCommit` (naming
examples), `appPathOverrides` (per-app spec + data paths when an app deviates from the default
layout), `audit.rationaleDir` / `audit.rationaleNote` (where the audit rationale docs live; a
repo without the key has none, and the skills don't cite them), and `audit.sessionStateGlob` (0.34.0:
the paths the audit gate's C5.5 keeps out of commits, a `grep -E` pattern such as
`(^|/)\.state/`; without it C5.5 is reported as unchecked).

Optional, with defaults:

- `platform` — `"mobile"` (default: a native app through Appium) or `"web"` (a web app in a
  desktop browser). Sets the block flags `[[#mobile]]` / `[[#web]]` and `[[platformLabel]]`.
- `commands.fetchJiraStory` — the Jira story fetcher the Part 1 skills run (default
  `npx tsx <utilitiesDir>/tools/fetch-jira-story.ts`; with the tooling package installed,
  `npx igs-fetch-jira-story`).
- `zephyrReference` — the repo's doc for creating/updating Zephyr test cases (default
  `prompts/zephyr-create-testcase.prompt.md`). A repo-owned reference, such as the Zephyr client's
  README, also carries any missing client capability; `igs-push-to-zephyr` stops if the reference says
  the upsert calls don't exist.
- `extraTags` — canonical tags besides the app tags (type and priority tags, e.g. `@smoke`,
  `@P0`); with `apps[].tag` they form `[[canonicalTags]]`, which the audit gate's C9.2 checks
  for case-variants.

## Template syntax

Chosen so it never collides with the skills' own `{{RANDOM}}` data placeholder.

| Syntax                                                                  | Meaning                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `[[masterPrompt]]`, `[[commands.liveRunApp]]`, `[[audit.rationaleDir]]` | a config value (`audit.*` defaults applied)                                                                                    |
| `[[runnerName]]` `[[testFn]]` `[[boundedWait]]` `[[authBoundary]]` …    | derived from `runner` (`WebdriverIO`, `it()`, `genericWaitForDisplayed`, the auth/session mechanism, …)                        |
| `[[commands.liveRunFeature]]`, `[[handoffTemplateFile]]`                | derived: `<specPath>` filled from `specPathPattern`; basename of `handoffTemplate`                                             |
| `[[specPathNote]]`, `[[specOverridesList]]`, `[[dataOverridesList]]`    | derived from `appPathOverrides` (empty when none)                                                                              |
| `[[#flag]]…[[/flag]]`                                                   | kept only when the flag is true: `hasPathOverrides`, `hasRationaleDocs`, `zephyrPrompt`, `zephyrOwnReference`, `mobile`, `web` |
| `[[platformLabel]]`                                                     | derived from `platform`: `mobile` or `web`                                                                                     |
| `kit/files/[[handoffTemplate]]`                                         | placeholders work in kit file **paths** too                                                                                    |

A block that fills whole lines disappears with its line. A part that differs by platform is
written `[[#mobile]]<mobile text>[[/mobile]][[#web]]<web text>[[/web]]` with no newline between
the blocks, so the mobile render stays byte-identical; prove it with `npx sync-kit --check` in a
mobile repo. An unknown placeholder or flag, an
unbalanced block, two kit files rendering to one path, or an invalid config stops `sync-kit` with
exit 2.

## Changing the kit

Edit under `kit/`, then prove it:

- `npm test -w @igs/mobile-kit` — renders every example config and fails on an
  unrendered token, Playwright or web-layout text, a previous project's names, or a broken
  Markdown table; runs the rendered audit gate in throwaway git repos; checks the master-prompt
  checklist.
- Round-trip against a real app repo checkout:
  `node bin/sync-kit.mjs --check --target <path-to-app-repo>` — every difference it reports must
  be one you intended to ship.

## Consumer status

| Repo         | Status                                                                                                                                                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `igs-mobile` | First consumer. Renders 41 files; its config is `examples/igs-mobile.framework.config.json`. `examples/example-with-options.framework.config.json` (41 files) covers the default Zephyr prompt, path overrides and rationale docs |

# Changelog

All notable changes to this repo. The shared packages under `packages/` follow semver (a minor
version for a breaking change while they are 0.x); bump the package's version with its change.

## 2026-12-29 — Node 22 everywhere

The packages already need Node 22; the root `package.json`, the packages CI (now Node 22 and 24, was
20 and 24) and the docs still said 20. No code change, no package version change.

## 2026-12-29 — kit 0.38.0, wdio 0.17.3: skills, master prompt and audit match the new code

The same follow-up as in the Playwright repo.

- **Audit C2.1 also blocks the short forms** `.catch(() => false)` and `.catch(() => { return false; })`.
  Use `genericIsDisplayedWithin`, which is `false` on a timeout only.
- New optional `commands.repoChecks`: every skill that runs the static gates also runs the repo's own
  checks. Here `npm run check:repo` (named waits, scenario data, priorities), now also in the
  pre-commit hook; before, only CI ran them.
- `check:waits` also covers `web/`; the web sample's two waits are now named.
- `app-knowledge.md` has a new §5.5 for the repo's named waits, budgets and checks.
- The master prompt's examples use named waits, as its own rule R21 asks.
- `genericSwitchToWindow` waits for the `standard` tier by default (10 s, as before).

## 2026-12-29 — tooling 0.21.2: a failed test-case fetch lets Node end by itself

`igs-fetch-test-cases` called `process.exit(1)` straight after a failed Zephyr request, which can
crash Node on Windows (0xC0000409, seen intermittently). It now sets `process.exitCode`, as
`igs-fetch-jira-story` does. Same messages, same exit code 1; a test covers both failure paths.

## 2026-12-29 — brought up to mobile-common `a156fff` and capture-mobile `ba78ca6`

core 0.20.2, wdio 0.17.2, tooling 0.21.1, kit 0.37.0, usage 0.2.2, healing 0.2.2.

- **Breaking:** usage tracking and self-healing moved to `@igs/mobile-usage` and `@igs/mobile-healing`.
- **Breaking:** Node 22 or later.
- Test retries and named wait tiers; run limits in `config/runTimeouts.ts` (test 600 s, wait 30 s,
  one retry); app waits in `utilities/config/waits.ts`.
- Device Farm runs for iOS (`testspec.ios.yaml`); **not yet run on a device**.
- New gates `check:waits`, `check:scenario-data`, `check:priorities` (also in CI); lint now rejects
  `console` and over-long files.
- Kept from IGS only: the web support (`web/`, web commands now in `uiCommandsWebPage.ts`) and the
  test-case import. C10.3 (app reset) applies to the mobile render only.
- Not taken: the client's apps, run-study setup, app-specific iOS settings and the package registry.

## 2026-12-08 — wdio 0.11.0, kit 0.33.0: web apps on WebdriverIO, and the web/ test project

**Why.** The same skills and framework, for a web app in a desktop browser instead of a native app
through Appium. Additive: the mobile project renders and runs as before.

- **`@igs/mobile-wdio` 0.11.0.** `createWebWdioConfig` (local Chrome / Edge / Firefox; `BROWSER`,
  `HEADLESS`, `WORKERS`, `TC_SPEC`, `TC_GREP`, `ZEPHYR_ENABLED`; the page-load limit is a
  capability, so a `reloadSession()` keeps it; the mobile factory's Allure environment, console
  log, failure screenshot and Zephyr reporter), `isWebSession()`, and `UICommands` page commands:
  `genericOpenUrl`, `genericRefresh`, `genericGetUrl`, `genericGetTitle`, `genericGetAttribute`,
  `genericSelectByVisibleText`, `genericUploadFile`, `genericDragAndDrop`, `genericSwitchToWindow`,
  `genericSwitchToFrame`, `genericSwitchToMainDocument`. Device-only commands (keyboard, swipe,
  long press, orientation, background, context switches) throw a clear error in a desktop browser.
  New test file `test/web.test.mjs` (11 tests).
- **`@igs/mobile-kit` 0.33.0.** `framework.config.json` `platform`: `"mobile"` (default) or
  `"web"`. One kit text, `[[#mobile]]` / `[[#web]]` blocks and `[[platformLabel]]`: the master
  prompt (flat `LOCATORS` map, web locator priority, `resetBrowserState()`, the web factory,
  login and session rules), test-data strategy, audit catalog, AGENTS.md, templates and nine
  skills. Web-only audit C8.1 WARN scan (generated classes, `:nth-child`, indexed XPath in Page
  Objects). Example `examples/igs-web.framework.config.json`; master-prompt contract
  `webdriverio-web`; the render test forbids device APIs in a web render.
- **Audit gate fix (both platforms).** `automation-review.sh` reviewed the git root's files even
  when run from a project in a subfolder. It now reviews the folder that holds `audit/scripts/`
  and lists changed files with `git diff --relative`. Unchanged for a project at the repo root.
  Regression test in `test/audit-gate.test.mjs`.
- **`web/` test project.** Its own `framework.config.json` (`platform: "web"`), kit render
  (46 files), `config/wdio.conf.ts`, catalog and resolver (base URL per environment from `.env`),
  `utilities/utils/BrowserHelper.ts` (`resetBrowserState()`), the placeholder app
  `apps/SampleWebApp/` (sign-in pattern, locators not grounded), `tech-stack.md`, `CLAUDE.md`,
  `.env.example`. Root wiring: `npm run web:*` scripts, ESLint and Prettier ignores, lint-staged
  and the pre-commit gate run the web project's own lint and audit.

## 2026-12-03 — kit 0.32.0, tooling 0.18.2: confirmed by name, two PR merges per story, the run digest's real error, tests on Node 20 (port of mobile-common U37–U39)

**Why.** Ported from the mobile framework (there: tooling 0.17.2 (U37), kit 0.31.0 (U38), and the
CI fix U39). The numbers differ because this repo was already on kit 0.31.0 and tooling 0.18.1.

- **Confirmed = a name (kit 0.32.0).** A `confirmed` entry needs only the name of the PO or SQA
  who agreed it; the skills ask "Who agreed this?" and nothing else (no role, date, link or place).
  When the person answering says they are the PO or SQA, their own name is recorded and the skill
  goes on. Templates: "Confirmed by (name)" columns. Entries with a role and link stay valid.
- **Two merges per story (kit 0.32.0, AGENTS.md → Git).** PR 1: Part 1, merged before the Zephyr
  push. PR 2: the rest on `story/<STORY-ID>-<slug>` (the Zephyr key write-back, every task, the
  `igs-close-story` commit, which now runs before the merge). Between the two, skills commit and
  never ask for a PR or merge; pushing is the team member's choice. A heal stays its own PR.
  `igs-push-to-zephyr` searches every remote branch for a key already written for a case before
  it creates one (Zephyr has no DELETE).
- **The run digest reports the error that ended the test (tooling 0.18.2).** `igs-analyze-run`
  followed the first failed step; a UICommand step whose error a Page Object caught stays failed in
  Allure and came first. It now takes the step carrying the test's own error, else the last failed
  step, and a non-bare test error wins over a different step message. Regression test added.
- **Package tests on Node 20.** `process-kit`, `tooling` and `wdio` ran `node --test` with a
  glob, which `node --test` expands only from Node 21 (`packages-ci.yml` runs Node 20 and 24).
  `tools/run-node-tests.mjs` now lists each folder's `*.test.mjs` files.
- **run-analysis fixture without xvfb.** On Linux with no `DISPLAY` (a CI runner) WebdriverIO 9.32
  starts the worker through `xvfb-run`, which breaks its IPC ("write EINVAL"), so the fixture run
  wrote no results. The fixture sets `autoXvfb: false` (Chrome runs headless).
- **Checked** (Windows, Node 20.20.2): build and typecheck of the packages; kit 44/44, tooling
  190/193 (3 page tests skip without `@playwright/test`), wdio 107/107; app `tsc`, lint, audit
  gate PASS, `prettier --check .`, `npx sync-kit --check` 46/46.

## 2026-11-30 — core 0.16.0, wdio 0.10.0, tooling 0.18.1: timestamped screenshots and a global screenshot switch (port of mobile-common U36)

**Why.** Ported from the mobile framework (there: core 0.15.0, wdio 0.10.0, tooling 0.17.1, its
U36, which mirrors the web framework's B52). The core and tooling numbers differ because this repo
was already on core 0.15.0 and tooling 0.18.0. Screenshots in the report carried no date or time of
their own; the operator asked for the time in the image and one switch for screenshots.

- **core 0.16.0 (additive):** `@igs/mobile-core/screenshotStamp`: `stampPng(png, text?)` adds a
  dark strip **below** a PNG with the date and time (local with zone and UTC offset, then UTC), so
  the screen is not covered; `evidenceTimestamp()` gives the text. Pure Node (zlib, a built-in 5x7
  pixel font); a PNG it can't read is returned unchanged.
- **wdio 0.10.0:** `configureScreenshots({ screenshots?, screenshotTimestamp? })`,
  `screenshotsEnabled()`, `SCREENSHOTS_ENV` (`UI_SCREENSHOTS`). Every screenshot (UICommands,
  assertions, `ScreenshotManager`, the config's failure hook) gets the strip (default on). With
  the switch off (default on), success screenshots are skipped (`captureGenericScreenshot` returns
  `""`); failure screenshots are always taken. No export removed or renamed.
- **tooling 0.18.1:** its `@igs/mobile-core` pin moves to 0.16.0; no other change.
- **Behaviour change:** screenshots grow by the strip's height; `screenshotTimestamp: false` keeps
  the old images.
- **Checked:** core 207 tests and wdio 107 pass; tooling 188 of 192 (the one failure, 8.3 path
  spelling in `impact-map.changed.test.mjs`, fails the same before this change on this machine);
  root `tsc` and lint clean. Kit unchanged (0.31.0).

## 2026-11-27 — tooling 0.18.0: TypeScript types for zephyr-text (port of mobile-common U35)

**Why.** Ported from the mobile framework (there: tooling 0.17.0, its U35, which mirrors the web
framework's B51). The version number differs because this repo already used 0.17.0. Ported by content.
`@igs/mobile-tooling/zephyr-text` (0.17.0 here) shipped a `.mjs` with no `.d.ts`, so a TypeScript
consumer running `tsc` failed with TS7016 and wrote a local stub.

- **tooling 0.18.0 (additive, types only):** `scripts/lib/zephyrText.d.ts` types all six exports and
  the options (`MarkdownOptions`: `strip` plus the pattern options; `StripOptions`: `notePatterns`,
  `tailPatterns`, read-only arrays). The `exports` entry `./zephyr-text` is now
  `{ "types": ..., "default": ... }`, plus `typesVersions`; `scripts` was already in `files`, so the
  `.d.ts` ships. No runtime change; the kit is unchanged (0.31.0).
- **Type test:** `test/zephyr-text.types.test.mjs` runs `tsc` on `test/types/zephyr-text.check.ts`
  (imports by package name, `@ts-expect-error` wrong calls) and checks the declared exports equal the
  runtime exports. Runs with `npm test` in the tooling package.

**Consumers.** Test project: root pin `@igs/mobile-tooling` 0.17.0 to 0.18.0; no kit files change.

## 2026-11-25 — kit 0.31.0, tooling 0.17.0: Zephyr push text helpers (port of mobile-common U34)

**Why.** Ported from the mobile framework (there: kit 0.30.0, tooling 0.16.0, its U34, which in turn
ports the web framework's B50). The version numbers differ because this repo already used those.
Ported by content. A push script that sent raw markdown (`**bold**`, `[text](url)`, `---`) and
internal audit notes (`(CL-12, confirmed: ...)`, evidence file names, `Known defect I5: ...`) into
Zephyr's text fields now has helpers to send HTML without the notes. U34 was not merged in
mobile-common at the time of this port; a small re-sync may be needed if its PR changes.

- **tooling 0.17.0 (new, additive):** `@igs/mobile-tooling/zephyr-text` exports
  `markdownToZephyrHtml`, `markdownInlineToZephyrHtml`, `stripInternalNotes`, `escapeHtml` and the
  default pattern lists. Pure functions; note and tail patterns are overridable per call. Nothing
  runs by itself and no consumer changes until a push script imports the helpers. Tests:
  `test/zephyr-text.test.mjs`. README section added.
- **kit 0.31.0 (text only):** `igs-push-to-zephyr` §2 gains "Text sent to Zephyr: HTML, no internal
  notes" (the tooling version reads 0.17.0 here) and a Rules line. Forward-only: it applies to the
  next push; nothing is audited and no gate is added.

**Consumers.** Test project: kit files re-rendered with `sync-kit`.

## 2026-11-25 — kit 0.30.0, tooling 0.16.0: seven rule promotions from a story close (port of mobile-common U33)

**Why.** Ported from the mobile framework (there: kit 0.29.0, tooling 0.15.0, its U33, which in turn
ports the web framework's B49). The version numbers differ because this repo already used those.
Ported by content. Kit text only plus one tooling change; forward-only, nothing here is a new gate.
One hunk in `igs-close-story` (§8 and §9.3 wording) was applied by hand because this repo's text
differs (the tooling version thresholds read 0.14.0 and 0.16.0 here).

- **Exact generated counts.** `igs-detail-story` and the story template: counts of generated
  items in task prose are exact; manifest and other repo-wide counts are written as
  `count at start + N`, relative to the starting HEAD.
- **Shared users in the story gate.** `igs-plan-automation-tests`: specs of shared users go in the
  story's live gate (batched regressions allowed).
- **Prettier before the first stamp.** `igs-author-test-scripts`: `prettier --write` on touched
  files before the first `t_first_acceptance` stamp.
- **Annotations from Allure results.** Live gates read test annotations from
  `allure-results/*-result.json` or the `igs-analyze-test-run` digest; the `spec` reporter prints none.
- **Close against `origin/<default>`.** `igs-close-story` §3, §3a, §8: compare after
  `git fetch origin`.
- **Suites diff at close.** `igs-close-story` §9.3 checks that the `test-suites.json` diff touches
  only the story's rows.
- **Tooling 0.16.0: in-place story sync.** `igs-test-suites sync --story` / `--keys` inserts or
  refreshes only the story's rows and no longer re-sorts the file (`list.mjs` `syncList` returns
  `inPlace`; `writeList({ sort })`). One new test in `test-suites.test.mjs`.

**Consumers.** Test project: kit files re-rendered with `sync-kit`. Not ported: the web API skills.

## 2026-11-24 — kit 0.29.0: eight rule promotions from a story close (port of mobile-common U32)

**Why.** Ported from the mobile framework (there: kit 0.28.0, its U32, which in turn ports the web
framework's B47). The version numbers differ because this repo already used those. Text only: no
package code, audit script or master prompt changes, and nothing here is a new gate (forward-only:
every rule applies to new tasks and new code). Ported by content; the one hunk each in
`igs-heal-test-scripts` and `igs-plan-automation-tests` was applied by hand because this repo's
text differs (`FEAT-<n>` batches, `igs-import-test-cases`).

- **Key-complete data and spec contracts.** `igs-detail-story` §2 and the task template: a
  `TASK-DATA` row lists every key its spec rows read, no "as TC03" shorthand; acceptance counts
  come from the same list as the Spec lines.
- **A line for every pinned member.** `igs-detail-story` §2 and the task template; the planner
  checks it before a task goes out (`igs-plan-automation-tests` §2).
- **Page Object reads are bounded and tolerate absence.** `igs-detail-story` §2 and
  `igs-review-test-scripts` §3: a read of an element that can be empty, hidden or absent gates on
  `UICommands.genericIsDisplayedWithin(el, <short timeout>)` and returns the empty value; no
  unbounded `waitUntil` or poll loop.
- **Probe every `unobserved` step before automating it.** `igs-detail-story` §2 and
  `igs-plan-automation-tests` §1.
- **Single-launch assumptions.** `igs-detail-story` §2 and `igs-review-test-scripts` §3: a case
  that launches the app more than once in one session checks the shared launch / sign-in / PIN
  functions for something that holds only on the first launch.
- **Live gates run from a pinned, detached worktree.** `igs-plan-automation-tests` §2 and
  `igs-close-story` §4.
- **Discovery scripts.** `igs-detail-story` §2 step 1a: dump the whole alert / dialog / sheet
  container, read lists after they settle, swipe and re-read, write probe output outside
  `allure-results/`.
- **Executor hygiene.** `igs-author-test-scripts` §4 and §6, `igs-heal-test-scripts` and
  `AGENTS.md` → Editing: no in-place stream edits (`perl -pi`, `sed -i`, `awk -i inplace`, `tee`
  over the file read, redirect back onto it); metrics timestamps are stamped by command at the
  moment.

Not ported: the web API skills (none here).

## 2026-11-23 — kit 0.28.0, tooling 0.15.0: manifest YAML check, step budget, no constant BF outputs, settle on the loader, unique attempts

**Why.** Ported from the mobile framework (there: kit 0.27.0, tooling 0.14.0, its U31, which in
turn ports the web framework's B46). The version numbers differ because this repo already used
those. Each rule answers something seen at a story's close: `sync-manifest` said `IN SYNC` on a
manifest that was not valid YAML; a business function returned a constant `true` that its spec
asserted; a list was read after a toast, before its rows had loaded; a spec task's size estimate
was used as its line cap; two metrics rows of one task had the same attempt number; and an
acceptance line read a file outside the task's Touches that already failed before the task.

- **`igs-sync-manifest` checks the file is valid YAML (tooling 0.15.0).** It reads the entries
  line by line, so it could not see a YAML error (an unquoted value holding `: `). It now also
  parses the file and prints
  `⚠️ manifest.yaml is not valid YAML (line L:C): <reason> — run npx igs-validate-manifest <App>`;
  the status line and exit 0 stay as they were. New opt-in `--strict`: status `❌ NOT VALID YAML`,
  nothing written (also with `--write` / `--add-only`), exit 1. New tests in
  `test/manifest.test.mjs`.
- **Manifest validity in the gates (kit 0.28.0).** `igs-detail-story` §4 and the master prompt §14
  add `npx igs-validate-manifest <App>` → `1/1 manifests valid` to a `TASK-BF`'s acceptance.
  `igs-close-story` §3 runs it for each app whose manifest the branch touched and compares with
  `main`: already invalid there is reported, made invalid by the branch is a FAIL.
- **Size estimate is not the line cap (kit 0.28.0).** The task template and `TASK-FORMAT.md` §1
  put a spec's estimate next to the C10.1 budgets (spec ≤ 300 lines, each `step()` ≤ 50, other
  files ≤ 400). A line-cap acceptance always uses the budget.
- **Step budget (kit 0.28.0).** C10.1 counts each `step()` body (≤ 50) and ≤ 50 lines outside the
  steps, instead of the whole test body. This relaxes the rule; `automation-review.sh` only gains
  a footer line.
- **No constant in an asserted BF output (kit 0.28.0).** Master prompt §7.2.1, §14 and Appendix A:
  a field a spec asserts is read from the screen after the action, never a literal `true`/`false`.
  New manual audit row **C1.10**, checked by `igs-review-test-scripts` §3 and
  `igs-plan-automation-tests` §3.
- **Wait for the list's loading indicator, not a toast (kit 0.28.0).** Master prompt §10, §14 and
  Appendix A (`UICommands.genericWaitForLoaderGone`). New manual audit row **C4.7**. The
  `igs-detail-story` selector inventory pins the loading indicator of every list a `TASK-BF`
  reads.
- **A reference value names its form (kit 0.28.0).** `TASK-FORMAT.md` §2, `igs-detail-story` §2
  and the task template: say whether the field wants a label, title or code, and which data field
  holds it.
- **Unique attempt numbers (kit 0.28.0).** `TASK-FORMAT.md` §9, `igs-author-test-scripts`,
  `igs-heal-test-scripts` and the planner: a later attempt is the task's highest `attempt` plus
  one; only a `"corrects": true` row reuses a number. `igs-close-story` §7 flags
  `duplicate attempt number: <task> <n>`, WARN only; rows from before kit 0.28.0 are listed, not
  held against the story.
- **Acceptance lines read only Touches files (kit 0.28.0).** `TASK-FORMAT.md` §4,
  `igs-detail-story` §4, the planner and the task template. A line that reads another file is run
  by the planner first, with its expected output in the task; one that already fails for a reason
  the task does not fix is a spec defect.
- **Fix: `igs-close-story` §7 named the wrong kit version** for the blank-stamp planner note
  ("kit 0.34.0", the web framework's number, carried over in the 0.27.0 port). It now reads kit
  0.27.0, the version that added the note here.
- **Not ported.** The web framework's API connection-reset retry and Playwright click retry (the
  mobile framework did not take them either: WebdriverIO already refetches a stale element and
  waits up to `waitforTimeout`), and the web API skills (no API skills here).

Re-rendered with `npx sync-kit`: 17 files (6 skills in `.claude/skills/` and `.github/skills/`,
the master prompt, `TASK-FORMAT.md`, `templates/task.md.template`, `audit/CodeReviewSkill.md`,
`audit/scripts/automation-review.sh`).

## 2026-11-21 — tooling 0.14.0, core 0.15.0, wdio 0.9.5, kit 0.27.0: scoped suite sync, worktree usage import, blank-stamp notes

**Why.** Ported from the mobile framework (there: tooling 0.13.0, core 0.14.0, wdio 0.9.4, kit
0.26.0, which in turn ports the web framework's B45). The version numbers differ because this
repo already used those. A close that wanted one story's test keys in `test-suites.json` could
only run a bare `sync`, which adds every missing key; the usage snapshot found no transcripts for a
story worked in a linked git worktree; and a blank `t_first_acceptance` reached the close with no
note from the planner.

- **`igs-test-suites sync --story <KEY,…>` / `--keys <KEY,…>` / `--dry-run` (tooling 0.14.0).**
  `--story` limits `sync` to the tests whose case ID is `<KEY>-TC<n>` (`PROJ-1` never takes in
  `PROJ-10`); `--keys` to these Zephyr keys (`PROJECT-T1234`). Both take comma-separated values,
  repeat, and combine. In scope, `sync` adds, refreshes and (with `--prune`) removes as before;
  every other row stays exactly as it is, and the other missing tests are counted (`left out`),
  not added. A key or story no test carries is reported; a malformed one exits 2. `--dry-run`
  prints the changes and writes nothing. A bare `sync` is unchanged. New export `scopeFilter`;
  `syncList` takes an `only` option.
- **`igs-usage … --worktrees` (core 0.15.0).** `import-claude-code --worktrees` and
  `snapshot --import --worktrees` also read the Claude Code transcript folders of the repo's
  other working trees: its main checkout and every linked worktree (`git worktree list`),
  wherever it lives. A folder named after another spelling of a tree's path (a Windows short `~1`
  name) is matched by the working directory its transcripts record. The snapshot still counts
  only the story's branches. Off by default: without the flag nothing changes (the pre-commit hook
  keeps its command). New exports: `gitWorktreeDirs`, `findClaudeCodeWorktreeTranscriptDirs`, and
  the import option `worktrees`. `--worktrees` needs `--import` on `snapshot` and is refused with
  `--transcripts` (exit 2).
- **wdio 0.9.5, tooling 0.14.0:** re-pin core 0.15.0.
- **Blank stamps get a planner note (kit 0.27.0).** `igs-plan-automation-tests` §3 and §5: the
  planner-log row of a review should name each blank stamp (`t_first_write`,
  `t_first_acceptance`, …) and its reason (the executor's words, or `reason not given`), and the
  checkpoint lists them. A blank stays blank, never back-filled. A should, not a gate.
  `igs-close-story` §7 adds the flag `blank stamp without a planner note`, WARN only.
- **Close skill uses the new options (kit 0.27.0).** `igs-close-story` §9 step 3 adds the story's
  tests to `test-suites.json` with `sync --story <STORY-ID>` (dry run first), never a bare `sync`,
  after checking the tooling version (an older `sync` ignores `--story` and `--dry-run` and would
  write every missing key; `--story` needs tooling 0.14.0 here). Step 5 stages `test-suites.json`.
  §7a step 1 runs the usage snapshot with `--worktrees` (core 0.15.0 or later), with a fallback for
  an older core.
- **Not ported.** The ESLint ignore for `**/playwright.local*.config.*` (Playwright-only; the
  WebdriverIO configs here are committed and inside the tsconfig project) and the web API planning
  skills (no API skills here).

Re-rendered with `npx sync-kit`: 4 files (`igs-plan-automation-tests` and `igs-close-story`,
in `.claude/skills/` and `.github/skills/`).

## 2026-11-20 — kit 0.26.0: the 5 C's check reads `app-behaviour.md` before raising an issue

**Why.** A doubt that the Product Owners' file already answers should not become an open issue
or a manual-only case. Ported from the mobile framework (there: kit 0.25.0). Text only; no code
changes.

- **`igs-plan-manual-tests` §2:** for every doubt the 5 C's check finds, read the screen's or
  feature's section in `app-behaviour.md` (an app without it: `app-knowledge.md` §3). A
  `confirmed` row closes the doubt (the plan cites it); where it differs from the AC's wording,
  the row wins and the difference is a `resolved` issue citing it. Only a doubt no row answers
  is an `open` issue, and it names the section checked ("app-behaviour › <screen>: no row on …").
- **`igs-import-test-cases` §4** (this repo's own skill): the same rule for each imported case.
- **`igs-author-manual-tests`:** before writing a case around an open issue, read the screen's
  section; a `confirmed` row resolves the issue and the case follows the row.
- **`igs-review-manual-tests`:** a finding for an open issue or a manual-only case a `confirmed`
  row already answers, a case asserting the AC's wording over a `confirmed` row, and an open issue
  raised on kit 0.26.0 or later that does not name the section checked.

Re-rendered with `npx sync-kit`: 8 files (4 skills in `.claude/skills/` and `.github/skills/`).

## 2026-11-20 — kit 0.25.0, tooling 0.13.0: `app-behaviour.md`, the Product Owners' file

**Why.** How the app behaves (`app-knowledge.md` §3) is product knowledge the Product Owners
should own, in its own file. Ported from the mobile framework this repo came from (there: kit
0.24.0 / tooling 0.12.0); the version numbers differ because this repo already used those for
its test-case import. Opt-in: nothing changes for an app until it has an `app-behaviour.md`.

- **`templates/app-behaviour.md.template` (new, kit).** `apps/<App>/app-behaviour.md`: how the app
  behaves, a heading per screen or feature and `Fact | Status | Source` rows, in plain words. A
  Product Owner's row is `confirmed`, and the pull request that adds it counts as the reference;
  a tester may add an `observed` row for a Product Owner to confirm. Only table rows count as
  facts.
- **`app-knowledge.md.template` (kit).** Now the testers' file. §3 keeps its heading as a pointer
  to `app-behaviour.md`, so §4 and §5 keep their numbers; a test-side point about behaviour
  (locators, timings) goes in §5.
- **Skills, `AGENTS.md`, master prompt, `story-notes` template (kit).** The planners, authors,
  reviewers, `igs-detail-story`, `igs-diagnose-failure` and `igs-import-test-cases` (this repo's
  own skill: its grounding and 5 C's _Consistent_ / _Correct_ checks) read `app-behaviour.md`, or
  `app-knowledge.md` §3 in an app without it. `igs-close-story` suggests
  `### Suggested for app-behaviour` rows. Skills never write either file on their own.
- **Impact map (tooling 0.13.0).** Reads `apps/<App>/app-behaviour.md` (every `##`–`####` heading
  a screen or feature, every table row a fact); an older §3 is still read beside it. A Markdown
  alignment row is no longer read as a fact. `--check-conventions` adds a **warning**
  (`behaviour-location`) when §3 still holds rows beside an `app-behaviour.md`. New test
  `impact-map.app-behaviour.test.mjs`.
- **This repo:** `apps/SampleApp/app-behaviour.md` created from the template and
  `apps/SampleApp/app-knowledge.md` refreshed from the new template (both still unfilled
  placeholders); `tech-stack.md`, `README.md` and `STATUS.md` name the new file.

Re-rendered with `npx sync-kit`: 46 kit files (the new template).

## 2026-11-20 — kit 0.24.1: repo review — README, tech-stack.md, leftover names

A full review of the repo against its docs. No behaviour change in any package.

- **tech-stack.md, brought in line with this repo.** The MCP row said sending app screens to an AI
  was already approved — that was the previous product's approval; it now says not yet approved
  for this product (§9 #19), as the self-healing section does. Story IDs are the Jira key
  (`PROJ-12`) — folder, branch, commits and case IDs — and `framework.config.json`'s example
  commit follows (`AGENTS.md` re-rendered). §10 test scope is **all priorities** (the P0/P1-only
  limit was the previous product's decision; how to add a limit is kept as a comment). Commands now
  name the shared-package build, typecheck and tests; self-healing is `off` (it said `suggest`);
  skills are two `sync-kit` copies (not symlinks); `packages/**` is a trust boundary; resolved
  open items (harness model, `kb/` location, `<REPO_ROOT>`, branch naming) marked so; stale dates
  and a missing `buildspec.yml` reference removed.
- **README.md.** Versions (TypeScript 6, Prettier 3, Appium 2 or 3), `appium driver doctor`, the
  Device Farm steps and bundle as they are, the real spec and test ID in examples, the real
  timeout setting; every environment variable the code reads; a real-iPhone section
  (`npm run ios:wda`); Zephyr settings; the full npm scripts table; CI workflows; pointers to the
  other root docs; table of contents; two rendering fixes; leftover names, dates and pre-merge
  sentences removed.
- **Package READMEs:** kit counts (14 skills, 45 files), no "study data" wording, real example
  paths.
- **Leftover names:** previous Jira keys and app names in a core test, a core JSDoc example and a
  wdio test fixture replaced; "Okta/MFA" is "SSO/MFA" in the kit's handoff template and
  `igs-diagnose-failure` (kit 0.24.1, text only); a catalog comment's example role. Core and wdio
  keep their versions (comments and tests only).
- **`tsx` 4.23.15** is now a direct dev dependency (two npm scripts run it; it only came in
  through `@wdio/cli` before).

## 2026-11-20 — kit 0.24.0, tooling 0.12.0, core 0.14.0, wdio 0.9.4: automate from test cases without a story

**Why.** Teams often have test cases (one, or a feature's worth) but no Jira story to plan from;
the cases may be in Zephyr, in a Jira issue, in a file, or only in someone's message. The story
flow (`igs-plan-manual-tests` and its 5 C's check of the story) is unchanged; this adds a second
way into the same artifacts. Everything new is opt-in: no existing check gets stricter.

- **New skill `igs-import-test-cases` (kit).** Loads the cases into the batch's `source/` folder
  (read-only copies), asks for the feature notes (`story-notes.md`, as for a story), runs a
  **5 C's check on each case** (Clear, Concise, Complete, Consistent, Correct — plus an
  automation check that only sets `Automation Candidate`), logs failures in `issues.md` as
  blocking or minor, marks each case against existing cases with the impact map's `--overlap`,
  and writes the batch's `test-plan.md` (one row per case, Source `IMPORTED`) and the standard
  Manual Test artifacts. It imports, it does not redesign: form changes only; a change of meaning
  is a person's decision in `issues.md`. A feature batch is `apps/<App>/test-artifacts/FEAT-<n>/`
  with cases `FEAT-<n>-TC##` — the ID form the impact map, the audit and the Zephyr reporter
  already read, so no tool needed changing for it. A single case is a batch of one.
- **Existing skills (kit):** `igs-review-manual-tests` reviews an imported batch against its
  `source/` files (every source case accounted for; faithful; decomposition not required).
  `igs-push-to-zephyr`: an imported batch's project is `ZEPHYR_PROJECT_KEY`; before its first push
  the operator is told that cases fetched from Zephyr will be overwritten with the approved
  artifact and new ones created, and only the cases they say yes to are pushed.
  `igs-plan-manual-tests` and `igs-author-manual-tests` point to the new skill;
  `igs-plan-automation-tests` plans a batch like a story. `AGENTS.md`, and the test-plan, manual
  test, issues and story templates, describe the batch (comments and an optional `**Source:**` line).
- **`igs-fetch-test-cases` (tooling 0.12.0).** Read-only CLI: `npx igs-fetch-test-cases <KEY>...
--app <App> --batch FEAT-<n>` (or `--folder "<Zephyr folder>"`) writes each case — status,
  priority and folder names, objective, precondition, steps, custom fields — to
  `source/<KEY>.md`; an existing file is kept unless `--force`, which reports whether Zephyr
  changed. Needs `ZEPHYR_API_TOKEN`, `ZEPHYR_PROJECT_KEY`.
- **`ZephyrClient` (core 0.14.0), read-only additions:** `getTestSteps(key)`,
  `listTestCasesInFolder(name)` (a missing folder throws; nothing is created) and
  `nameOf(kind, id)` (status, priority or folder name by id). `idOf` is unchanged.
- **wdio 0.9.4:** depends on core 0.14.0; no code change.
- **This repo:** `tech-stack.md` (feature batch IDs and the fetch command; the P0/P1 scope row for
  the new skill), `README.md`, `.prettierignore` (the new rendered skill files).

Re-rendered with `npx sync-kit`: 45 kit files (the new skill in `.claude/skills/` and
`.github/skills/`).

## 2026-11-20 — kit 0.23.0: four process rules

Text only: no code in core, wdio or tooling changes. The new close-story checks are WARN, never
FAIL.

- **Test the old code path before naming a cause.** `igs-diagnose-failure` and the triage in
  `igs-plan-automation-tests` §4: a before/after correlation does not make a change the cause of a
  slowdown or failure. Show it in a trace or a run of the old code path (or with the change
  switched off), and say in the RCA how it was checked.
- **Copy pinned content, never retype it; keep pinned checks backslash-free.** `TASK-FORMAT.md`
  §1, `igs-author-test-scripts` §4 and `igs-heal-test-scripts` §2: pinned code or data is extracted
  byte for byte (a small script in a uniquely named temp folder) or applied as a pinned
  `git apply` diff, never retyped or written through a shell heredoc. Where a check needs a
  backslash, give a backslash-free check alongside it.
- **A task's own `Depends on` decides when it can run, not list order.** `igs-author-test-scripts`
  §2 and `TASK-FORMAT.md` §8.
- **Metrics rows.** `TASK-FORMAT.md` §9, `igs-author-test-scripts` §6 and `igs-heal-test-scripts`
  §5: a `stopped` row carries a `failure_class` and no `t_commit`; `t_first_write` and
  `t_first_acceptance` are stamped by command, and a missed one stays `null` and is named in the
  report. `igs-close-story` §7 flags rows that break this (WARN).

Re-rendered with `npx sync-kit`: 11 files (5 skills in `.claude/skills/` and `.github/skills/`,
plus `TASK-FORMAT.md`).

## 2026-11-20 — repo created

- One repo for the IGS mobile product: the shared WebdriverIO framework as npm workspaces
  (`@igs/mobile-core` 0.13.0, `@igs/mobile-wdio` 0.9.3, `@igs/mobile-tooling` 0.11.0,
  `@igs/mobile-kit` 0.22.0, all private) and the test project that uses them.
- Names: packages `@igs/mobile-*`, CLIs and skills `igs-*`, env vars `IGS_*` (e.g.
  `IGS_SELF_HEALING_MODE`), local data folders `.igs-usage/`, `.igs-healing/`, git config key
  `igs.author`.
- Placeholder app `apps/SampleApp/` (sign-in pattern, placeholder locators) and a neutral env
  catalog.
- Self-healing `off` until approved for this product.
- Packages build with TypeScript 6 (`ignoreDeprecations: "6.0"` in `tsconfig.base.json`).
- CI: `ci.yml` (test project) and `packages-ci.yml` (shared packages) use `npm ci`; the lockfile is
  committed. Device Farm bundles `packages/` sources and builds them on the host.

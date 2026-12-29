# @igs/mobile-tooling

Presets and scripts every mobile (WebdriverIO) app repo uses. No runtime code.

## ESLint — `@igs/mobile-tooling/eslint`

`buildEslintConfig(options)` builds the flat config: the shared baseline rules plus the
`webdriverio` preset (the WebdriverIO test project's rules).

| Option                                   | Default    | What                                                                                        |
| ---------------------------------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `preset`                                 | (required) | `webdriverio`                                                                               |
| `isCI`                                   | `false`    | heavy import rules (`import-x/no-cycle`, `import-x/namespace`); the pre-commit gate sets it |
| `isReportUnusedDisableDirectivesEnabled` | `false`    | warn on unused `eslint-disable` comments                                                    |
| `tsconfigRootDir`                        | `"./"`     | pass `import.meta.dirname`                                                                  |
| `wdioGlobals`                            | `true`     | WDIO (`browser`, `driver`, `$`, `$$`), node and mocha globals                               |
| `importOrder`                            | `true`     | `import-x/order` as a warning                                                               |
| `prettierRule`                           | `true`     | Prettier as the `prettier/prettier` rule (needs `prettier`)                                 |

Unknown options throw. Formatting (quotes etc.) is never set here: `prettier/prettier` reads the
repo's own `.prettierrc`.

The builder ignores run outputs and scratch folders at any depth: `allure-results/`,
`allure-report/`, `.allure/`, `reports/`, `log/`, `logs/`, `node_modules/` and the gitignored
`jiraupdate/` folders.

`eslintOverrides` is the pre-commit overlay (the same ignores; downgrade
`no-require-imports`, `no-unused-vars` and `no-explicit-any` to warnings).

In an app repo:

```js
// eslint.config.mjs
import { buildEslintConfig as buildSharedEslintConfig } from "@igs/mobile-tooling/eslint";

export const buildEslintConfig = (options = {}) =>
  buildSharedEslintConfig({ preset: "webdriverio", ...options });

export default buildEslintConfig({ tsconfigRootDir: import.meta.dirname });

// eslint.config.overrides.mjs
export { eslintOverrides as default } from "@igs/mobile-tooling/eslint";
```

`eslint.config.pre-commit.mjs` stays in the repo. The plugins are dependencies of this package;
`eslint` (and `prettier`, for `prettierRule`) are peers.

## tsconfig base — `@igs/mobile-tooling/tsconfig/webdriverio-esm.json`

ES2022, ESM + `bundler` resolution, `strict`, `noEmit`, `allowImportingTsExtensions`,
`resolveJsonModule`, `isolatedModules`, `skipLibCheck`, `allowJs`.

The base holds **no path-valued options and no `types`**: paths resolve relative to the base file
(inside `node_modules`), and the WDIO type packages are the repo's own dependencies. So each repo
keeps its own `types` and `include`:

```json
{
  "extends": "./node_modules/@igs/mobile-tooling/tsconfig/webdriverio-esm.json",
  "compilerOptions": {
    "types": ["node", "@wdio/globals/types", "expect-webdriverio", "@wdio/mocha-framework"]
  },
  "include": ["config/**/*.ts", "apps/**/*.ts", "utilities/**/*.ts", "scripts/**/*.ts"]
}
```

Write `extends` as the `./node_modules/...` file path, not the package name: `tsc` resolves
both, but VS Code's TypeScript reports the package-name form as "File … not found".

## Tool scripts (bins)

Run from the repo root.

| Command                   | What                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `igs-analyze-run`         | Run analyzer: where each failed test failed and why, from `allure-results/`. See [Run analyzer](#run-analyzer--igs-analyze-run)                                                                                                                                                                                                                               |
| `igs-code-quality-report` | Per-developer scorecard: ESLint + pattern checks, attributed by `git blame`; saves `reports/code-quality-<date>.json`. Options `--app --file --since --output`                                                                                                                                                                                                |
| `igs-sync-manifest`       | Keeps `apps/<App>/manifest.yaml` at one entry per business-function file: dry run (default), `--add-only`, `--write`; warns on invalid YAML, `--strict` fails on it                                                                                                                                                                                           |
| `igs-fetch-jira-story`    | Saves a Jira issue as `apps/<App>/test-artifacts/<KEY>/<KEY>.md` (or `--out <dir>`); `--force` refreshes and prints the AC lines that changed. Also writes `story-notes.md` beside it from the repo's `templates/story-notes.md.template` (one row per AC), never overwriting one that exists                                                                 |
| `igs-fetch-test-cases`    | Read-only: saves existing Zephyr test cases — by key, or every case in one `--folder` — as `apps/<App>/test-artifacts/<BATCH-ID>/source/<KEY>.md` (name, status, priority, folder, objective, precondition, steps, custom fields) for `igs-import-test-cases`. `<BATCH-ID>` is `<PREFIX>-<number>` (e.g. `FEAT-1`); an existing file is kept unless `--force` |
| `igs-validate-manifest`   | Validates the app manifests against the schema below                                                                                                                                                                                                                                                                                                          |
| `igs-test-suites`         | Test suites (Smoke / Sanity / Regression) from one list file instead of a tag on every test: sync, check, run (wdio with `TC_GREP`), Excel export / import. See [Test suites](#test-suites--igs-test-suites)                                                                                                                                                  |

- `igs-code-quality-report` needs no settings. Three recorded fixes over the original (decision
  A8): `--since=N` sets the commit window (default 7), child errors are discarded without the
  Windows-only `2>nul`, and the "Total commits" / "This week" columns are real counts.
- `igs-sync-manifest` needs no settings. `igs-fetch-jira-story` reads the valid apps from
  `framework.config.json` (`apps[].name`) and needs `JIRA_HOST`, `JIRA_EMAIL`, `JIRA_API_TOKEN`
  (from `.env`, loaded with `dotenv`). Both log through `@igs/mobile-core`'s `log`.
- `igs-fetch-test-cases` reads the valid apps the same way and needs `ZEPHYR_API_TOKEN` and
  `ZEPHYR_PROJECT_KEY` (every key must be in that project); `ZEPHYR_BASE_URL` overrides the API
  address. It only reads (GET) through `@igs/mobile-core`'s `ZephyrClient`.

The kit's skills and the master prompt cite `npx igs-fetch-jira-story` / `npx igs-sync-manifest`.

The web framework's `igs-check-layer-integrity` is not here: its rules look for Playwright
calls (`page.locator/click/fill`) and the web layout, so it can't check WDIO code. Layer rules
for WDIO code are the audit gate's C3 checks.

## Zephyr push text — `@igs/mobile-tooling/zephyr-text`

Pure helpers for a repo's own Zephyr push script (mobile-common has no shared push CLI; the
`igs-push-to-zephyr` skill tells the consumer's script to use these). Only the text sent to
Zephyr changes; the manual-test artifacts keep their notes.

- `markdownToZephyrHtml(textOrLines, options)`: markdown to HTML blocks. Links become `<a href>`
  (`&` escaped once), `**x**` / `*x*` become `<strong>` / `<em>`, backticks and `---` / `***`
  lines are dropped, line runs become `<ul>` / `<ol>` / `<p>`. Notes are stripped first.
- `markdownInlineToZephyrHtml(line, options)`: the same for one line, without block wrapping.
- `stripInternalNotes(text, options)`: removes internal audit notes. A parenthetical group (or
  one `;` segment of it) matching a note pattern goes, a group whole only when every segment is a
  note; a trailing `Known defect I<n>:` / `Evidence:` tail is cut; leftovers are tidied.
- `DEFAULT_NOTE_PATTERNS`: `CL-<n>`, `confirmed:`, `relayed by`, `observed on qa`, `*.png`,
  `app-behaviour(.md)`, `I<n>`, `Evidence:`. `DEFAULT_TAIL_PATTERNS`: `Known defect I<n>`,
  `Evidence`. `escapeHtml(text)`.

Types ship with it (`scripts/lib/zephyrText.d.ts`; `MarkdownOptions`), so `tsc` needs no local stub.

Options: `notePatterns` (`RegExp[]`), `tailPatterns` (regex sources; `[]` cuts no tail), `strip`
(default `true`; `false` skips note stripping).

## Test suites — `igs-test-suites`

Runs tests by suite (Smoke, Sanity, Regression) from one list file, `test-suites.json` at the repo
root, instead of a tag on every test. Same command as web-common's (web tooling 0.10.0), with
WebdriverIO in place of Playwright. One row per test, keyed by its **Zephyr test-case key**
(`PROJ-T1533`): the `it(…)` / `test(…)` title holds `[T1533]` before the MTC-ID
(`[T1533] [PROJ-14-TC22]: …`, written back by push-to-zephyr), and the project comes from the
MTC-ID. Tests are read from `apps/<App>/**/*.spec.ts`, as the impact map reads them.

- **Not listed:** a test with an MTC-ID but no key yet (not pushed to Zephyr), and a test whose
  title uses another ID form (`[T2113] …`, `[TC001] …`, `T2113: …`: no MTC-ID, so no project for
  the key). `sync` and `check` count them; neither is a `--strict` failure.
- **Suites nest in list order.** A test in `Smoke` also runs in `Sanity` and `Regression`; `None`
  leaves a test out of every suite. `defaultSuite` (default: the last) is what a new test gets.
- **Only `suite` is yours.** `caseId`, `app`, `description`, `spec` and `priority` come from the
  code and are refreshed by `sync`. Priority is an `@P<n>` word in the title (mocha has no tag
  option), else a `{ tag }` argument; `@tag` words are left out of the description.

| Command                                     | What                                                                                                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sync [--prune]`                            | Adds new tests (in `defaultSuite`), refreshes the code columns, keeps every suite choice. Rows whose test is gone stay unless `--prune`                                      |
| `sync --story <KEY,…>`                      | The same, for one story's tests only (case IDs `<KEY>-TC<n>`; `PROJ-1` never takes in `PROJ-10`). Every other row stays as it is; other missing tests are counted, not added |
| `sync --keys <KEY,…>`                       | The same, for these Zephyr keys only (`PROJECT-T1234`). Combines with `--story`; repeat an option or comma-separate its values. A key no test carries is reported            |
| `sync … --dry-run`                          | Prints what `sync` would add, refresh or remove; writes nothing                                                                                                              |
| `check [--strict]`                          | Tests missing from the list, rows whose test is gone, a suite value that is not a suite. Warns (exit 0); `--strict` exits 1                                                  |
| `list <suite>`                              | The Zephyr keys in a suite. An unknown or empty suite exits 2 (a run of no tests must not pass)                                                                              |
| `grep <suite>`                              | A `TC_GREP` value for the suite, brackets raw (`[(?:T1533] [PROJ)-`): the wdio config escapes `[` and `]` in `TC_GREP` and reads the rest as a regex                         |
| `run <suite> [--config <file>] [-- <args>]` | `wdio run <config> <args>` with `TC_GREP` set (config default `config/wdio.conf.ts`). WebdriverIO's CLI is started with Node, no shell (the `\|` is safe on Windows)         |
| `export [--out <file>]`                     | The list as `.xlsx` (default `test-suites.xlsx`): Suite is a drop-down of the suites and `None`; a "How to use" sheet. An empty list exports a valid sheet                   |
| `import <file> [--dry-run]`                 | Reads only Zephyr key and Suite back from an edited sheet. A bad value or an unknown key writes nothing (exit 1)                                                             |

At a story's close, `sync --story <STORY-ID>` adds that story's tests without sweeping in
other stories' missing tests (check with `--dry-run` first).

`--file <path>` uses another list. Suite names are case-insensitive. In an app repo, typical
scripts:

```json
"suites:sync": "igs-test-suites sync",
"suites:check": "igs-test-suites check",
"suites:export": "igs-test-suites export",
"suites:import": "igs-test-suites import test-suites.xlsx",
"test:smoke": "igs-test-suites run smoke",
"test:suite": "igs-test-suites run"
```

`npm run test:suite -- smoke -- --spec apps/SampleApp/test/specs/signIn/signin.spec.ts` passes extra wdio
options; environment settings (`EXECUTION_ENV`, `PLATFORM`, …) work as for any run. Add the
`.xlsx` to `.gitignore`: it is a working copy, the JSON is what is committed.

## Run analyzer — `igs-analyze-run`

The deterministic half of the `igs-analyze-test-run` skill, the way `automation-review.sh` is the
deterministic half of a code review. It reads a WebdriverIO run's `allure-results/`
(`@wdio/allure-reporter`, mocha) and, for every test that failed or broke, says where it failed
and what the error was. It never names a cause or a fix: that is `igs-diagnose-failure`'s job. Same
tool as in the web framework, read for WebdriverIO's output.

```bash
npx igs-analyze-run --app <App>              # writes reports/<App>-run-analysis.md and .json
npx igs-analyze-run --app <App> --json       # the JSON digest on stdout, for skills
npx igs-analyze-run --results <dir> --out <dir>
npx igs-analyze-run --app <App> --history reports-history/run-history.json   # new vs recurring failures
```

`--history <file>` (0.19.0 and later; the same as in `igs-test-automation-web-common`): a
run-history file (JSON, the last 60 runs). The digest gets a **Since the last run** section:
**new failures**, failures **still failing N runs in a row**, failures of the last run that are
**fixed**, and how often each flaky test was flaky in the last 10 runs; each failure in the JSON
digest gets `runsFailing`. A test is matched across runs by its test case ID, else its title; a
failed mocha hook is not a test and is left out. This run is then appended to the file. A missing
file is a first run; a file that is not a run history is a usage error (exit 2), never a silent
reset. Keep the file between runs (e.g. a CI cache or the Device Farm artifacts) and give it only
to the runs you want to compare, such as the nightly.

- **Where (UI action):** the manual step (`step("Step n — …")` from `@wdio/allure-reporter`, or
  `"Steps 1–2 — …"` when one Business Function call covers several manual steps) → the failing
  UICommands step → the Page Object, Business Function and test lines → the locator. With
  `@igs/mobile-wdio` 0.8.0+, UICommands attach the selector ("Locator") before acting
  and a "Called from" list on failure; the error's own stack has lost those frames (thrown
  inside an Allure step). Older packages: the selector from the step name (`Click - … (~x)`) and
  WebdriverIO's message (`with selector "~x"`, `element ("~x")`).
- **Where (assertion):** the check's label (`Assert To Be | <label> | Expected: …`; an element
  check's `<label> (<selector>)` gives the selector too), the line that asserted it (the asserts
  attach "Called from"), and **the Business Function and field the value came from**: the
  analyzer reads the test source at that line, takes the asserted expression (`out.heading`)
  and finds `const out = await execute…(…)` above it, following a helper's parameter out to the
  line that called the helper, and a value returned from a step (`const result = await
step(…, async () => { …; return out; })`, or `return await execute…(…)`) into that step — also
  when Prettier breaks the call over lines. It never looks past the enclosing `it()` or function.
  The source must be at the same paths as in the run (run it from the repo root).
- **What:** the category (ASSERTION · TIMEOUT · SELECTOR · NETWORK · INFRA · OTHER, a regex over
  the message: `session not created` / `invalid session id` / Appium unreachable are INFRA, an
  element "wasn't found" is SELECTOR, "still not displayed after" is TIMEOUT), the test case ID
  (`[ST-1-TC01]:`, also after the Zephyr key `[T1234] [ST-1-TC01]:`; `[TC001]`, `T2113:`), the first message line, expected and received, the
  failure screenshot paths, and the last 8 lines of the test's "Console Log" attachment.
- **Priority:** P1 when a mocha hook failed (`"before all" hook …`: the tests it guards did not
  run) or when two or more failures share one signature (category + normalised message + Page
  Object line; for an assertion: label + Business Function field + expected value); P2
  otherwise. Flaky tests (failed, then passed on retry) and self-healed tests are listed apart
  and never counted as passed.
- **Known defects:** a failed test whose result carries a `known-defect` label (written at
  runtime with `addLabel("known-defect", "<text>")` from `@wdio/allure-reporter`, only when the
  defect's signature is present; a `known-defect` tag or a step named `known-defect: <text>` also
  counts) is listed apart under "Known defects", with priority `KD`. It is left out of the P1/P2
  ranking, the shared signatures and the category / spec / tag counts, and `digest.json` lists it
  under `knownDefects`. It still failed: it stays in `failures`, counts as failed and
  `RUN_RESULT` stays `FAIL`.
- **Logging gaps:** each failure lists the evidence the run did not record (`NO_MTC_ID`,
  `NO_MANUAL_STEP`, `NO_BF_CONTEXT`, `NO_LOCATOR`, `NO_SCREENSHOT`), and the digest totals them
  with what to add.
- `--app` keeps the results whose spec is under `apps/<App>/` (WebdriverIO's `fullName` is
  `<spec>#<describe>.<title>`; `parentSuite` is the `describe` title, reported as `suite`).
- Exit: 0 every test passed · 1 a test failed or broke · 2 no results or bad usage. The last line
  is `RUN_RESULT: PASS` or `RUN_RESULT: FAIL`.
- **Proof on real output:** `packages/wdio/test/run-analysis.test.mjs` runs a small fixture app
  under real WebdriverIO + mocha + `@wdio/allure-reporter` in headless Chrome (no device) and
  checks the digest — the reporter's output shape, the attachments, tracing and masking. It
  needs Chrome; WebdriverIO fetches the matching chromedriver.

## Impact map — `igs-impact-map`

Traces one chain from source, with no build and no test run: mobile-common function → app wiring
(`utilities/` shims) → locator (`Page.key`) → Page Object method → Business Function → spec
`it()` → manual test case → story → the story's `story-notes.md` / `clarifications.md` and
`app-knowledge.md`. The TypeScript compiler resolves every
use to the declaration it names, through imports, `export *` shims, `export { … } from` shims and
cross-package re-exports. Same tool and page as in the web framework, with the
mobile conventions (master prompt §6 and §7).

```bash
npx igs-impact-map --app . --out impact-map/impact-map.html   # the page (open it in a browser)
npx igs-impact-map --app . --affected LoginPage.email --json  # one item's answer, for skills
npx igs-impact-map --app . --changed origin/master            # what this branch affects
npx igs-impact-map --app . --overlap apps/<App>/test-artifacts/<STORY>/test-plan.md  # existing coverage
npx igs-impact-map --app . --check-conventions                # code the map can't place
```

| Option                | What                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--app <repo>`        | The app repo (repeatable). Reads its `framework.config.json` (`utilitiesDir`, `apps[].name`), `tsconfig.json` (`paths`, `baseUrl`) and `package.json`                                                                                                                                                                                                                                                                         |
| `--common <repo>`     | Read the shared packages from this checkout instead of the app's `node_modules` (`--web-common` is the same option under its old name)                                                                                                                                                                                                                                                                                        |
| `--packages <a,b>`    | The shared package names to read, instead of finding them                                                                                                                                                                                                                                                                                                                                                                     |
| `--out <file.html>`   | Write the page: Overview, Story map, Impact, Reusable code, Setup & knowledge                                                                                                                                                                                                                                                                                                                                                 |
| `--json`              | Print JSON: the `--affected` answer, or the whole graph (every item with `file` and `line`)                                                                                                                                                                                                                                                                                                                                   |
| `--affected <item>`   | A function or method (`genericClick`, `LoginPage.clickSubmit`), locator (`LoginPage.email` — declaring class, subclass or file name — an `EI#` tag or the bare key), BF, test case ID, story, `PRE-##` or `file:line`                                                                                                                                                                                                         |
| `--changed <ref>`     | What the branch affects: every item its diff touches since the merge base of `<ref>` and HEAD (working tree and untracked files included), each `added` or `modified`, and the tests they reach. JSON with `--json`                                                                                                                                                                                                           |
| `--overlap <file>`    | Existing coverage (kit existing-coverage check): for each scenario of a `test-plan.md` (or each case of a `<STORY>-TC##.md` file or folder), up to 5 existing manual cases of **other** stories that look most like it — score, `strong` (≥ 0.5) / `possible`, shared quoted text and terms, status, Zephyr key, the automated test `file:line` (or `null`), `changedBy`. Prints JSON with `--json`. Candidates, not verdicts |
| `--check-conventions` | Errors (exit 1): an `it()` title without a test case ID, a reused ID; with `--changed`, one ID on two items when the diff touches either. Warnings: see below (incl. story notes in §1, §3 facts beside `app-behaviour.md`, two Page Objects of one name)                                                                                                                                                                     |

- **Which packages.** By default, the app's dependencies whose `package.json` names the same
  repository as this tool, read from the app's `node_modules` — no package scope is assumed.
  The core and wdio packages ship their `src/` for this; an installed version without `src/`
  is a setup error (exit 2), never a silent gap. A bare import such as
  `utilities/web/uiCommands` that no `paths` entry matches resolves from `baseUrl`.
- **Locators** are the names in a Page Object's locator map, `const LOCATORS = { android: {…},
ios: {…} }` (master prompt §6.4), or a flat `{ name: "selector" }` object whose name ends in
  `LOCATORS` / `SELECTORS` or that carries `// EI#` comments. **One name is one locator**
  whatever the platform, and **its ID is `Page.key`** (decision 2026-10-16, the mobile twin of
  web's `Page.field`): `LoginPage.email`. It answers to every owner — the Page Object classes
  that **read** its map (a getter, field or method of theirs names it; so two maps in one file
  read by two classes keep two IDs), every class extending one, and those classes' file names
  (not a barrel `index.ts`); a map nothing reads falls back to the classes in its file. The
  first owner is its ID, shown as its label. A `// EI#` comment is an optional tag (it still
  works in `--affected`); the platforms should carry the same one or none (a mismatch, or a tag
  on one platform only, is a warning). A Page Object method is `Page.member` the same way: its
  class, the subclasses that inherit **this** method (an override anywhere between them — also
  under a string-literal name — ends it), and its class's file name. A `Page.name` query that
  still names two items — a locator and a method of one name, two locators with one `Page.key`,
  or two classes behind one file name — answers for all of them and says `ambiguous` (`--json`:
  an `ambiguous` field); `--check-conventions` names the clash to rename (`page-member-clash`,
  `locator-id`, `page-object-name`). A Page Object reaches a locator three ways — a getter
  (`get saveButton() { return $(this.L.saveButton); }`), a field assigned from the map
  (`this.pw = this.L.password`), or directly (`$(this.L.saveButton)`) — where `L` is
  `LOCATORS[getPlatform()]` held in a field or a local; a method reaches it through `this.x`,
  also from a subclass. `export default new Page()` singletons work: a BF's `Page.method()` is
  resolved through the type to the method. `private L = LOCATORS[getPlatform()]` is code
  outside any method, so a change to `getPlatform` reaches every method of that class.
- **Test titles** (the test case ID is the manual test case's file name and the JSON
  scenario's `id`): `[ST-1-TC01]: …` — also after the case's Zephyr key without its project
  prefix, `[T1234] [ST-1-TC01]: …` (kit 0.20.0; the ID is the MTC-ID) — `[TC001] …`, `[T2113]: …`
  and `T2113: … @App`. An
  `it()` / `test()` (also `.only`, `.skip`, `.fixme`, `.fail`) with none of them is an error.
  Manual test case files are the `.md` files in `apps/<App>/test-artifacts/<STORY>/` named by
  such an ID; `story.md`, `test-plan.md`, the story mirror and notes files are not.
- **Rules.** A use is credited to the innermost enclosing function. A closure declared inside a
  function affects it wherever the function uses it (calls it, passes it as a callback) but not
  where it only returns it, so each closure a resolver factory returns affects only the code
  that uses it. The checker's types find the closure under any name: `const { a } = f()`,
  `const { a: x } = f()` with `return { a: inner }`, a returned function (`const g = f(); g()`),
  and a member of the result (`f().a()`, `const api = f(); api.a()`). A `utilities/` file whose
  top level uses mobile-common code is a wiring module: everything importing from it depends on
  it. In a PO, BF or spec file, code outside an `it()`, PO method or `execute…` BF (a
  `beforeEach` hook, a local helper, a top-level constant, a field initializer) counts for
  every unit in that file and for everything importing from it — more tests, never fewer. A
  barrel (`export * from "./x"`) and a side-effect import (`import "./setup"`) pass x's
  top-level code on to the importing file; an imported name passes on the top-level code of
  the file that declares it, however many files re-export it. A dynamic `import("./x")` or
  `require("./x")` passes x's top-level code to the test, method or BF that calls it.
- **Knowledge.** A story's notes are read from `test-artifacts/<STORY>/story-notes.md`; an
  older `app-knowledge.md` §1 block is still read (a filled-in `story-notes.md` for the same
  story wins) and reported by `--check-conventions`. A setup recipe (`PRE-##`) reaches a test
  for readiness through its "Needed by" — exact story/TC IDs (`ST-1 TC02`, `ST-1-TC02`,
  `T2113`), or `all` for every test of the app — or through a citation: a `PRE-##` in a story's
  notes counts for that story's tests (a Zephyr-style case like `T2113` belongs to the story
  whose folder holds its case file), one in a manual case for that case's test. Free text in
  "Needed by" ("every test …") is shown, not counted. Behaviour facts are read from
  `apps/<App>/app-behaviour.md` (every `##`–`####` heading a screen or feature, every table
  row a fact) and from an older `app-knowledge.md` §3. A conflict is a quoted string in such a
  fact (or an `app-knowledge.md` §4 one) whose source names a TC — or in a `CL-##` entry of a story's
  `clarifications.md` that names one of that story's TCs in its Evidence or Effect on testing
  (its Agreed behaviour, or App does when that is "As in App does") — when **none** of that
  TC's `expect` values in `apps/<App>/data/**/*.json` is what the fact quotes. One conflict per
  fact and TC, naming the closest field; it compares strings, so open the fact and the data
  before relying on it.
- **Warnings** from `--check-conventions` (exit 0): a literal selector built inside a method or
  getter (`$("…")`: the map can't show it — a template with a `${…}` substitution is the master
  prompt's allowed dynamic locator and is not reported); a locator whose platforms carry
  different `EI#` tags (`locator-ei-mismatch`) or a tag on one platform only
  (`locator-ei-partial`); two Page Objects of one name (`page-object-name`); two locators with
  one `Page.key` (`locator-id`); a locator and a method one `Page.name` names
  (`page-member-clash`); one `// EI#` tag on two locators (`locator-ei-duplicate`: `EI7`,
  `EI#7` and `EI07` are one tag; a locator whose platforms carry two tags is checked under
  both); a recipe whose "Needed by" is free text; story notes still in
  `app-knowledge.md` §1 (`story-notes-location`, naming the story's `story-notes.md`);
  behaviour facts still in its §3 once the app has an `app-behaviour.md`
  (`behaviour-location`; never shown for an app without one, rule 5).
  **With `--changed <ref>`**, the four "one ID on two items" warnings (`locator-ei-duplicate`,
  `locator-id`, `page-member-clash`, `page-object-name`) are **errors** when the diff added or
  changed a line of either item (a locator's platform entries, a method's or class's first
  line) — so a branch can't add a duplicate, and one that touches the older item of an existing
  pair is blocked too; untouched duplicates stay warnings (rule 5).
- **Parallel work: names, not numbers.** An item's identity is its place in the code — a
  locator's `<file>:<map>.<key>`, a PO method's `<file>#Class.method`, the BF's name, the test's
  ID — so two branches can't give two things one ID without the compiler or
  `--check-conventions` saying so. `// EI#` is a label people number by hand; two branches that
  each take the next number merge cleanly in git, so a duplicate tag is reported. A renamed or
  moved item is a new ID: the diff shows the old one removed and the new one added.
- **`--changed <ref>`** reads `git diff <merge base>` in each `--app` repo (working tree
  included; files git doesn't track yet count as new; renames as a removed and an added file;
  the path prefixes are pinned, so `diff.noprefix` and similar settings don't matter) and names
  each changed line's innermost item, as `file:line` does. **A locator's lines are its platform
  entries**, so a changed `android:` entry names that key only, not the keys around it (before
  0.7.0, `file:line` inside a table named every key whose first-to-last entry range held it). A
  manual case or a story's Jira copy is one item for its whole file. Lines removed inside an
  item change it. A removal outside every item that took out one platform's entry of a locator
  changes that locator (its key is read from the removed lines, in the table the removal sits
  in); any other removal outside every
  item — or an entry whose key is now gone — changes the file's top-level code, or, when the map
  has none for that file, is listed. **Nothing is dropped:** the answer adds `changed` (each
  item `added` — every line new — or `modified`), `removedTests` (a test case ID on a removed
  spec line that no test has any more, in every title form — a lost automated case),
  `notTracked` (changed lines and removals in code the map does not track: check them and their
  callers by hand; in a **new** file, structure-only lines — imports, blank lines, comments, the
  class header, field declarations, the constructor header, `this.x = x;`, `super(…)`, closing
  brackets — are left out), `unread` (changed files the map does not read or that have no line
  diff — data, docs, config, binary, empty) and `deleted`. A CI clone needs the history for the
  merge base (CodeBuild: a full clone, or `git fetch --unshallow`). In CI, run it on the PR's
  merge commit against the target branch: the answer is then about the merged code. mobile-common
  changes arrive as a version bump, so they are not in the diff: use `--affected <function>`.
- **The page's search** matches an item's label (a locator's first-owner `Page.key`, e.g.
  `LoginPage.email`), not every owner form: `AdminPage.email` (a subclass) or a file-name form
  works with `--affected`, not in the page's search box.
- **Not proof.** `--affected` is a list to verify: every item carries `file:line` to open first.
  An unknown item exits 2, so a typo never reads as "nothing affected". `<file>:<line>` inside a
  body names the innermost item around it; a line outside every unit names the file's top-level
  code. A line in a file the map read, in code it does not track, also exits 2 and says so: find
  its callers by hand. The run command it prints is
  `npx wdio run ./config/wdio.conf.ts --spec <file> …`.
- **Not mapped** (so not in any answer): a flat locator object that is not named `…LOCATORS` /
  `…SELECTORS` and carries no `// EI#` comment; a locator built from a computed key; type-only declarations,
  enums and accessors in mobile-common; a member read off a factory result typed by a declared
  interface; a closure returned in an array; an app helper outside every unit that uses nothing
  shared or wired (e.g. `buildInput()` in an `executeHelpers.ts`); a dynamic import or `require`
  of a computed path; a title built from a template literal.
- **`--overlap <file>`** compares against every `<STORY>-TC##.md` under `apps/<App>/test-artifacts/` (with or without a `story.md`; the input's own story is left out). A case's title, Objective, step actions and expected results and acceptance criteria are compared — not setup notes, logs or traceability, which repeat across an app. Score: TF-IDF cosine plus 0.05 per shared quoted UI text (at most 0.15); candidates below 0.2 are dropped. It is a reading list: unrelated cases that share a verb ("collapse") can reach ~0.45, and no candidate never proves a scenario is new. A case's `**Changed by:** <STORY>` line (a later story edited it) also links the case to that story, so `--affected <STORY>` lists it and its test.
- Exit: 0 done · 1 convention errors · 2 bad usage, setup error, an unknown `--affected` item, a
  `--changed` ref with no merge base (not fetched?), or an `--overlap` input with no scenarios.
  Needs `typescript` 5.x or 6.x (an optional peer dependency — only this command uses it; without it
  the command exits 2 with how to install it).
- **Tests:** a small mobile app (one case per rule), and a generated 180-story app whose every
  locator, Page Object method, Business Function and shared function must reach exactly the
  tests it was wired to (built in about 4 s). The browser test of the page uses
  `@playwright/test` when it is installed and is skipped otherwise (the mobile repos do not
  depend on it).

## Prettier — `@igs/mobile-tooling/prettier`

One config for every repo (decision A2: double quotes): `printWidth` 100, `trailingComma` all,
`tabWidth` 2, `semi`, `endOfLine` auto. A repo's whole `.prettierrc` is:

```json
"@igs/mobile-tooling/prettier"
```

## lint-staged — `@igs/mobile-tooling/lint-staged`

The pre-commit step (`.husky/pre-commit` runs `npx lint-staged`). A repo's `.lintstagedrc.mjs`:

```js
import { buildLintStagedConfig } from "@igs/mobile-tooling/lint-staged";

export default buildLintStagedConfig({ preset: "webdriverio" });
```

On staged files: code → the repo's `npm run lint:pre-commit -- --fix` (the pre-commit ESLint
config, `--max-warnings 0`: any warning blocks the commit, decision A9b), then Prettier;
JSON/Markdown/YAML → Prettier. The audit review runs in `.husky/pre-commit` itself, after
lint-staged.

## Manifest contract — `@igs/mobile-tooling/schemas/bf-manifest.schema.json`

The Business Function manifest (`apps/<App>/manifest.yaml`, the reuse index) has one contract in
every repo (decision A10). Each entry needs `id`, `name`, `path`, `export`, `inputType`,
`outputType` and `dependsOn`; `tags` is optional. Repos keep their copy at
`.mcp-context/bf-manifest-schema.json` (the skills cite that path), identical to this one.

`npx igs-validate-manifest [App ...]` checks every (or the named) app's manifest: exit 0 all
valid, 1 one is invalid or not YAML, 2 nothing to check. It is not wired into any gate (A9).
`igs-sync-manifest` keeps what it writes valid when the first BF is added to an empty manifest
or the last one removed.

Since 0.15.0, `igs-sync-manifest` also parses the file as YAML. It reads the entries line by
line, so before 0.15.0 it reported `IN SYNC` on a manifest that was not valid YAML (an unquoted
value holding `: `, such as `name: Read x: y`). Now it prints
`⚠️ manifest.yaml is not valid YAML (line L:C): <reason> — run npx igs-validate-manifest <App>`;
the status line and exit 0 stay as they were. With `--strict`, the status is `❌ NOT VALID YAML`,
nothing is written (also with `--write` / `--add-only`) and the exit code is 1. Older versions
ignore `--strict` silently.

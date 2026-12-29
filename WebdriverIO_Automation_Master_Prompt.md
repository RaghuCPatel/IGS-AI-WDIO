# MASTER GUARDRAILS — WebdriverIO Automation Framework

## IGS — AI Code Generation & QA Workflow

> **This document is the product standard for AI-generated WebdriverIO automation code** — the
> non-negotiable rules and 4-layer architecture for WebdriverIO + Appium + Mocha + TypeScript
> test automation. The process (which skill runs when, roles, gates) lives in `AGENTS.md` and
> the skills; Section 1 maps it to the sections below.
> Every code output MUST pass the validation checklist (Section 14) before delivery.

> **Shared standard — do not edit in an app repo.** This file is rendered into every
> IGS mobile app repo by the process kit (`@igs/mobile-kit`,
> `npx sync-kit`); `npx sync-kit --check` fails on a local edit. Change it in the kit
> (igs-test-automation-mobile), then re-run `npx sync-kit` in each repo. `<App>` means one of
> this repo's apps (`framework.config.json` → `apps`; their tags: @SampleApp @smoke @P0 @P1 @P2).

> **What this file is not.** It holds the coding standard, which is the same for every mobile
> app. **What one app does** — app launch, login, PIN and reset; its message, toast and alert
> format; its native components and Android / iOS differences; claims still to confirm — is in
> that app's `apps/<App>/app-knowledge.md` **§5 Automation notes**, and each story's own facts
> in its `clarifications.md`. **This repo's commands and config values** (its `wdio.conf.ts`
> settings, timeouts, capability files, `package.json` scripts) are in `tech-stack.md`. Where
> this file says "see app-knowledge §5", read that section before writing code.

> **What every mobile repo has** (the code this standard relies on):
>
> - Runner: **Mocha** (`@wdio/mocha-framework`), TypeScript run by WebdriverIO itself; devices
>   through **Appium** (local, or BrowserStack in the cloud; another device farm through a repo
>   config, Section 13). Assertions: `expect-webdriverio` behind the `assertCommands` wrappers
>   (Section 9). Report: Allure (`@wdio/allure-reporter`). The runner configuration comes from
>   the shared factory `createWdioConfig` (Section 13).
> - **Imports are relative** (R5): a bare `"utilities/…"` or `"@<App>/…"` import does not
>   compile without `tsconfig.json` path aliases, which the mobile repos don't set.
> - Shared code arrives through re-export shims in `utilities/`: `web/uiCommands.ts`
>   (`UICommands`, `captureGenericScreenshot`; it also configures self-healing, Section 13),
>   `web/assertCommands.ts`, `utils/PlatformHelper.ts` (`getPlatform`) and
>   `utils/ScreenshotManager.ts`; `utils/log.ts` and `web/generateAndStore.ts` are added as shims
>   over `@igs/mobile-core` when first needed.
> - The data resolver `utilities/config/resolveTestData.ts` configures the core engine
>   over the repo's catalog `utilities/config/testEnvironment.ts` and re-exports its
>   functions, `getUserPin` and `getProfileUserKey` included (core ≥ 0.8.0, with the
>   resolver's `platform` set to `getPlatform`).
> - **`resetAppUnderTest()`** in `utilities/utils/AppHelper.ts` — the repo's own wrapper
>   over the shared `resetApp`, with its app's bundle / package IDs. Every mobile repo provides
>   it under this name.
> - The code examples use neutral names (`Example…`, story `PROJ-12`, contact lists and forms):
>   the shapes are the standard, the screens are no app's.

---

## SECTION 1: END-TO-END QA WORKFLOW

The process is run by skills, one fresh session per role (`AGENTS.md` → Roles). This section says
where each phase lives and which section of this document governs its output; the skills hold the
step-by-step instructions, and `AGENTS.md` and `TASK-FORMAT.md` the process rules.

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ PART 1 — MANUAL          PART 2 — AUTOMATION              PART 3 — RUN & MAINTAIN       │
│ Jira → story notes →     merged manual cases → story +    live run → run analysis →     │
│ test plan → manual       layer tasks → code per task →    RCA → heal / defect /         │
│ cases → review → Zephyr  review → live gate → close       environment                   │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

### PHASE 1: Story and story notes (Part 1)

**Skill:** `igs-plan-manual-tests`

- The Jira fetcher (`npx igs-fetch-jira-story <KEY> --app <App>`) writes the story's folder
  `apps/<App>/test-artifacts/<KEY>/`: the Jira copy `<KEY>.md` and `story-notes.md`.
- **`story-notes.md` is filled by people before planning**: AC changes agreed outside Jira, how the
  app really behaves, preconditions (citing `PRE-##` recipes), test data, open questions. Planning
  stops until its "Notes status" line is set.
- What is true across the whole app is in two files: `apps/<App>/app-behaviour.md` (how the app
  behaves, owned by the Product Owners) and `apps/<App>/app-knowledge.md` (setup recipes
  `PRE-##`, the test environment, §5 automation notes). A repo that has no `app-behaviour.md` yet
  keeps the behaviour in `app-knowledge.md` §3.
- **Source of truth:** a `confirmed` clarification (agreed by a named PO or SQA; the name is
  enough) overrides the AC; an `observed` one is a `CLARIFICATION` scenario, never a requirement.

**Output:** `clarifications.md` (numbered `CL-##`), `test-plan.md`, `issues.md` in the story folder.

### PHASE 2: Manual test cases (Part 1)

**Skills:** `igs-author-manual-tests` → `igs-review-manual-tests` (fresh session) → human approval → PR →
`igs-push-to-zephyr`

- One file per case in `test-artifacts/<KEY>/test-cases/<KEY>-TC##.md`. The **test case ID**
  (MTC-ID) is `<KEY>-TC##` (e.g. `PROJ-12-TC01`); the Zephyr key (`PROJ-T####`) is a separate
  ID, written back after `igs-push-to-zephyr`.
- Each case has numbered steps (`### Step n — <title>`) with one assertable expected result each.
  **These step titles become the `step()` names in the spec (Section 7.3).**
- Automation reads the approved case, never Zephyr.

### PHASE 3: Automation spec and tasks (Part 2)

**Skills:** `igs-plan-automation-tests` → `igs-detail-story` (same planner session)

- Reuse first: the manifest (Section 5) and the impact map (`npx igs-impact-map --app .
--affected <item>`) for existing Business Functions, Page Object methods and locators.
- Discovery (Section 6) for anything new: an Element Inventory per platform, keyed by `Page.key`
  (§6.2).
- Output: `story.md` (scope, reuse/gap table, § Gates with the exact live-run command) and layer
  tasks in `tasks/` — `TASK-PO`, `TASK-BF` (adds its manifest entry), `TASK-DATA`, `TASK-SPEC`.

### PHASE 4: Generate the code (Part 2)

**Skill:** `igs-author-test-scripts`, one fresh session per task, Tier 3 by default.

- Follow Section 7 exactly: Page Object (7.1) → Business Function (7.2) → JSON data (7.4) → test
  (7.3, **one `step()` per manual step**).
- Static acceptance only: `npx tsc --noEmit`, `npm run lint`, `bash audit/scripts/automation-review.sh
changed`, `npx igs-impact-map --app . --check-conventions --changed main`, and the
  Section 14 checklist. A green static check is not a passing test.
- Two failed attempts → hand back to the planner (two-strike, `TASK-FORMAT.md`).

### PHASE 5: Review, live gate and close (Part 2)

**Skills:** `igs-review-test-scripts` (fresh session) → operator/CI live run on a device →
`igs-close-story` (same branch) → human approval → PR 2 merge (the story's second and last
merge; AGENTS.md → Git)

- The live run uses the story's `story.md` § Gates command **verbatim**. Tests § Gates lists as
  **on request only** (they lock an account, send a real message, or have another side effect)
  run only when the operator says yes.
- `igs-close-story` links each spec to its Zephyr key and **suggests** app-wide facts for
  `app-behaviour.md`; a person adds them.

### PHASE 6: Run and maintain (Part 3)

**Skills:** `igs-analyze-test-run` → `igs-diagnose-failure` (fresh session) → `igs-heal-test-scripts` →
`igs-review-test-scripts` → human approval → PR

- `npm run report:analyze` reads `allure-results/` and names, per failed test, the **manual step**
  (from the `step()` name), the Business Function and field behind a failed check, the Page
  Object, the locator and the error category. It can only do this for code written the way
  Section 7.3 shows.
- Route by verified cause: test-side → `igs-heal-test-scripts` (layer-correct fix, never masks a
  failure) · product bug → raise a defect, never change the test to pass · environment (a device,
  Appium, the app build, an account) → human.

### WORKFLOW QUICK REFERENCE

| Phase | Skill                                                          | Output                                          | Governing sections                      |
| ----- | -------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------- |
| 1     | `igs-plan-manual-tests`                                            | story notes → clarifications, test plan, issues | —                                       |
| 2     | `igs-author-manual-tests`, `igs-review-manual-tests`, `igs-push-to-zephyr` | manual cases in `test-cases/`                   | —                                       |
| 3     | `igs-plan-automation-tests`, `igs-detail-story`                        | `story.md`, `tasks/TASK-*.md`                   | 5, 6                                    |
| 4     | `igs-author-test-scripts`                                          | PO, BF, data, spec                              | 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 14, 15 |
| 5     | `igs-review-test-scripts`, `igs-close-story`                           | approved PR, Zephyr link                        | 14                                      |
| 6     | `igs-analyze-test-run`, `igs-diagnose-failure`, `igs-heal-test-scripts`    | run digest, RCA, fix                            | 7.3, 14                                 |

---

## SECTION 2: NON-NEGOTIABLE RULES

| #   | Rule                              | What It Means                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Violation = Reject |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| R1  | **Layer Integrity**               | Tests → Business Functions → Page Objects → Utilities. Never skip a layer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | YES                |
| R2  | **Reuse First**                   | Read `apps/<App>/manifest.yaml` BEFORE creating any new BF. If a BF exists, use it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | YES                |
| R3  | **No Selectors in Tests**         | Tests MUST NOT contain `$()`, `$$()`, `.click()`, `.setValue()`, or any element interaction. (Audit C3.1 BLOCK)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | YES                |
| R4  | **No Hardcoding**                 | All test data in JSON. Selection via `getProfile()`. Random via `resolveRandomPlaceholders()`. Reference data via `@token`. See `audit/test-data-strategy.md`.                                                                                                                                                                                                                                                                                                                                                                                                                  | YES                |
| R5  | **Imports**                       | Relative imports (`../../../pageObjects/…`, `../../../../utilities/web/uiCommands`) — the mobile repos' `tsconfig.json` sets no `baseUrl` or `paths`, so a bare `"utilities/…"` or `"@<App>/…"` import does not compile. Packages by name (`@wdio/allure-reporter`). Path aliases are a shared decision (Section 13): if they are added, this rule changes here, in the kit.                                                                                                                                                                                         | YES                |
| R6  | **Typed I/O**                     | Every Business Function MUST define `Input` and `Output` types in the same file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | YES                |
| R7  | **UICommands Only**               | Page Objects use `UICommands.genericClick()`, `UICommands.genericSetValue()`, etc. — NOT raw `element.click()`/`element.setValue()`.                                                                                                                                                                                                                                                                                                                                                                                                                                            | YES                |
| R8  | **Tag Required**                  | Every `it()` title MUST end with the app's canonical tag, e.g. `'... @<App>'` (plus `@smoke` where it applies; this repo's canonical tags: @SampleApp @smoke @P0 @P1 @P2). Runs select by spec file (`TC_SPEC`) or title pattern (`TC_GREP`), Section 13. (Audit C9.2 / C9.4 WARN)                                                                                                                                                                                                                                                                                                                                                | YES                |
| R9  | **No Secrets**                    | Credentials via env vars or encrypted config. Never hardcode passwords/tokens/URLs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | YES                |
| R10 | **No logging in POs**             | Page Objects MUST NOT use `console.*` or `log.*`. `UICommands`'s `description` param IS the only logging mechanism. (Audit C7.1b BLOCK)                                                                                                                                                                                                                                                                                                                                                                                                                                         | YES                |
| R11 | **No Hard Sleeps**                | NEVER use `browser.pause()` / `driver.pause()` — no exception (Audit C4.1 BLOCK; `AGENTS.md` rule 5 keeps it banned). Wait on a condition: `genericWaitForDisplayed` (in POs), `genericWaitForLoaderGone`, or `browser.waitUntil()` on a specific state; `waitForClickable()` only in web views (§15.8). The rule-5 caveat ("a bounded hard wait is tolerated where a script provably fails without it") covers only such a **bounded condition wait** added beyond the usual gates — never a fixed sleep; this document asks for a comment saying why, so review can check it. | YES                |
| R12 | **No `.only`**                    | NEVER commit `it.only` / `describe.only`. Use `TC_GREP` / `TC_SPEC` for isolated runs. (Audit C12.1 BLOCK)                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | YES                |
| R13 | **No Tautological Asserts**       | Never assert a constant against itself. Assert actual BF output. (Audit C1.2 BLOCK)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | YES                |
| R14 | **No success-flag asserts**       | Never assert `String(result.success)`. BFs must return actual UI values (toast text, field text). (Audit C1.1 BLOCK)                                                                                                                                                                                                                                                                                                                                                                                                                                                            | YES                |
| R15 | **No `success: false` returns**   | BFs must NOT return `{ success: false }` in catch blocks, and no `catch { return false }` or `.catch(() => false)` anywhere. Let errors propagate with stack traces. (Audit C2.2 and C2.1 BLOCK)                                                                                                                                                                                                                                                                                                                                                                                                         | YES                |
| R16 | **No session/auth commits**       | Never commit a file that holds a logged-in session state (a saved session, a token store, an app-data snapshot). Whether the repo keeps sessions at all is its own decision (`audit/AuthHandling.md` where the repo has one); until it chooses one, every test signs in through the app.                                                                                                                                                                                                                                                                                                                                                         | YES                |
| R17 | **Function Documentation Header** | Every new Page Object or Business Function method/function MUST have a JSDoc block directly above it: a one-line description, `@author`, `@created` (`YYYY-MM-DD`), and one `@param` per parameter (WDIO Page Objects/Business Functions take no `page` param — WDIO's `browser`/`$`/`$$` are ambient globals, so skip that line). See the template below. `@author` is a person, never a model (where the name comes from: below the template). (Header shape enforced by review; a model name in `@author` is blocked by `automation-review.sh` C13.6.)                                                                                                                                      | YES                |
| R18 | **One step per manual step**      | Every action and check in an `it()` is inside `step("Step n — <manual step title>", …)` from `@wdio/allure-reporter`, or `step("Steps a–b — <titles>", …)` when one Business Function call covers several manual steps. Titles are copied from the manual case's `### Step n — …` headings. A `beforeEach` precondition is not a manual step. See §7.3.1. (Review C10.2; the run analyzer reports `NO_MANUAL_STEP`.)                                                                                                                                                            | YES                |
| R19 | **Traceable checks**              | Assign each Business Function result to a variable (`const out = await executeX(…)`) and assert its fields; a value a later step checks is `return`ed from the step that read it. Never inline a BF call inside an assertion. Assertion labels start with the step: `"Step 3: …"`. See §7.3.1. (The run analyzer reports `NO_BF_CONTEXT`.)                                                                                                                                                                                                                                      | YES                |
| R20 | **Title = Zephyr key + test case ID** | One `it()` per manual case, titled `[<MTC-ID>]: <title> @<App>`, or `[T####] [<MTC-ID>]: <title> @<App>` once the case has a Zephyr key: the key **without** its project prefix (`PROJ-T1234` → `[T1234]`), **first** — the Zephyr reporter reads the key only from the title's first brackets and adds `ZEPHYR_PROJECT_KEY` itself, so a title without the key sends no result to Zephyr. Its JSON scenario `id` is the MTC-ID, its `zephyrKey` the full key. (`--check-conventions` error; the run analyzer reports `NO_MTC_ID`.)                                                                                                                                                                                                                                                                                                                                                                                                    | YES                |
| R21 | **Named waits and budgets**      | A wait (an element, screen, dialog or sync) and a test budget are named, never a number of milliseconds. Waits: the shared tiers `waitTimeout("short" \| "standard" \| "extended" \| "slow" \| "long")` (5 / 10 / 15 / 20 / 30 s by default) from `@igs/mobile-core/timeouts`, or the repo's own named waits for longer ones; a test budget above the config default: the repo's named budgets. Never `waitForDisplayed({ timeout: 15000 })`, `timeoutMs = 30000` or `this.timeout(420000)`. The repo names its waits, budgets and checks in `apps/<App>/app-knowledge.md` §5. Applies to new and changed code (`AGENTS.md` rule 5). | YES                |
| R22 | **Two reporting channels**       | `step()` from `@wdio/allure-reporter` is the test's story: one per manual step (R18), named from the case, so a reader follows the report as the case. `log.*` (`@igs/mobile-core/log`, or the `utilities/utils/log` shim) is for diagnostics only: a generated value (an ID, an email), what a Business Function or utility decided, the context of an error in a `catch`. A Business Function logs its outcome once, before it returns: `` log.debug(`<function name>: ${message}`) `` (its `message`, never its input, which can hold a typed password); its actions are already logged by `UICommands` and its call by the step. Never in a Page Object (R10), never `console.*`, never a secret: the logger masks values under password / token / secret / key names, Bearer tokens and JWTs as a safety net, not a licence. Each log line carries the worker and the test's ID, so it can be traced. Applies to new and changed code (`AGENTS.md` rule 5). | YES                |

**R17 template — Business Function:**

```typescript
/**
 * Submits the contact form and returns the confirmation toast text.
 * @author Jane Doe
 * @created 2026-09-18
 * @param input - Contact fields to submit
 * @returns Output.successMessage — the actual toast body text (no "Success" prefix)
 */
export async function executeExampleContactFormCreate(
  input: CreateContactInput,
): Promise<CreateContactOutput> {
  // … the Page Object calls, and the actual values read back …
  const message = `Contact created: ${successMessage}`;
  log.debug(`executeExampleContactFormCreate: ${message}`); // R22: the outcome, never the input
  return { successMessage, message };
}
```

**R17 template — Page Object method:**

```typescript
/**
 * Fills the contact form's first/last name fields.
 * @author Jane Doe
 * @created 2026-09-18
 * @param firstName - Value for the First Name field
 * @param lastName - Value for the Last Name field
 */
async fillContactName(firstName: string, lastName: string): Promise<void> {
```

`@author` names the person (or operator) who directed the authoring session — not the model/tier that executed it (that's already captured in `metrics.jsonl`). An agent takes the name from `git config --get igs.author` (each person sets it once: `git config --global igs.author "Jane Doe"`), else from `git config --get user.name`; if neither is set it asks the operator. It never writes its own model or tool name (Claude, Haiku, Sonnet, Opus, Copilot, GPT and the like): `automation-review.sh` C13.6 blocks that. `@created` is the date the function was first added, not touched on every edit; editing someone else's function keeps their `@author`.

---

## SECTION 3: ARCHITECTURE

```
┌────────────────────────────────────────────────────────────────────────────┐
│  LAYER 1: TESTS          apps/<App>/test/specs/**/*.spec.ts                │
│  ────────────────────────────────────────────────────────────────────────  │
│  CAN import: BFs, JSON data, assertCommands, the data resolver, AppHelper, │
│              log, generateAndStore, step (@wdio/allure-reporter), Mocha    │
│              (the full list: Appendix C)                                   │
│  CANNOT import: Page Objects, WebdriverIO.Element, any $()/$$()             │
├────────────────────────────────────────────────────────────────────────────┤
│  LAYER 2: BUSINESS FNs   apps/<App>/businessFunction/<domain>/<n>.ts       │
│  ────────────────────────────────────────────────────────────────────────  │
│  CAN import: Page Objects (same app), global `browser` type, log (R22)     │
│  CANNOT use: $(), $$(), .click(), .setValue(), hardcoded data              │
│  MUST define: Input/Output types inline (no separate DTO files)            │
│  MUST return: Typed result object (never void for execute functions)       │
├────────────────────────────────────────────────────────────────────────────┤
│  LAYER 3: PAGE OBJECTS    apps/<App>/pageObjects/<feature>/<n>.ts          │
│  ────────────────────────────────────────────────────────────────────────  │
│  CAN import: UICommands from utilities/web/uiCommands                      │
│  CAN use: $(), $$(), browser.$, XPath, accessibility id (~), UiSelector    │
│  Actions via: UICommands.genericClick(), UICommands.genericSetValue(), etc.│
│  CANNOT: Hardcode test data, make test flow decisions, use `expect()`      │
├────────────────────────────────────────────────────────────────────────────┤
│  LAYER 4: UTILITIES       utilities/**/*.ts                                │
│  ────────────────────────────────────────────────────────────────────────  │
│  Shared helpers: UICommands, assertCommands, generateAndStore, log         │
│  Available to: All layers above as needed                                  │
└────────────────────────────────────────────────────────────────────────────┘
```

**Key WDIO Page Object rule:** `$()`/`$$()` return a `ChainablePromiseElement` that re-queries the
DOM lazily on every `await` — WebdriverIO's idiomatic Page Object pattern does **not** cache
elements in the constructor. Layer 3 therefore uses **`get` accessor methods** that return a fresh
selector each call, not constructor-assigned fields. This keeps Page Objects resilient to SPA
re-renders. (Full pattern in Section 7.1.)

---

## SECTION 4: FILE STRUCTURE & NAMING

Each app (`framework.config.json` → `apps`) uses the flat layout below by default. An app that needs a deeper layout (e.g. an `E2E/` subfolder) declares it in
`framework.config.json` → `appPathOverrides`, and the kit's skills pick it up from there.

### App Structure

```
apps/<App>/
├── businessFunction/<domain>BusinessFunction/<featureName>.ts   # execute<App><Feature> function
├── pageObjects/<feature>/<App><Feature>Page.ts                  # LOCATORS map + class (getters, methods)
├── data/<feature>/<topic>-scenarios.json                        # test data, same name as the spec
├── test/specs/<feature>/
│   ├── <topic>-scenarios.spec.ts
│   └── <feature>Prelude.ts                                      # optional: shared opening steps (§12.2)
├── test-artifacts/<STORY-ID>/                                   # one folder per story (AGENTS.md repo map)
│   ├── <STORY-ID>.md                                            # Jira copy (fetcher)
│   ├── story-notes.md                                           # what people know that Jira doesn't say
│   ├── clarifications.md · test-plan.md · issues.md · story.md · automation-plan.md
│   ├── test-cases/<STORY-ID>-TC##.md                            # approved manual cases — automation reads these
│   └── tasks/TASK-*.md                                          # layer tasks and handoffs
├── app-behaviour.md                                             # how the app behaves, by screen or feature (Product Owners)
├── app-knowledge.md                                             # setup recipes (PRE-##), environment, §5 automation notes
└── manifest.yaml                                                # BF registry (READ FIRST)
```

### Naming Conventions

| Artifact          | Convention                                  | Example                                                 |
| ----------------- | ------------------------------------------- | ------------------------------------------------------- |
| Page Object class | `<App><Feature>Page`, unique in the app     | `ExampleContactListFormPage`                     |
| Page Object file  | Matches class name                          | `ExampleContactListFormPage.ts`                  |
| Locator key       | The element, camelCase (ID `Page.key`)      | `saveButton`                                            |
| BF function       | `execute<App><Feature>`                     | `executeExampleContactListManagement`            |
| BF file           | camelCase, matches function domain          | `exampleContactListManagement.ts`                |
| Test spec file    | `<topic>-scenarios.spec.ts` (kebab-case)    | `contact-list-scenarios.spec.ts`                        |
| Test data file    | `<topic>-scenarios.json` (same as the spec) | `contact-list-scenarios.json`                           |
| Test title        | `[T####] [<MTC-ID>]: <title> @<App>` (`[T####] ` once the case has a Zephyr key, R20) | `'[T1234] [PROJ-12-TC01]: Create contact list @<App>'` |

---

## SECTION 5: MANIFEST & REUSE/GAP WORKFLOW

`apps/<App>/manifest.yaml` is the single registry of existing Business Functions; each `TASK-BF`
adds its own entry. The manifest covers BFs only — find existing Page Object methods and locators
with the impact map (`npx igs-impact-map --app . --affected <item>`, or `--json` for the lists).

### 5.0 Manifest check

Before relying on the manifest, compare it with the BF files: `npx igs-sync-manifest <App>`
(no flag: a report only; `--add-only` adds missing entries, `--write` does a full sync). If it
reports BFs missing from the manifest, also scan the files directly —
`grep -r "export async function execute" apps/<App>/businessFunction/ --include="*.ts" -l` — and
match steps against both.

### 5.1 REUSE path

1. **Read the manifest** for the target app (and run 5.0).
2. For each manual step, check whether an existing BF already covers it — search by **behaviour**,
   not only by name. Produce a **mapping table**:

```markdown
| Manual step                | Covered by                  | BF id               | Source    |
| -------------------------- | --------------------------- | ------------------- | --------- |
| Step 1 — Sign in           | executeExampleLogin  | exampleLogin | manifest  |
| Step 2 — Open Contact List | executeExampleOpenX  | exampleOpenX | file-scan |
| Step 3 — Check the toast   | (asserted on the BF output) | —                   | —         |
```

3. All steps covered → generate the test and its JSON data. Any step not covered → the GAP path.

### 5.2 GAP path

For each unmet step: **stop** (no test code yet) → run Discovery (Section 6) and produce the
Element Inventory → create bottom-up: Page Object (locator keys named as in the inventory,
`Page.key`), Business Function (Section 7.2), manifest entry, JSON data keys → re-run REUSE.
Write it down as:

```markdown
## GAP REPORT

### Unmet steps

1. "Step 4 — Enable reminders" — no BF covers this

### Discovery

(Element Inventory — §6.1)

### New artifacts

- PO: `apps/<App>/pageObjects/reminders/ExampleRemindersPage.ts`
- BF: `apps/<App>/businessFunction/remindersBusinessFunction/exampleReminders.ts`
- Manifest entry, data keys
```

### 5.3 Manifest entry

The contract is `.mcp-context/bf-manifest-schema.json` (the shared contract, decision A10): `id`,
`name`, `path` (relative to `apps/<App>/`), `export`, `inputType`, `outputType` and `dependsOn`
are required; `tags` is optional.

```yaml
# apps/<App>/manifest.yaml — patch example
businessFunctions:
  - id: exampleLogin
    name: Example Login
    path: businessFunction/loginBusinessFunction/exampleLogin.ts
    export: executeExampleLogin
    inputType: ExampleLoginInput
    outputType: ExampleLoginOutput
    tags: [login, "@<App>"]
    dependsOn: []
```

Never duplicate a BF that already exists under a slightly different name — search the manifest by
**behavior**, not just by literal name match.

---

## SECTION 6: LOCATOR STRATEGY — DISCOVERY FIRST

Native mobile has no web-style `data-testid` / `aria` / CSS strategy. This section was written
from a real native Android / iOS Page Object of an earlier pilot app: its locator map used
**XPath against `android.widget.*` `@text` / `@content-desc`** almost exclusively on Android, and
**`~accessibility-id`** almost exclusively on iOS. The example selectors in §6.1–§6.4
(`~authentication_options_btn_sign_in` and the others) are that pilot's. **Which strategy works
on which platform for a given app** is an app fact: verify it on the app's first screens and
record it in `apps/<App>/app-knowledge.md` **§5.3**.

### 6.1 Page Discovery → Element Inventory Table

Before writing any Page Object, explore the live app (the WebdriverIO MCP server `wdio-mcp` where
`tech-stack.md` §7 configures it, otherwise a throwaway WDIO session, `wdio repl`, or Appium
Inspector — `igs-detail-story`'s selector-grounding procedure) and produce an inventory **per
platform** — Android and iOS locators are rarely the same string:

```markdown
## Element Inventory — Login Screen

| ID (`Page.key`)           | Element Description | Android Strategy      | Android Selector                                | iOS Strategy     | iOS Selector                                          |
| ------------------------- | ------------------- | --------------------- | ----------------------------------------------- | ---------------- | ----------------------------------------------------- |
| `LoginPage.signInButton`  | Sign-in button      | XPath on `@text`      | `//android.widget.TextView[@text="SIGN IN"]/..` | accessibility id | `~authentication_options_btn_sign_in`                 |
| `LoginPage.passwordField` | Password field      | class-based XPath     | `//android.widget.EditText`                     | accessibility id | `~authentication_options_secure_input_password_label` |
| `LoginPage.dashboardTab`  | Dashboard tab       | `@content-desc` XPath | `//*[@content-desc="Dashboard"]/..`             | accessibility id | `~dashboard_tab_button`                               |
```

The ID is the Page Object and the key the element gets in its `LOCATORS` map (§6.2).

**If no stable locator exists** for an element on either platform → output **REQUEST-FOR-TESTIDS**
and **STOP**. Do not generate PO code against unstable locators (a bare index with no other
distinguishing attribute, e.g. `(//android.widget.EditText)[2]` with no `@text`/`@content-desc`
fallback available, counts as unstable — flag it, don't silently ship it).

```markdown
## REQUEST-FOR-TESTIDS

| Element Description   | Platform | Suggested testid                | Current markup                                 |
| --------------------- | -------- | ------------------------------- | ---------------------------------------------- |
| Study grid first row  | Android  | content-desc="study-row-0"      | TextView with no content-desc, text varies     |
| Delete confirm button | iOS      | accessibility id confirm_delete | XCUIElementTypeButton with no accessibility id |
```

### 6.2 Locator Traceability

A locator's ID is **`Page.key`**: the Page Object and the element's key in its `LOCATORS` map —
one ID for both platforms (decision 2026-10-16). The Element Inventory (§6.1), `story.md`'s
Selector inventory and the impact map (`npx igs-impact-map --affected LoginPage.signInButton`)
name it that way. The run report (`npm run report:analyze`) shows the failing action's selector
string; find its `Page.key` with `npx igs-impact-map --affected <file>:<line>` on the Page
Object line the report names.

```typescript
// apps/<App>/pageObjects/login/LoginPage.ts — IDs LoginPage.signInButton, …
const LOCATORS = {
  android: {
    signInButton: '//android.widget.TextView[@text="SIGN IN"]/..',
    passwordField: "//android.widget.EditText",
    dashboardTab: '//*[@content-desc="Dashboard"]/..',
  },
  ios: {
    signInButton: "~authentication_options_btn_sign_in",
    passwordField: "~authentication_options_secure_input_password_label",
    dashboardTab: "~dashboard_tab_button",
  },
};
```

- **Name the key for the element** (`signInButton`, not `button1`).
- **Rename = new ID.** Renaming a key, or moving it to another Page Object, changes its ID; the
  callers of the old one stop compiling. Record it in the inventory of the story that renames it —
  the new `Page.key` with "was `Old.key`" (and its old `EI#` tag, if it had one) — so an older
  story's inventory still leads to it. Never edit a closed story's inventory.
- **`// EI#` is optional.** A team may still number elements with a trailing `// EI#1`; then use
  the same tag on both platforms' entries (`--check-conventions` warns when they differ, or when
  only one platform is tagged) and keep it unique in the app (`locator-ei-duplicate`: two
  branches that each take the next number merge cleanly in git).
- A locator answers to the Page Object classes that read its map, their subclasses and their
  file names (`LoginPage.ts`); a method to its class, the subclasses that inherit it and its
  file name. So keep Page Object names unique in the app (`page-object-name` warning), don't
  give a locator key the name of a method of the same Page Object (`page-member-clash`: name it
  `loginButton`, the method `login`), and don't read two maps' same-named keys from one class
  (`locator-id`). These four (one ID on two items) are warnings, and **errors with
  `--check-conventions --changed <ref>`** when the branch added or changed a line of either item
  — the author gate and `igs-close-story` run it that way.
- A flat map (not keyed by platform) is read as locators when its name ends in `LOCATORS` /
  `SELECTORS` (e.g. `ADMIN_LOCATORS`).

### 6.3 Locator Priority

Native mobile has no CSS/`data-testid`/`aria` concept — Android and iOS use different selector
engines, and an app's builds can expose them asymmetrically (the pilot app's did; what holds for
this app is in `app-knowledge.md` §5.3). Apply each platform's list in order; stop at first
match:

**iOS — accessibility id is almost always available:**

| Priority | Strategy                                                                | Example                                     |
| -------- | ----------------------------------------------------------------------- | ------------------------------------------- |
| 1        | `~<accessibility-id>` (WDIO shorthand)                                  | `$('~dashboard_btn_profile')`               |
| 2        | `-ios predicate string:` (attribute not exposed as an accessibility id) | `$('-ios predicate string:label == "..."')` |
| 3        | XPath on `XCUIElementType*` — last resort                               | `$('//XCUIElementTypeButton[@name="..."]')` |

**Android — in the pilot app, accessibility id/`resource-id` were frequently NOT set, which made
XPath-on-text/content-desc the practical default, not a last resort (whether an app's builds set
them is in its `app-knowledge.md` §5.3 — use priority 1 wherever it exists):**

| Priority | Strategy                                              | Example                                                                                                         |
| -------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1        | `~<accessibility-id>` / `resource-id` where present   | `$('~save_btn')` / `$('android=new UiSelector().resourceId("...")')`                                            |
| 2        | `@content-desc` XPath                                 | `$('//*[@content-desc="Dashboard"]/..')`                                                                        |
| 3        | `@text` XPath (exact or `contains`)                   | `$('//android.widget.TextView[@text="SIGN IN"]/..')`                                                            |
| 4        | Class-based XPath, optionally with a positional index | `$('(//android.widget.EditText)[1]')` — flag as brittle where a `@text`/`@content-desc` alternative might exist |

**Real, working, but explicitly fragile — flag, don't silently accept as ideal:** a bare
class+index selector with no other distinguishing attribute. Prefer requesting a `content-desc` be
added to the app over shipping a new one of these where avoidable.

### 6.4 Platform-Keyed Locator Maps (the pattern every Page Object uses)

Android and iOS locators for the same element are rarely the same string. Page Objects define one
`LOCATORS` constant with `android`/`ios` blocks, then resolve the active platform **once**, in the
constructor (or a field initializer, as in Section 7.1), via the shared `getPlatform()` helper
(`utilities/utils/PlatformHelper.ts`):

```typescript
// apps/<App>/pageObjects/login/LoginPage.ts
import { getPlatform } from "../../../../utilities/utils/PlatformHelper";
import { UICommands } from "../../../../utilities/web/uiCommands";

const LOCATORS = {
  android: {
    signInButton: '//android.widget.TextView[@text="SIGN IN"]/..', // EI#1
  },
  ios: {
    signInButton: "~authentication_options_btn_sign_in", // EI#1
  },
};

class LoginPage {
  private signInButton: string;

  constructor() {
    const L = LOCATORS[getPlatform()];
    this.signInButton = L.signInButton;
  }

  /**
   * Taps Sign in.
   * @author Jane Doe
   * @created 2026-09-18
   */
  async clickSignIn(): Promise<void> {
    await UICommands.genericClick($(this.signInButton), "Click sign in");
  }
}
```

Caching the locator **string** per platform in the constructor is not the "don't cache elements"
anti-pattern (Section 3) — that rule is about not caching a resolved `ChainablePromiseElement`;
the platform is fixed for the session, so resolving which string to use once is correct. The
`$()`/`$$()` call itself still happens lazily, per action.

---

## SECTION 7: CODE PATTERNS

**The screens below are illustrative** (contact lists, contact forms — no app's real flows);
the patterns are the standard. Imports are **relative** (R5), written from the file each
example names (`apps/<App>/<layer>/<folder>/<File>.ts`, four levels below the repo root);
adjust the `../` count to the real folder depth.

### 7.1 Page Object — CORRECT Pattern

```typescript
// apps/<App>/pageObjects/contactForm/ExampleDatabaseContactFormPage.ts
import { waitTimeout } from "@igs/mobile-core/timeouts";

import { getPlatform } from "../../../../utilities/utils/PlatformHelper";
import { UICommands } from "../../../../utilities/web/uiCommands";

const LOCATORS = {
  android: {
    prefixDropdown: '//*[@content-desc="Prefix"]/..', // EI#1
    firstNameInput: "(//android.widget.EditText)[1]", // EI#2
    lastNameInput: "(//android.widget.EditText)[2]", // EI#3
    emailInput: "(//android.widget.EditText)[3]", // EI#4
    saveButton: '//android.widget.TextView[@text="SAVE"]/..', // EI#5
    alertLocator: '//*[@content-desc="alert"]', // EI#6
  },
  ios: {
    prefixDropdown: "~contact_form_prefix_dropdown", // EI#1
    firstNameInput: "~contact_form_input_first_name", // EI#2
    lastNameInput: "~contact_form_input_last_name", // EI#3
    emailInput: "~contact_form_input_email", // EI#4
    saveButton: "~contact_form_btn_save", // EI#5
    alertLocator: "~contact_form_alert", // EI#6
  },
};

export class ExampleDatabaseContactFormPage {
  private L = LOCATORS[getPlatform()];

  // Getters over the resolved-per-platform locator strings, NOT cached elements —
  // WDIO elements re-query the DOM lazily on every `await`.
  get prefixDropdown() {
    return $(this.L.prefixDropdown);
  }
  get firstNameInput() {
    return $(this.L.firstNameInput);
  }
  get lastNameInput() {
    return $(this.L.lastNameInput);
  }
  get emailInput() {
    return $(this.L.emailInput);
  }
  get saveButton() {
    return $(this.L.saveButton);
  }
  get alertLocator() {
    return $(this.L.alertLocator);
  }

  /**
   * Fills the First Name field.
   * @author Jane Doe
   * @created 2026-09-18
   * @param name - Value for First Name
   */
  async fillFirstName(name: string): Promise<void> {
    await UICommands.genericSetValue(this.firstNameInput, name, "Fill first name");
  }

  /**
   * Fills the Last Name field.
   * @author Jane Doe
   * @created 2026-09-18
   * @param name - Value for Last Name
   */
  async fillLastName(name: string): Promise<void> {
    await UICommands.genericSetValue(this.lastNameInput, name, "Fill last name");
  }

  /**
   * Fills the Email field.
   * @author Jane Doe
   * @created 2026-09-18
   * @param email - Value for Email
   */
  async fillEmail(email: string): Promise<void> {
    await UICommands.genericSetValue(this.emailInput, email, "Fill email");
  }

  /**
   * Taps Save on the contact form.
   * @author Jane Doe
   * @created 2026-09-18
   */
  async clickSave(): Promise<void> {
    await UICommands.genericClick(this.saveButton, "Click save");
  }

  /**
   * Waits for the alert and returns its text.
   * @author Jane Doe
   * @created 2026-09-18
   * @param timeout - Longest wait for the alert, in ms
   * @returns the alert's text, trimmed
   */
  async getAlertMessage(timeout = waitTimeout("extended")): Promise<string> {
    await UICommands.genericWaitForDisplayed(this.alertLocator, timeout, "Wait for alert");
    return (await this.alertLocator.getText()).trim();
  }
}

export default new ExampleDatabaseContactFormPage();
```

**Key points:**

- **Message and toast text is the app's exact text, captured live** — never assumed. Some UIs
  prepend a status word with no separator (`"SuccessContact created."`); whether this app does,
  and how it shows a result at all, is an app fact (`app-knowledge.md` §5.2, Section 10). Record
  what you capture there.
- The platform is resolved **once**, in a `private L = LOCATORS[getPlatform()]` field — that's
  caching the locator **strings** per platform, not resolved elements. Selectors themselves are
  still exposed as `get` **accessors** that call `$()` fresh each time, never a cached
  `ChainablePromiseElement` — the idiomatic WDIO pattern, avoiding stale-element errors after a
  screen re-renders.
- The only exception to "no inline selectors" is a **dynamic locator** that depends on a method
  parameter (e.g., `get optionByName() { return (name: string) => $(\`android=new UiSelector().text("${name}")\`); }`).
- **NEVER use `console.*` or `log.*` in Page Objects** — `UICommands`'s `customDescription`
  parameter is the sole logging path, and it's what feeds the Allure report as structured step
  metadata.
- Most WDIO Page Object examples export a **singleton instance** (`export default new
ClassName()`) rather than requiring the caller to `new` it up with a `page` argument, since
  WDIO's `browser`/`$`/`$$` are ambient globals — there's no `page` object to pass around.
  Business Functions call these singletons directly.

### 7.2 Business Function — CORRECT Pattern

```typescript
// apps/<App>/businessFunction/contactListBusinessFunction/exampleContactListManagement.ts
// The Page Objects' default exports are their singletons (Section 7.1); name the instance in
// camelCase — the class's own name is its named export (lint: import-x/no-named-as-default).
import contactListFormPage from "../../pageObjects/contactList/ExampleContactListFormPage";
import contactListsPage from "../../pageObjects/contactList/ExampleContactListsPage";

// Input — all data the BF needs
export type ExampleContactListManagementInput = {
  contactList: {
    listName: string;
    contacts: string[];
  };
  expect?: {
    successMessage?: string;
  };
};

// Output — returns ACTUAL UI values, never a self-reported boolean
export type ExampleContactListManagementOutput = {
  successMessage: string; // Actual toast text from UI (empty string if no toast)
  errorMessage: string; // Actual error text from UI (empty string if none)
  timestamp: string;
};

/**
 * Creates a contact list with the given contacts and returns the messages the app shows.
 * @author Jane Doe
 * @created 2026-09-18
 * @param input - The list to create and the contacts to add
 * @returns Output.successMessage / errorMessage — the actual text from the UI
 */
export async function executeExampleContactListManagement(
  input: ExampleContactListManagementInput,
): Promise<ExampleContactListManagementOutput> {
  await contactListsPage.clickAddButton();
  await contactListFormPage.fillListName(input.contactList.listName);

  for (const contact of input.contactList.contacts) {
    await contactListFormPage.addContact(contact);
  }

  await contactListFormPage.clickSave();

  // Read the ACTUAL UI feedback — the test decides if it matches expectations
  const successMessage = await contactListFormPage.getSuccessMessage();
  const errorMessage = await contactListFormPage.getErrorMessage();

  return {
    successMessage,
    errorMessage,
    timestamp: new Date().toISOString(),
  };
}
```

**Key points:**

- BFs call Page Object singletons directly (no `page` param to thread through — WDIO's `browser`
  is ambient) and return typed results.
- **No try/catch that returns `success: false`** — let errors propagate; a failed PO action throws
  a real WebdriverIO error with a useful message and stack trace.
- **No `success: boolean` field in output** — return actual UI values (toast text, counts, field
  values). The test layer decides whether those values match expectations.
- BFs can compose multiple Page Objects and other BFs for multi-step workflows.
- Use `log` from `@igs/mobile-core/log` (or the `utilities/utils/log` shim, added
  when first needed) instead of `console.log` — sparingly, only for
  generated-data confirmations and error context, not per-step narration (`UICommands`
  descriptions already cover that via Allure). One line per Business Function: its outcome at
  debug level before it returns, `` log.debug(`<function name>: ${message}`) ``, never its input
  (R22).

### 7.2.1 No False Pass Rule — Return Types by Layer

Every layer returns **actual values read from the UI**, never manufactured booleans/messages.

#### Page Object Return Type Rules

| PO Method Type                    | Return Type        | What to Return                      | Example                                 |
| --------------------------------- | ------------------ | ----------------------------------- | --------------------------------------- |
| Click Save/Submit → toast         | `string`           | Actual alert/toast text             | `"Contact created."` (as captured)      |
| Fill form fields                  | `void`             | Nothing — WDIO throws on failure    | —                                       |
| Read text from UI                 | `string`           | Actual `.getText()` result          | `"en-US"`                               |
| Read count from UI                | `number`           | Actual count                        | `5`                                     |
| Read multiple values              | Typed object       | Actual extracted fields             | `{ locale: "en-US", status: "Active" }` |
| Navigate (click module/tab)       | `string`           | Heading text after navigation       | `"Database Languages"`                  |
| Toggle/expand → state change      | `string`/`boolean` | Actual state from DOM               | `selectedValue`, `isExpanded`           |
| Visibility gate (BF precondition) | `boolean`          | `.isDisplayed()` result             | `true` / `false`                        |
| Action (click/fill/select)        | `void`             | Nothing — let WDIO throw on failure | —                                       |

**PO Rules:**

1. **Fills return `void`** — WDIO's native error on failure (`"element not interactable"`,
   `"Timeout"`) is more informative than any wrapper message.
2. **Actions with UI feedback return the feedback** — toast text, alert text, heading text.
3. **Data extraction returns actual data** — never wrap extracted data in a boolean.
4. **No try/catch that swallows errors** — let WDIO errors propagate with full context.
5. **Never manufacture messages** — don't return `"Name field filled successfully"`; that's
   echoing input, not reading UI.
6. **Actions return `void`** — do NOT wrap in try/catch and return `true`/`false`. The only
   exception is a **visibility gate** reading actual DOM state via `.isDisplayed()`.
7. **No `expect()` in Page Objects** — read and return actual values with `.isDisplayed()`,
   `.isSelected()`, `.isEnabled()`, `.getText()`, `.getValue()`. Assertions belong in the test layer.

```typescript
// `this.moduleTab(name)` is the parameter-driven locator (§7.1) and `this.screenTitle` a getter
// over the platform-resolved LOCATORS map.

// ❌ BAD — wraps action in try/catch, manufactures success boolean (C2.1 BLOCK)
async selectModule(moduleName: string): Promise<boolean> {
  try {
    await UICommands.genericClick(this.moduleTab(moduleName), `Select ${moduleName}`);
    return true;   // ❌ Manufactured — what if the wrong module opened?
  } catch {
    return false;  // ❌ Swallows the actual error message
  }
}

// ✅ GOOD — action returns void, failure = WDIO exception with real context
/**
 * Opens a module by its tab.
 * @author Jane Doe
 * @created 2026-09-18
 * @param moduleName - The tab's visible name
 */
async selectModule(moduleName: string): Promise<void> {
  await UICommands.genericClick(this.moduleTab(moduleName), `Select module: ${moduleName}`);
}

// ✅ GOOD — returns the actual screen title after navigation for the BF to return
/**
 * Opens a module and returns the title of the screen it shows.
 * @author Jane Doe
 * @created 2026-09-18
 * @param moduleName - The tab's visible name
 * @returns the screen title, trimmed
 */
async selectModuleAndGetTitle(moduleName: string): Promise<string> {
  await UICommands.genericClick(this.moduleTab(moduleName), `Select module: ${moduleName}`);
  await UICommands.genericWaitForDisplayed(this.screenTitle, waitTimeout("standard"), `Wait for ${moduleName} screen`);
  return (await UICommands.genericGetText(this.screenTitle, "Read the screen title")).trim();
}

// ✅ ACCEPTABLE — visibility gate reads actual UI state (not an action result)
/**
 * Whether a module's tab is shown (a visibility gate).
 * @author Jane Doe
 * @created 2026-09-18
 * @param moduleName - The tab's visible name
 */
async isModuleVisible(moduleName: string): Promise<boolean> {
  return await this.moduleTab(moduleName).isDisplayed();
}
```

#### Business Function Return Type Rules

Return actual text/counts/state; never a hardcoded `success: boolean`; include an optional
`message: string` for human-readable context; let the **test** assert.

A field of a BF output that a spec asserts is read from the screen after the action — never a
literal `true`/`false` set because the code got that far. Example: `dialogClosed: true` after a
wait for the dialog to close always reads true when reached, so the check is a tautology. Read it
instead: `dialogClosed: !(await ExamplePage.isDialogDisplayed())` (a Page Object visibility gate).
A literal is fine on a branch decided by a real read
(`if (!(await ExamplePage.isBannerDisplayed())) return { shown: false, … }`) or in a request
payload (C1.10, manual review).

```typescript
// ❌ WRONG — static boolean, false pass on silent failure
export type ContactCreationOutput = { created: boolean };
export async function executeContactCreation(
  input: ContactCreationInput,
): Promise<ContactCreationOutput> {
  await ExampleDatabaseContactFormPage.fillFirstName(input.contact.firstName);
  await ExampleDatabaseContactFormPage.clickSave();
  return { created: true }; // ❌ always true
}

// ✅ CORRECT — returns actual UI values for test-level assertion
export type ContactCreationOutput = {
  successMessage: string;
  errorMessage: string;
  contactName: string;
  timestamp: string;
};
/**
 * Creates a contact and returns the messages the app shows.
 * @author Jane Doe
 * @created 2026-09-18
 * @param input - The contact to create
 * @returns the actual success / error text from the UI
 */
export async function executeContactCreation(
  input: ContactCreationInput,
): Promise<ContactCreationOutput> {
  await ExampleDatabaseContactFormPage.fillFirstName(input.contact.firstName);
  await ExampleDatabaseContactFormPage.fillLastName(input.contact.lastName);
  await ExampleDatabaseContactFormPage.clickSave();

  const successMessage = await ExampleDatabaseContactFormPage.getSuccessMessage();
  const errorMessage = await ExampleDatabaseContactFormPage.getErrorMessage();

  return {
    successMessage,
    errorMessage,
    contactName: `${input.contact.firstName} ${input.contact.lastName}`,
    timestamp: new Date().toISOString(),
  };
}
```

**Acceptable vs prohibited booleans:**

| Pattern                                                                 | OK? | Source                          |
| ----------------------------------------------------------------------- | --- | ------------------------------- |
| `return await el.isDisplayed()`                                         | ✅  | WDIO DOM query                  |
| `return await el.isEnabled()`                                           | ✅  | WDIO DOM query                  |
| `return await el.isSelected()`                                          | ✅  | WDIO DOM query                  |
| `try { click(); return true } catch { return false }`                   | ❌  | Manufactured after action       |
| `try { expect(el).toBeSelected(); return true } catch { return false }` | ❌  | `expect()` in PO + manufactured |

### 7.3 Test — CORRECT Pattern

```typescript
// apps/<App>/test/specs/contactList/contact-list-scenarios.spec.ts
import { step } from "@wdio/allure-reporter";

import {
  getProfileUserKey,
  getUserCredential,
  getUserPassword,
  resolveTestData,
} from "../../../../../utilities/config/resolveTestData";
import { resetAppUnderTest } from "../../../../../utilities/utils/AppHelper";
import { assertTextEqualsDirectly, assertToBe } from "../../../../../utilities/web/assertCommands";
import { executeExampleContactListManagement } from "../../../businessFunction/contactListBusinessFunction/exampleContactListManagement";
import { executeExampleLogin } from "../../../businessFunction/loginBusinessFunction/exampleLogin";
import scenarioData from "../../../data/contactList/contact-list-scenarios.json";

describe("Contact lists", () => {
  // A precondition, not a manual step (§12.2): a clean app and a signed-in user. Credentials come
  // from the catalog (env-var names), never from JSON or code (R4, R9, C6.1).
  beforeEach(async () => {
    await resetAppUnderTest();
    const userKey = getProfileUserKey("exampleUser"); // the profile's user for this platform
    const login = await executeExampleLogin({
      username: getUserCredential(userKey),
      password: getUserPassword(userKey),
    });
    await assertToBe(login.homeShown, true, "Precondition: signed in, home screen shown");
  });

  it("[PROJ-12-TC01]: Create contact list with valid data. @<App>", async () => {
    const raw = scenarioData.scenarios.find((s) => s.id === "PROJ-12-TC01");
    if (!raw) throw new Error("Scenario PROJ-12-TC01 not found");
    // @tokens and {{RANDOM}} resolved once, at the data-load boundary (§12.3)
    const scenario = await resolveTestData(raw, "PROJ-12-TC01");
    // Optional JSON fields type as `string | undefined`: narrow by throwing, never with an
    // empty-string fallback (C1.7)
    const expectedToast = scenario.expect.successMessage;
    if (expectedToast === undefined) {
      throw new Error("PROJ-12-TC01: expect.successMessage missing in data");
    }

    // One BF call performs manual steps 1–3: one step names them all; its result is returned
    // from the step so step 4 checks it (R18, R19, §7.3.1).
    const result = await step(
      "Steps 1–3 — Open Contact Lists, fill in the list, save it",
      async () => {
        return await executeExampleContactListManagement({
          contactList: scenario.contactList,
          expect: scenario.expect,
        });
      },
    );

    await step("Step 4 — Check the confirmation", async () => {
      await assertTextEqualsDirectly(
        result.successMessage,
        expectedToast,
        "Step 4: toast message matches expected",
        true,
      );
      // No error: the BF returns an empty string when there is none, so compare it directly
      await assertTextEqualsDirectly(result.errorMessage, "", "Step 4: no error shown");
    });
  });
});
```

**Key points:**

- Tag lives at the **end of the `it()` title string** (`'... @<App>'`) — WDIO+Mocha has no
  tag option. Runs select by spec file (`TC_SPEC`) or a title pattern (`TC_GREP`, which can be the
  tag); see Section 13.
- Tests ONLY import what Appendix C lists (BFs, JSON data, `assertCommands`, the data resolver,
  `AppHelper`, `log`, `generateAndStore`, `step`, Mocha) — never Page Objects, never `$()`/`$$()`.
- JSON data is imported by relative path and resolved with `resolveTestData()` before use.
- BF returns **actual UI values**; the test decides if they match expectations.
- Use `log.info()` sparingly — for generated data (IDs, emails), not step narration.
- **Title = `[T####] [<MTC-ID>]: <title> @<App>`** (e.g. `[T1234] [PROJ-12-TC01]: …`): `[T####]` is the case's Zephyr key without its project prefix (`PROJ-T1234` → `T1234`) and comes **first** — the Zephyr reporter reads the key only from the title's first brackets and adds `ZEPHYR_PROJECT_KEY` itself, so a key after the MTC-ID reports nothing. A case not yet pushed has no key: its title is `[<MTC-ID>]: …` and `igs-push-to-zephyr` puts the key in front later. Every title keeps the MTC-ID: it is the scenario `id` and the impact map's convention check, and it is the token WDIO's `testId` pattern (Section 13) matches to share one spec's tests across devices — a pattern that matches the MTC-ID anywhere in the title, so the key in front does not change the split.
- **Expected values from JSON are narrowed by throwing** when missing (see the example) — never `?? ""` / `|| ""`, which turns a lost value into a check against `""` that can pass falsely (C1.7 WARN).
- **NEVER** `it.only`/`describe.only` — use `TC_GREP="[PROJ-12-TC01]"` for local isolation (never a CLI
  `--mochaOpts.grep` for a test ID: mocha reads it as a regex, so `[PROJ-12-TC01]` becomes a
  character class, and it turns off splitting across devices, Section 13).
- **NEVER** `browser.pause()` — wait for a specific UI condition instead.
- Canonical tag casing: `@<App>` (plus `@smoke`).
- **Every action and check is inside a `step()`** named after its manual step (R18); the
  `beforeEach` app reset and login are preconditions, not manual steps — unless the manual case
  lists them as its steps, then they go in the test (§12.2). See §7.3.1.

### 7.3.1 Run-analysis-ready tests — what `npm run report:analyze` reads

`igs-analyze-run` (tooling ≥ 0.5.0) reads `allure-results/` and, for every failed test, names
the manual step, the Business Function and field behind a failed check, the Page Object, the
locator and the error category. It reads the test **source** to do it, so it only works when the
code has this shape. Each row below is what the analyzer looks for, and the gap it reports when
it is missing.

| Write it like this                                                                                                                                                                                                                   | Why                                                                                                                                                  | Gap reported when missing |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Title `[<MTC-ID>]: … @<App>`, after `[T####] ` when the case has a Zephyr key (R20)                                                                                                                                                                                                         | traces the failure to its manual case                                                                                                                | `NO_MTC_ID`               |
| `step("Step n — <manual step title>", async () => …)` from `@wdio/allure-reporter`; one BF call covering several manual steps → **`"Steps a–b — <titles, in order>"`** (en dash or hyphen between the numbers, `—` before the title) | names the manual step that failed; the step title is copied from the case's `### Step n — …` heading                                                 | `NO_MANUAL_STEP`          |
| `const out = await executeX(…);` then `assertToBe(out.field, …)` — or `const { field } = await executeX(…)`                                                                                                                          | the analyzer follows the asserted expression back to the BF call and names BF + field                                                                | `NO_BF_CONTEXT`           |
| A value checked in a later step: `const r = await step(…, async () => { const out = await executeX(…); …; return out; })` (or `return await executeX(…)`)                                                                            | the analyzer follows the step's last `return`                                                                                                        | `NO_BF_CONTEXT`           |
| A helper that asserts takes the BF result **as a parameter** (`assertPanelState(out, …)`)                                                                                                                                            | the analyzer follows a parameter out to the calling line (up to 3 levels)                                                                            | `NO_BF_CONTEXT`           |
| Every action through a `UICommands` method with a `description`; assertions through `assertCommands`                                                                                                                                 | they attach the selector ("Locator") and a "Called from" trace (Page Object → BF → test) to the Allure step (`@igs/mobile-wdio` ≥ 0.8.0) | `NO_LOCATOR`              |

**Never** inline a BF call into an assertion (`assertToBe((await executeX()).field, …)`) or
assert a value built from several results (`a.x + b.y`): the analyzer can't name the BF. Prettier
may break `const r = await step(` over several lines; that is fine. A failed `beforeEach` /
`before` hook is reported as P1 (the tests it guards did not run). Typed values are masked in the
report when a name says password / PIN / token / OTP, or the field is a password field (Section 8).

### 7.4 JSON Data — CORRECT Pattern

This layer is framework-agnostic — the JSON scenario shape doesn't depend on which automation
library reads it:

```json
{
  "scenarios": [
    {
      "id": "PROJ-12-TC01",
      "zephyrKey": null,
      "description": "Create contact list with valid data",
      "selection": { "profile": "exampleUser" },
      "contactList": {
        "listName": "Automation List {{RANDOM}}",
        "contacts": ["@exampleApp.contacts.primary", "@exampleApp.contacts.secondary"]
      },
      "expect": {
        "successMessage": "Contact list created."
      }
    }
  ]
}
```

- Values follow the four layers of `audit/test-data-strategy.md`: the selection is a catalog
  **profile**, reference data an **`@token`** into `utilities/config/testEnvironment.ts` (the
  `contacts` slot above is illustrative — the catalog has only what is confirmed), anything the
  test creates uses **`{{RANDOM}}`**, and the expected text is the app's exact text, as captured
  in the approved manual case. Credentials never appear (R9).
- Each scenario has a unique `id` = the manual test case's MTC-ID (`<JIRA-KEY>-TC##`, e.g. `PROJ-12-TC01`), the same ID as the test title.
- `zephyrKey` = the case's Zephyr key (`<PROJ>-T####`, the app's Jira project), `null` until `igs-push-to-zephyr` creates it; `igs-push-to-zephyr` or `igs-close-story` fills it, never by hand from memory. The spec title starts with the same key without its project prefix, `[T####] ` (R20).

---

## SECTION 8: UICommands REFERENCE

`UICommands` in `utilities/web/uiCommands.ts` — the shared action-wrapper class every Page Object
routes through. Every method takes a WDIO `ChainablePromiseElement` (no `page` argument needed —
`browser` is ambient):

| Method                        | Purpose                                                      | Signature                                                                |
| ----------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `genericClick`                | Click an element                                             | `(el, description?)`                                                     |
| `genericDoubleClick`          | Double-click                                                 | `(el, description?)`                                                     |
| `genericSetValue`             | Fill input field (masked in the report — see below)          | `(el, value, description?, { sensitive? })`                              |
| `genericClearValue`           | Clear input field                                            | `(el, description?)`                                                     |
| `genericGetText`              | Get element text                                             | `(el, description?)`                                                     |
| `genericSelectByValue`        | Select a dropdown/picker option by value                     | `(el, value, description?)`                                              |
| `genericSelectCustomDropdown` | Select from a custom dropdown/picker by visible option text  | `(el, optionText, description?)`                                         |
| `genericIsDisplayed`          | Check visibility                                             | `(el, description?)` → `boolean`                                         |
| `genericWaitForDisplayed`     | Wait for element visible                                     | `(el, timeout?, description?)`                                           |
| `genericWaitForHidden`        | Wait for element hidden                                      | `(el, timeout?, description?)`                                           |
| `genericMoveTo`               | Hover over element                                           | `(el, description?)`                                                     |
| `genericSelectCheckbox`       | Check a checkbox                                             | `(el, description?)`                                                     |
| `genericDeselectCheckbox`     | Uncheck a checkbox                                           | `(el, description?)`                                                     |
| `genericKeyPress`             | Press a keyboard key                                         | `(key, description?)` (uses `browser.keys()`)                            |
| `genericGetValue`             | Get input value                                              | `(el, description?)`                                                     |
| `genericIsSelected`           | Check if checked/selected                                    | `(el, description?)` → `boolean`                                         |
| `genericIsEnabled`            | Check if enabled                                             | `(el, description?)` → `boolean`                                         |
| `genericScreenshot`           | Take screenshot                                              | `(description?)`                                                         |
| `captureGenericScreenshot`    | Take a screenshot + return its path                          | `(screenshotName, zoomLevel?)`                                           |
| `genericTypeSequentially`     | Type one character at a time (PIN / OTP boxes); appends      | `(el, text, description?, { sensitive? })`                               |
| `genericHideKeyboard`         | Close the on-screen keyboard if showing                      | `(description?)`                                                         |
| `genericScrollIntoView`       | Swipe until the element is on screen (throws if it never is) | `(el, description?, { direction?, maxScrolls?, scrollableElement? })`    |
| `genericSwipe`                | Swipe; `"up"` reveals content further down                   | `(direction, description?, { percent?, duration?, scrollableElement? })` |
| `genericLongPress`            | Press and hold                                               | `(el, description?, durationMs = 1500)`                                  |
| `genericSetOrientation`       | Rotate, wait until the device reports it                     | `("PORTRAIT" \| "LANDSCAPE", description?)`                              |
| `genericBackgroundApp`        | Background the app for N seconds, then bring it back         | `(seconds, description?)`                                                |
| `genericSwitchToWebView`      | Into the matching (or first) web view                        | `({ title?, url?, timeout? }, description?)`                             |
| `genericSwitchToNative`       | Back to the native app                                       | `(description?)`                                                         |
| `genericAcceptAlert`          | Wait for an alert, accept it, return its text                | `(timeout?, description?)` → `string`                                    |
| `genericDismissAlert`         | Wait for an alert, dismiss it, return its text               | `(timeout?, description?)` → `string`                                    |
| `genericIsDisplayedWithin`    | Visible within N ms? (`false` on timeout only)               | `(el, timeout, description?)` → `boolean`                                |
| `genericWaitForLoaderGone`    | Loader never shown or gone — fails if still showing          | `(loader, timeout?, description?, { appearTimeout? })`                   |
| `genericWaitForEnabled`       | Wait for element enabled                                     | `(el, timeout?, description?)`                                           |
| `genericWaitForText`          | Wait for text equal (or containing); returns it              | `(el, expected, timeout?, description?, { containing? })` → `string`     |

**Masking.** `genericSetValue` / `genericTypeSequentially` show `******` in the report when
`{ sensitive: true }` is passed, when the `description` or selector says password / passcode /
secret / token / OTP / PIN / API key, or when the field is a password field (Android
`password="true"`, iOS `SecureTextField`, web view `type="password"`). Name a secret field's
step for what it is ("Enter the PIN") so a reader sees it was masked on purpose.

**Never `driver.pause()` for a loader** — use `genericWaitForLoaderGone`. Use
`genericIsDisplayedWithin` for an optional dialog or the §10.2 concurrent alert check, never a
`try { … } catch { return false }` or `.catch(() => false)` (audit C2.1 blocks both). A catch that returns `false` only for
the one expected timeout and rethrows everything else is not a swallow — the gate skips a catch
block that throws — but `genericIsDisplayedWithin` already does that.

### 8.0 `genericWaitForDisplayed` — Gate/Sync Best Practice

Use **once per state transition** (page load, drawer open, modal appear) on the first key
element, not before every single interaction.

**Why:** every WDIO element command (`.click()`, `.setValue()`, `.getText()`, …) first waits up to
`waitforTimeout` for the element to **exist** (this repo's values per run mode are in
`tech-stack.md`), then acts. It does **not** wait for the element to be displayed or ready:

- **Native screens (the default here):** if the element exists but can't be tapped yet (behind a
  loading overlay, mid-animation), the command fails at once with "element … did not become
  interactable". WDIO's retry for that error waits for `isClickable`, which is not supported in
  a native context, so there is no retry.
- **Web views:** on "element not interactable" WDIO waits for the element to be clickable (up to
  `waitforTimeout`) and retries once.

So on native screens `genericWaitForDisplayed` at each state transition is what stops a tap on an
element that exists but isn't shown yet. It is also an explicit, **documented** sync point: the
`customDescription` makes a failure easy to read in Allure, and you choose a deliberate timeout at
a real gate (form load, drawer open) rather than relying on the implicit default.

| Scenario                                      | Use `genericWaitForDisplayed`?   |
| --------------------------------------------- | -------------------------------- |
| First element on a new page/drawer/modal      | ✅ Yes (10s timeout)             |
| Same button used multiple times in a function | ✅ Once before first use only    |
| After navigation or window switch             | ✅ Yes — wait for key element    |
| Every single click/fill in a sequence         | ❌ No — overkill, slows tests    |
| After an action that triggers loading/spinner | ✅ Yes — wait for result element |

```typescript
// ✅ CORRECT
async fillContactForm(firstName: string, lastName: string): Promise<void> {
  await UICommands.genericWaitForDisplayed(this.firstNameInput, waitTimeout("standard"), 'Wait for Contact Form to load');
  await UICommands.genericSetValue(this.firstNameInput, firstName, 'Fill first name');
  await UICommands.genericSetValue(this.lastNameInput, lastName, 'Fill last name');
  await UICommands.genericClick(this.saveButton, 'Click save');
}

// ❌ WRONG — redundant repeated waits, slows execution
async fillContactForm(firstName: string, lastName: string): Promise<void> {
  await UICommands.genericWaitForDisplayed(this.firstNameInput, waitTimeout("standard"), 'Wait for first name');
  await UICommands.genericSetValue(this.firstNameInput, firstName, 'Fill first name');
  await UICommands.genericWaitForDisplayed(this.lastNameInput, waitTimeout("standard"), 'Wait for last name');
  await UICommands.genericSetValue(this.lastNameInput, lastName, 'Fill last name');
  await UICommands.genericWaitForDisplayed(this.saveButton, waitTimeout("standard"), 'Wait for save');
  await UICommands.genericClick(this.saveButton, 'Click save');
}
```

### 8.1 Pre-Save Screenshot in Business Functions

Every BF that performs a save/submit MUST support an optional pre-save screenshot:

```typescript
export type MyBusinessFunctionInput = {
  // ... existing fields ...
  screenshotName?: string;
  screenshotZoomLevel?: number;
};

export type MyBusinessFunctionOutput = {
  // ... existing fields ...
  screenshotCaptured: boolean;
};

// in a BF file, e.g. apps/<App>/businessFunction/<domain>BusinessFunction/<feature>.ts
import { captureGenericScreenshot } from "../../../../utilities/web/uiCommands"; // the one uiCommands import a BF may use
import { log } from "../../../../utilities/utils/log"; // shim, added when first needed

let screenshotCaptured = false;
if (input.screenshotName) {
  try {
    const zoomLevel = input.screenshotZoomLevel || 1.0;
    await captureGenericScreenshot(`${input.screenshotName}_PreSave`, zoomLevel);
    screenshotCaptured = true;
    log.info(`Pre-save screenshot captured: ${input.screenshotName}_PreSave at zoom ${zoomLevel}`);
  } catch (_screenshotError) {
    log.error("Pre-save screenshot capture failed");
  }
}

await ContactFormPage.clickSave();
```

---

## SECTION 9: ASSERTION COMMANDS REFERENCE

`utilities/web/assertCommands.ts` (a re-export of `@igs/mobile-wdio`) wraps
`expect-webdriverio` with Allure step reporting — the shared typed-assertion module every spec
asserts through. Every assert logs actual vs expected and attaches a screenshot on failure; the
last `screenshot` argument adds one on success. Element asserts wait for their condition. Soft
asserts record the failure and continue; `SoftAssertionService` fails the test at its end (the
`createWdioConfig` factory registers it; a repo config written without the factory registers it
itself — `tech-stack.md` says which configs do):

| Function                                                                | Use For                                     |
| ----------------------------------------------------------------------- | ------------------------------------------- |
| `assertVisible(el, description, screenshot?)`                           | Element is displayed                        |
| `assertHidden(el, description, screenshot?)`                            | Element is not displayed                    |
| `assertTextEquals(el, expected, description, screenshot?)`              | Element text exact match                    |
| `assertTextContains(el, expected, description, screenshot?)`            | Element text contains                       |
| `assertTextEqualsDirectly(actual, expected, description, screenshot?)`  | Direct string comparison                    |
| `assertToBe(actual, expected, description, screenshot?)`                | Any value equality (boolean/number/string)  |
| `assertToContain(actual, substring, description, screenshot?)`          | String contains (hard assert)               |
| `assertToBeGreaterThan(actual, threshold, description, screenshot?)`    | Numeric greater-than check                  |
| `assertToHaveLength(actual, expectedLength, description, screenshot?)`  | Array length check                          |
| `assertValueEquals(el, expected, description, screenshot?)`             | Input value exact match                     |
| `assertSelected(el, description, screenshot?)`                          | Checkbox is selected                        |
| `assertEnabled(el, description, screenshot?)`                           | Element is enabled                          |
| `assertDisabled(el, description, screenshot?)`                          | Element is disabled                         |
| `assertUrlContains(expected, description, screenshot?)`                 | URL contains string                         |
| `assertValueContains(el, expected, description, screenshot?)`           | Input value contains                        |
| `assertValueIsNotEmpty(el, description, screenshot?)`                   | Input value not blank                       |
| `assertToMatch(actual, pattern, description, screenshot?)`              | Regex (a string is a regex source)          |
| `assertToBeTruthy(actual, description, screenshot?)`                    | Truthy value                                |
| `assertAllValuesPresent(actual, values[], description, screenshot?)`    | String contains every value                 |
| `softAssertTextEquals(el, expected, description)`                       | Non-failing text check                      |
| `softAssertTextContains(actual, expected, description)`                 | Non-failing contains check                  |
| `softAssertToBe(actual, expected, description)`                         | Non-failing equality check                  |
| `softAssertVisible` / `Hidden` / `Enabled` / `Disabled` / `Selected`    | Non-failing element state `(el, desc)`      |
| `softAssertValueEquals` / `ValueContains` / `ValueIsNotEmpty`           | Non-failing input value `(el, [exp], desc)` |
| `softAssertToBeGreaterThan` / `ToHaveLength` / `ToMatch` / `ToBeTruthy` | Non-failing, as the hard assert             |
| `softAssertAllValuesPresent(actual, values[], description)`             | Non-failing, contains every value           |

**❌ WRONG — raw `expect()` calls (invisible in Allure):**

```typescript
const result = await executeContactCreation(input);
expect(result.rowCount).toBe(5); // passes/fails but no Allure evidence
expect(result.isFormVisible).toBe(true);
```

**✅ CORRECT — typed wrapper assertions, each logged to Allure:**

```typescript
const result = await executeContactCreation(input);

await assertTextEqualsDirectly(
  result.successMessage,
  scenario.expect.successMessage,
  "Toast matches expected",
  true,
);
await assertTextEqualsDirectly(result.errorMessage, "", "No error occurred");
await assertToBe(result.isFormVisible, true, "Contact form is visible");
await assertToBe(result.rowCount, scenario.expect.rowCount, "Row count matches");
await assertToBeGreaterThan(result.rowCount, 0, "Table has at least one row");
await assertToContain(result.successMessage, "created", "Toast contains created");
await assertToHaveLength(result.items, 3, "Three items returned");
```

**When raw `expect()`/plain `throw` is acceptable:** test setup guards (`if (!scenario) throw new
Error(...)`) and internal sanity checks that don't need Allure evidence — never for business
validation that should appear in the report.

| Value Type         | Use This                                           | Logs to Allure? |
| ------------------ | -------------------------------------------------- | --------------- |
| String exact match | `assertTextEqualsDirectly(actual, expected, desc)` | ✅              |
| String contains    | `assertToContain(actual, substring, desc)`         | ✅              |
| Boolean equality   | `assertToBe(actual, true/false, desc)`             | ✅              |
| Number equality    | `assertToBe(actual, expected, desc)`               | ✅              |
| Number range       | `assertToBeGreaterThan(actual, threshold, desc)`   | ✅              |
| Array length       | `assertToHaveLength(actual, length, desc)`         | ✅              |
| Soft (non-failing) | `softAssertTextContains(actual, expected, desc)`   | ✅              |
| Raw `expect()`     | Only for non-reportable guards                     | ❌              |

---

## SECTION 10: TOAST MESSAGE HANDLING

⚠️ **How an app shows a result is an app fact** — an in-app banner, a native Android toast, an
iOS alert, or a message on the screen. **This app's format is in `apps/<App>/app-knowledge.md`
§5.2** (and a claim still to check in §5.4) — read it first; when it isn't there yet, capture the
real text and element during discovery (Section 6) and record it. The table below is an
**example** of one web UI's format, kept to show what to check: whether the text differs by
action, and whether a status word is glued to the body. The mechanism in 10.2 applies whatever
the format.

### 10.1 Messages Differ by Action Type (example)

| Action                            | `getText()` result                  | Match with `.includes()` on |
| --------------------------------- | ----------------------------------- | --------------------------- |
| **Create** new entity             | `"SuccessVisit created."`           | `"Visit created."`          |
| **Update** existing entity        | `"SuccessVisit has been saved."`    | `"Visit has been saved"`    |
| **Delete** entity                 | `"SuccessVisit has been deleted."`  | `"Visit has been deleted"`  |
| **Error** (duplicate, validation) | `"ErrorVisit code already exists."` | `"already exists"`          |

**In JSON test data:** the expected text exactly as the approved manual case gives it (for the
format above, the body without the "Success" prefix). **In the test:** compare the text the BF
returned — `assertToContain(out.message, scenario.expect.successMessage, "Step n: …")` when a
status word is glued on, `assertTextEqualsDirectly` when the text stands alone. A BF never decides
the outcome itself (Section 7.2.1).

### 10.2 Alert Detection Pattern (Non-Hanging)

**NEVER** chain sequential waits (e.g. `validateSuccessMessage(10s)` then `getAlertMessage()`) — if
the first times out, the second may wait the full default `waitforTimeout` and hang the run.

**CORRECT — Page Object provides a single bounded-wait method:**

```typescript
// In PAGE OBJECT (Layer 3) — this.L is the platform-resolved locator map (Section 7.1):
get alertLocator() {
  return $(this.L.alertLocator); // e.g. android: '//*[@content-desc="alert"]' · ios: '~alert_message'
}
/**
 * Waits for the alert and returns its text.
 * @author Jane Doe
 * @created 2026-09-18
 * @param timeout - Longest wait for the alert, in ms
 * @returns the alert's text, trimmed
 */
async getAlertMessage(timeout = waitTimeout("extended")): Promise<string> {
  await UICommands.genericWaitForDisplayed(this.alertLocator, timeout, 'Wait for alert');
  return (await this.alertLocator.getText()).trim();
}
```

**Business Function (Layer 2) calls the Page Object method and returns the text:**

```typescript
await VisitsPage.clickSaveButton();
const message = await VisitsPage.getAlertMessage(waitTimeout("extended"));
return { message, timestamp: new Date().toISOString() }; // the test asserts on `message`
```

This keeps selectors in Layer 3, a single bounded wait (15s max), immediate text extraction, and no
cascading timeout hangs. A native Android toast disappears after a few seconds: read it at once
after the action, with a short bounded wait, never after other steps.

**A toast, snackbar or alert the case does not assert is never a settle signal.** It lives a few
seconds and may already be gone. Wait for the durable change instead: the dialog closed, the row's
new state, the list's loading indicator gone (`UICommands.genericWaitForLoaderGone`) (C4.7).

### Example — Concurrent Detection

When either of two outcomes can appear, check both at once with `genericIsDisplayedWithin` (it
returns `false` on timeout instead of throwing — a getter that waits and throws would reject the
whole `Promise.all`), then read the one that is shown:

```typescript
// In the PAGE OBJECT — returns the text of whichever message appeared ("" if neither did)
/**
 * Returns the text of whichever save outcome appeared, or an empty string if neither did.
 * @author Jane Doe
 * @created 2026-09-18
 * @param timeout - Longest wait for either message, in ms
 */
async getSaveOutcome(timeout = waitTimeout("short")): Promise<string> {
  const [success, duplicate] = await Promise.all([
    UICommands.genericIsDisplayedWithin(this.successMessage, timeout, "Success message shown?"),
    UICommands.genericIsDisplayedWithin(this.duplicateError, timeout, "Duplicate error shown?"),
  ]);
  const shown = success ? this.successMessage : duplicate ? this.duplicateError : null;
  return shown ? (await UICommands.genericGetText(shown, "Read the save outcome")).trim() : "";
}
```

---

## SECTION 11: LOGIN, PIN AND APP STATE

**This app's facts** — how sign-in works on each platform, whether a PIN or biometrics follow it,
how many failed attempts lock an account, which flows leave the app — are in
`apps/<App>/app-knowledge.md` **§5.1 App launch, login and session** (its accounts in §4, setup
recipes `PRE-##` in §2, claims still to check in §5.4). Read it before writing a login-related
test; this document states none of them. The rules that hold for every mobile app:

1. **Never wait for a person** to type an OTP or approve a sign-in. No `browser.pause()` for
   manual entry (C4.1). If a test account needs MFA, that is an environment matter: record it in
   `app-knowledge.md` and route it to a human — never code around it.
2. **Accounts:** the spec reads the login with `getUserCredential(key)`, the password with
   `getUserPassword(key)` and an app PIN with `getUserPin(key)` (`.env`, never JSON or code; C6.1,
   C11.5). The user key can differ by platform: take it from the profile with
   `getProfileUserKey("<profile>")`. A test that fails logins on purpose (and can lock an account)
   is listed in `story.md` § Gates as **on request only**.
3. **Typed secrets are masked** in the report when the step or locator says password / PIN /
   token / OTP, or the field is a password field (Section 8) — name the step for what it is.
4. **App state between tests:** each test starts from a known state — reset the app with
   `resetAppUnderTest()` (`utilities/utils/AppHelper.ts`, the repo's wrapper over the
   shared `resetApp`) in `beforeEach`, or the case's first steps bring it there. Never rely on the state the previous test left (Section 12.1).
5. **Flows that leave the app** (an emailed code, an identity provider's screens in a web view, a
   system permission dialog) are automated only as far as `app-knowledge.md` §5.1 says; a test never
   completes an action that would change a shared test account (e.g. a full password reset).

---

## SECTION 12: TEST INDEPENDENCE RULE

### 12.1 No Cross-Test Dependencies

**CRITICAL:** Every test MUST be self-contained. A test MUST NEVER depend on another test having
created data, set state, or stored a value in a shared variable. Each test creates its own
precondition data via BFs, using `{{RANDOM}}` placeholders resolved per-test.

```typescript
// ❌ WRONG — TC02 depends on TC01 having created the list
let createdListName: string;
it("[PROJ-12-TC01]: Create a list @<App>", async () => {
  createdListName = (await executeCreateList(input)).listName; // stored for TC02
});
it("[PROJ-12-TC02]: Rename the list @<App>", async () => {
  await executeRenameList({ from: createdListName }); // breaks if TC01 failed or was filtered out
});

// ✅ CORRECT — TC02 creates its own list in its first step, then renames it
it("[PROJ-12-TC02]: Rename the list @<App>", async () => {
  const created = await step("Step 1 — Create a list", async () => {
    return await executeCreateList(scenario.list); // name "Rename me {{RANDOM}}", resolved
  });
  await step("Step 2 — Rename it", async () => {
    const out = await executeRenameList({ from: created.listName, to: scenario.newName });
    await assertTextEqualsDirectly(out.listName, scenario.newName, "Step 2: list renamed");
  });
});
```

**Why:** tests run in any order, are filtered by `TC_GREP`, are split across devices by their
`testId` (Section 13), and fail alone. A test that needs another's side effects is fragile.

### 12.2 Precondition Pattern

A precondition is set up in exactly one of three ways, and the manual case says which (its
Preconditions line); the spec follows it:

| How it is set up                                                                                 | Where it is written down                                                                                                                                        | In the code                                                                                                             |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Already in the environment** — accounts, a study, setup done in another app or on a web portal | a recipe `PRE-##` in `apps/<App>/app-knowledge.md` §2 (with "Check it's in place" and "Breaks when"), cited by the story's `story-notes.md` and the manual case | nothing to create; reference it through the catalog (`@token`, `getUserCredential()`) and let a missing one fail loudly |
| **Created earlier in this test** — data the test needs that it can make                          | the manual case's first steps                                                                                                                                   | Business Function calls inside the first `step()`s, with `{{RANDOM}}` values (§12.3)                                    |
| **Manual pre-step** — cannot be automated                                                        | the manual case and `story.md` § Gates                                                                                                                          | not automated; the test is `Automation Candidate: No` or the step is out of the spec's scope                            |

The **app state** every test starts from (a reset app, a signed-in user) is set in `beforeEach`
(Section 11) — never in a `before` that several tests share.

**Shared opening steps** (every case signs in and reaches the same screen) go in one exported
helper that calls Business Functions and asserts their results, kept next to the specs:

```typescript
// apps/<App>/test/specs/contactList/contactListPrelude.ts — steps 1–2 of every contact list case
/**
 * Steps 1–2 of every contact list case: sign in, open Contact Lists, check both.
 * @author Jane Doe
 * @created 2026-09-18
 * @param prelude - The profile to sign in with and the expected screen title
 */
export async function openContactLists(prelude: {
  userProfile: string;
  screenTitle: string;
}): Promise<void> {
  const userKey = getProfileUserKey(prelude.userProfile);
  const login = await executeExampleLogin({
    username: getUserCredential(userKey),
    password: getUserPassword(userKey),
  });
  await assertToBe(login.homeShown, true, "Step 1: signed in");
  const opened = await executeExampleOpenContactLists();
  await assertTextEqualsDirectly(
    opened.screenTitle,
    prelude.screenTitle,
    "Step 2: Contact Lists open",
  );
}
```

Rules:

- Each test calls the prelude itself (inside its first `step()` when the prelude covers manual
  steps). No `before` that creates data for several tests, and no `describe`-scope `let` filled in
  a hook — each test must run alone (12.1).
- Never patch scenario data with `JSON.stringify(...).replace(...)`: generated values come from
  `{{RANDOM}}` and the shared resolver (C6.4).
- Data a test creates is cleaned up, or the case says why it can stay.

### 12.3 Test Data (summary of `audit/test-data-strategy.md`)

Every value in a scenario belongs to one of four layers:

| Layer       | Question                     | Where it belongs                                                        |
| ----------- | ---------------------------- | ----------------------------------------------------------------------- |
| Environment | Where do tests run?          | `utilities/config/testEnvironment.ts`, selected by `TEST_ENV`           |
| Reference   | What pre-exists in that env? | the same catalog, referenced from JSON by `@token`                      |
| Generated   | What must be unique per run? | `{{RANDOM}}` (and `{{EMAIL_DOMAIN}}`) in JSON, resolved by the resolver |
| Expected    | What is the correct outcome? | inline in the scenario JSON, the app's exact text                       |

- **R4-A:** no environment / role / app / account literals in `.ts` — `getProfile()`,
  `getProfileUserKey()`.
- **R4-B:** no `.replace("{{RANDOM}}", …)` — `resolveTestData()` (all `@tokens` and placeholders
  in one call), `resolveRandomPlaceholders()` or `resolveNamedPlaceholders()`; each is `async`.
- **R4-C:** reference data in JSON is an `@token`; the catalog is the authority for its spelling.
- **R4-D:** secrets are env-var keys read with `getUserCredential` / `getUserPassword` /
  `getUserPin`, never values.
- An unresolved `@token` or an empty catalog slot **fails at load time** by design
  (`unresolvedRefs: "throw"`): add the entity to the catalog first.

---

## SECTION 13: PROJECT CONFIGURATION

The commands the skills run are in `tech-stack.md` §2 under their placeholder names
(`<TYPECHECK_CMD>`, `<LINT_CMD>`, `<STRUCT_GATE_CMD>`, `<IMPACT_MAP_CMD>`, …), and **this repo's
configuration values** (spec glob, timeouts, Appium port, capability files, any config written
without the factory, e.g. for another device farm, the self-healing mode, `package.json` scripts)
in its `tech-stack.md` runner-configuration table. This section explains
what every mobile repo's configuration has in common.

### Path Aliases (`tsconfig.json`)

**None.** The mobile repos' `tsconfig.json` extends the shared `webdriverio-esm` preset (module
resolution `bundler`) and sets no `baseUrl` or `paths`, so imports are relative (R5). Adding
aliases (`@<App>/businessFunction/*` → `apps/<App>/businessFunction/*`, one set per app, plus
`utilities/*`) is a change to `tsconfig.json` — a trust boundary (`tech-stack.md` §3) —
that must be checked under WebdriverIO's own TypeScript loader as well as `tsc`, and a change to
this shared standard (R5), made in the kit for every repo at once.

### `config/wdio.conf.ts` — the shared factory

A repo's `config/wdio.conf.ts` is its settings for the shared factory `createWdioConfig`
(`@igs/mobile-wdio`; its README documents every behaviour). Every option is
required, so the repo states each value — they are listed in its `tech-stack.md`:

- `rootDir` — the repo root; specs, `tsconfig.json` and `allure-results/` resolve from it.
- `specs` — the target-convention glob (`apps/**/test/specs/**/*.spec.ts`), used both for WDIO's
  spec list and for splitting work. The factory has no `suites` option: select by spec file (below).
- `testId` — the pattern of the test-ID token in each `it()` title (the first match counts) (`"[PROJ-12-TC01]: …"`).
  When one spec runs on several local devices with `PARALLEL=true`, its tests are shared out by
  this token. Give every test its own token and mention no other test's token in its title. A
  test whose title has no token is matched by its full title and the run says so.
- `capabilities: { android, ios, cloud }` — **per device, not per app.** `android` and `ios` are
  functions that build the capabilities for one detected device (each repo writes its own, e.g.
  in `config/android.capabilities.ts`); the factory detects the devices (`adb devices` /
  `idevice_id -l`, or the `DEVICE_*` / `IOS_DEVICE_*` env vars when none is connected) unless
  `PLATFORM` is set. `cloud` is the **BrowserStack** device list — each entry needs
  `platformName` and a non-empty `appium:app`.
- `timeouts: { test, waitfor }` — one mocha test, and WebdriverIO's `waitforTimeout`.
- `local: { appiumPort, freeStaleAppiumPort }` — the port the Appium service starts on, and
  whether `onPrepare` stops a leftover Appium process holding it (below).

What the factory sets (not edited in the repo):

- **Spec selection has no `--suite` flag.** `TC_SPEC=<path>` (repo-relative) or `--spec <path>`
  (relative to the working directory) selects one spec file; otherwise the glob. Test filtering:
  `TC_GREP=<pattern>`, matched against the whole title with `[` and `]` literal
  (`TC_GREP="[TC001]|[TC002]"`). A CLI `--mochaOpts.grep` is applied by WDIO as typed and turns
  splitting off.
- `PARALLEL=true`: one session per device at once (`maxInstances` = number of devices), and one
  at a time **on** a device (`wdio:maxInstances: 1`). Local devices share the work: several spec
  files round-robin, or one spec's tests by `testId`. BrowserStack devices are a matrix — each
  runs every spec.
- Connection retries (`connectionRetryTimeout`, `connectionRetryCount`); no `specFileRetries`.
  Test retries: the factory's `retries` option (mocha `retries`, 0 to 3, default 0). A retry
  reruns `beforeEach`, not `before`, so a test's preconditions (reset, sign-in) belong in
  `beforeEach`. A pass on a retry is **flaky**, not a pass (`npm run report:analyze`). A spec
  that must not repeat (it counts towards an account lockout) sets `this.retries(0)` in its
  `describe(function () { … })`.
- **No headless-browser concept** — this drives real/emulated mobile devices via Appium, not a
  headless browser instance
- `framework: 'mocha'`, `mochaOpts: { ui: 'bdd', timeout }` (+ `retries` when set, + `grep` per
  device when splitting)
- reporters: `spec`, `allure` (`allure-results` under the repo root; Environment lists the
  execution mode, platform and every device), plus `ZephyrReporter` when `ZEPHYR_ENABLED=true`
- each test gets `device` / `udid` / `os_version` labels, its console output (including `log.*`)
  as a "Console Log" attachment, and a screenshot when it fails
- `services`: `appium` locally; `browserstack` when `EXECUTION_ENV=cloud` (the factory's only
  cloud — it fails early without `BROWSERSTACK_USERNAME` / `BROWSERSTACK_ACCESS_KEY` or with a
  device that has no app URL); plus `RetrySafeSoftAssertionService` (expect-webdriverio's
  `SoftAssertionService`, with each retry attempt starting clean). Another device farm (e.g. AWS Device
  Farm) needs a repo config written without the factory; `tech-stack.md` lists it.
- `onPrepare` clears `allure-results/`; when `local.freeStaleAppiumPort` is `true` and the run is
  not a cloud run, it also stops a leftover **Appium** process listening on the Appium port, on
  macOS / Linux only (anything else on the port is left alone)

**Self-healing locators** (decision A13) are off by default in `@igs/mobile-wdio`;
each repo turns them on in `utilities/web/uiCommands.ts`, and its mode is in its
`tech-stack.md`. Leave the mode `off` until the team's security approval for self-healing is
recorded (healing sends screen content to an AI service). **CI runs at most `suggest`**: a missing element still fails the step, and the
run attaches a verified replacement locator to check (`igs-diagnose-failure` reads it). `heal` is a
local-only override (`IGS_SELF_HEALING_MODE=heal`) and is never committed (C1.6 BLOCK) — a
healed pass ran on a locator the Page Object doesn't have.

### Running tests

- **A story's live run:** the command in its `story.md` § Gates, **verbatim** — never a wider one;
  tests § Gates lists as on request only run only when the operator says yes.
- **One spec, one test:** `TC_SPEC=<path>` and `TC_GREP="[PROJ-12-TC01]"` (above); the repo's
  `package.json` scripts for local, cloud and CI runs are in `tech-stack.md`.
- **After a run:** `npm run report:analyze` writes the run analysis (Section 7.3.1); `npm run
allure:report` opens the Allure report.
- **What a branch affects:** `npm run impact-map:changed` (the CI form; open CI items are in
  `tech-stack.md` §9).

**There is no tag-based CI selection**: CI selects by spec file. The `@<App>` tag suffix (R8) is
still required — it is what `TC_GREP` can select on and what the audit's tag checks read.

---

## SECTION 14: VALIDATION CHECKLIST ⚠️

**Before delivering ANY generated code, verify ALL items pass:**

### Layer Integrity

- [ ] Tests import ONLY what Appendix C lists: BFs, JSON data, `assertCommands`, the data
      resolver, `AppHelper` (`resetAppUnderTest`), `log`, `generateAndStore`, `step` and Mocha
      `describe`/`it`/`before*`
- [ ] Tests do NOT import Page Objects, `UICommands` or `WebdriverIO.Element`
- [ ] Tests do NOT contain `$()`, `$$()`, `.click()`, `.setValue()`, or any element interaction (C3.1)
- [ ] BFs import Page Objects from the same app only
- [ ] BFs do NOT use `$()`/`$$()` or direct element commands
- [ ] BFs define Input and Output types in the same file
- [ ] Page Objects use `UICommands.generic*()` for actions, not raw `.click()`/`.setValue()`
- [ ] PO selectors are keys of the platform-keyed `LOCATORS` map, read through getters or fields —
      no literal selector inside a method body (except a parameter-driven dynamic locator;
      `--check-conventions` warns `locator-inline`)
- [ ] PO action methods (click/fill/select) return `void` or actual UI values — NOT manufactured
      `true`/`false`
- [ ] PO methods do NOT wrap actions in try/catch to return booleans (only visibility gates may
      return `boolean`)

### Naming & Structure

- [ ] Files are in correct directories per Section 4
- [ ] Imports are relative (R5) — no bare `"utilities/…"` or `"@<App>/…"` (they don't compile here)
- [ ] BF exports follow `execute<App><Feature>` naming (e.g. `executeExample<Feature>`)
- [ ] Page Object class follows `<App><Feature>Page` naming and is unique in the app
- [ ] Every new PO/BF function has an R17 JSDoc header — description, `@author`, `@created`, one `@param` per parameter

### Test Quality

- [ ] One `it()` per manual case, titled `[<MTC-ID>]: <title> @<App>`, or `[T####] [<MTC-ID>]: <title> @<App>`
      when the case has a Zephyr key — the scenario's `zephyrKey` without its project prefix, first
      (R20) — ending with the canonical tag (R8)
- [ ] Test data comes from the scenario JSON, resolved with `resolveTestData()` before use
- [ ] Assertions use `assertCommands` wrappers — NOT raw `expect()`
- [ ] No hardcoded data values in test files
- [ ] Expected values from JSON narrowed by throwing, never `?? ""` / `|| ""` (C1.7)
- [ ] A "not shown / disabled / empty / count 0" check first proves the container rendered other items (C1.8)
- [ ] A save is proved by the save's own answer; persistence only by a real reload or relaunch, never by re-applying an unchanged filter or action (C1.9)
- [ ] Every BF output field a spec asserts is read from the screen after the action — never a literal `true`/`false` set because the code got that far (C1.10)

### Run Analysis (Section 7.3.1)

- [ ] Every action and check is inside a `step()` (from `@wdio/allure-reporter`) named `Step n — <manual step title>` or `Steps a–b — <titles>`, copied from the manual case (R18)
- [ ] Each Business Function result is assigned to a variable and its fields asserted; none is called inside an assertion (R19)
- [ ] A value checked in a later step is `return`ed from the step that read it
- [ ] Assertion labels start with the step (`"Step 3: …"`) and are unique within the test
- [ ] A helper that asserts receives the BF result as a parameter

### Data & Config (`audit/test-data-strategy.md`, §12.3)

- [ ] JSON scenarios have unique `id` fields matching test IDs, and a `zephyrKey` (the case's key or `null`)
- [ ] Expected messages are the app's exact text, as in the approved manual case (captured live — never assumed)
- [ ] No credentials or secrets in JSON or code (C6.1)
- [ ] Selection uses a catalog profile (`getProfile()` / `getProfileUserKey()`) — no hardcoded environment/role/app/account in `.ts`
- [ ] `{{RANDOM}}` resolved via `resolveTestData()` / `resolveRandomPlaceholders()` / `resolveNamedPlaceholders()` — no ad-hoc `.replace()` (C6.4)
- [ ] Reference data in JSON uses `@token` syntax where catalog entries exist
- [ ] No duplicate entity spellings — one canonical spelling per catalog entry

### Manifest & Reuse

- [ ] Checked `manifest.yaml` (and §5.0) for existing BFs before creating new ones, and the impact map for existing Page Object methods and locators
- [ ] New BFs have a manifest entry (added by the `TASK-BF`)
- [ ] `npx igs-validate-manifest <App>` passes (a value holding `: ` is quoted)
- [ ] Mapping table produced (step → BF) before generating test code (§5.1)
- [ ] GAP report produced for any unmet steps (§5.2)

### Discovery & Traceability

- [ ] Element Inventory Table (per platform) produced before creating new Page Objects
- [ ] Every PO selector is a named key in the `LOCATORS` map; its ID `Page.key` matches the inventory (`npx igs-impact-map --app . --affected <Page.key>` matches exactly one locator; an `// EI#` tag is optional, the same on both platforms, and unique)
- [ ] `npx igs-impact-map --app . --check-conventions --changed main` reports no new error
- [ ] If unstable locators found → REQUEST-FOR-TESTIDS output instead of code

### ESLint Compliance (Section 15)

- [ ] All type definitions use `type` keyword (NOT `interface`)
- [ ] No unused variables — unused catches prefixed with `_`
- [ ] No `any` types anywhere (C12.3)
- [ ] Optional chaining used where applicable
- [ ] Async functions use `return await`
- [ ] No duplicate imports from the same module
- [ ] Optional/default parameters placed last
- [ ] Prettier formatting (100 char width, trailing commas, 2-space indent, semicolons, double quotes)

### Resilience

- [ ] Every wait and test budget is named, never a number of milliseconds (R21)
- [ ] Result/alert detection has a platform-keyed locator (Section 7.1) and a single bounded wait (Section 10.2) — never sequential unbounded waits
- [ ] Two possible outcomes are checked with `genericIsDisplayedWithin`, not getters that throw (Section 10)
- [ ] BF `execute*` functions let errors propagate (no try/catch returning error output as a fake success)
- [ ] Locators follow the platform priority order (Section 6.3) — Android XPath-on-`@text`/
      `@content-desc` is expected where `resource-id`/accessibility id isn't set; a bare
      class+index selector is flagged, not shipped silently
- [ ] Picker / list options are selected by their exact text (`@text="Value"`, not `contains`), so
      "FA" can't match "FAF"
- [ ] Each test starts from a known app state (Section 11)
- [ ] No read of the screen behind an open modal, overlay or bottom sheet — dismiss it (or wait for it to close) first (C4.5)
- [ ] A wait after an action covers every list or value the next read uses, keyed on the applied selection (C4.6)
- [ ] A BF that reads a list waits for that list's own loading indicator (spinner, progress bar, skeleton, row loading state) to be gone first — e.g. `UICommands.genericWaitForLoaderGone(<loader>, …)` — not only for the screen title; it never settles on a toast the case does not assert (C4.7)

### Audit Compliance (`automation-review.sh` — Section 14.1)

**BLOCK rules (all must pass):**

- [ ] No `String(result.success)` assertions (C1.1)
- [ ] No tautological assertions (C1.2)
- [ ] Self-healing mode `heal` never committed — `off`, or `suggest` once approved (C1.6)
- [ ] No `catch { return false }` or `.catch(() => false)` swallowing failures (C2.1; a catch block that also throws is not
      counted). A sanctioned exception carries
      `audit-allow: C2.1 — <reason>` on the `return false` line
- [ ] No BF returning `{ success: false }` in catch blocks (C2.2)
- [ ] No selectors/actions directly in tests (C3.1)
- [ ] No `browser.pause()` / `driver.pause()` anywhere (C4.1)
- [ ] No `"password":` literals in JSON data (C6.1)
- [ ] No `console.*`/`log.*` in Page Objects (C7.1b)
- [ ] No `it.only`/`describe.only` (C12.1)

**WARN rules (should fix):**

- [ ] No `expect()` inside Page Objects (C1.5)
- [ ] No empty-string fallback for an expected value in a spec (C1.7)
- [ ] No `if (await el.isDisplayed())` conditional control flow in tests (C4.3)
- [ ] No ad-hoc `{{RANDOM}}` `.replace()` in specs (C6.4)
- [ ] No `console.*` in tests or BFs — use `log.info()` (C7.1)
- [ ] Tag casing is canonical: `@<App>` (C9.2); no redundant `@e2e` tag (C9.4)
- [ ] Size budgets: spec ≤ 300 lines, each `step()` ≤ 50 and ≤ 50 lines outside the steps, other source ≤ 400 (C10.1). A test with one step per manual step is as long as its case — never merge steps to fit
- [ ] `.igs-usage/` run data not committed — only `rates.json` (C11.4)
- [ ] `.igs-healing/` run data not committed (C11.6)
- [ ] Never log a secret's value (C11.5)
- [ ] No `any` type annotations (C12.3)
- [ ] A spec with `it()` blocks has at least one assertion (C1.3)

### Test Independence

- [ ] Each test is fully self-contained — creates its own precondition data (Section 12.1)
- [ ] No shared mutable module-level or `describe`-scope state between tests
- [ ] Entity codes/names use `{{RANDOM}}` resolved through the resolver
- [ ] Preconditions follow Section 12.2: in the environment (cite the `PRE-##` recipe), created in the test, or a manual pre-step — never created in a `before` for several tests
- [ ] Expected messages in JSON match the ACTION (create vs update vs delete), as captured

**If any item fails → fix before delivery. No exceptions.**

---

## SECTION 14.1: AUTOMATION AUDIT COMPLIANCE (`automation-review.sh`)

The pre-commit hook and CI run `audit/scripts/automation-review.sh` (`changed` at each task, `all`
in CI). BLOCK findings fail the commit and the build; WARN findings are reported. The full rules,
patterns and reasons are in `audit/CodeReviewSkill.md`; this is the summary for writing code that
passes first time. The mobile gate differs from the web one where noted.

| Rule      | Level | What it catches                                                    | Fix                                                                        |
| --------- | ----- | ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| **C1.1**  | BLOCK | `String(result.success)` — asserting a BF's own success flag       | Return actual UI values from the BF; assert those                          |
| **C1.2**  | BLOCK | A constant asserted against itself                                 | Assert BF output against the expected value                                |
| **C1.6**  | BLOCK | Self-healing mode `heal` committed                                 | Commit `off`, or `suggest` once approved; `heal` is local only             |
| **C2.1**  | BLOCK | `catch { return false }` (a WARN in the web gate)                  | Let the WebdriverIO error propagate; actions return `void`                 |
| **C2.2**  | BLOCK | A BF returning `{ success: false }` from a catch                   | Let errors propagate                                                       |
| **C3.1**  | BLOCK | `$()`, `$$()`, `.click()`, `.setValue()` … in a spec               | Move it to a Page Object; call it through a BF                             |
| **C4.1**  | BLOCK | `browser.pause()` / `driver.pause()`                               | `genericWaitForDisplayed`, `genericWaitForLoaderGone`, `browser.waitUntil` |
| **C6.1**  | BLOCK | A `"password":` literal in JSON data                               | An env-var key through the catalog (`getUserPassword`)                     |
| **C7.1b** | BLOCK | `console.*` / `log.*` in a Page Object                             | Nothing — the `UICommands` description is the PO's only logging            |
| **C12.1** | BLOCK | `it.only` / `describe.only`                                        | Remove it; select with `TC_GREP` / `TC_SPEC`                               |
| **C1.3**  | WARN  | A spec with `it()` blocks and no assertion                         | Assert through `assertCommands`                                            |
| **C1.5**  | WARN  | `expect()` in a Page Object                                        | Return the value; the test asserts                                         |
| **C1.7**  | WARN  | `?? ""` / `\|\| ""` for an expected value in a spec                | Narrow by throwing (Section 7.3)                                           |
| **C4.3**  | WARN  | `if (await …isDisplayed())` control flow in a test                 | One deterministic path per test; two outcomes → two tests                  |
| **C6.4**  | WARN  | `.replace("{{RANDOM}}", …)` in a spec                              | The shared resolver (§12.3)                                                |
| **C7.1**  | WARN  | `console.*` outside Page Objects                                   | `log.info()` from `utilities/utils/log`, sparingly                         |
| **C9.2**  | WARN  | Non-canonical tag casing                                           | The repo's canonical tags: @SampleApp @smoke @P0 @P1 @P2                       |
| **C9.4**  | WARN  | A redundant `@e2e` tag                                             | `@smoke` only                                                              |
| **C10.1** | WARN  | A file over its size budget (spec > 300 lines, other source > 400); in review also a `step()` over 50 lines | Split it; move repeated test bodies into a helper — never merge manual steps to fit |
| **C11.4** | WARN  | `.igs-usage/` run data tracked                                   | Keep it gitignored; only `rates.json` belongs in git                       |
| **C11.5** | WARN  | A secret's value in a log call                                     | Log that the step happened, never the value                                |
| **C11.6** | WARN  | `.igs-healing/` run data tracked                                 | Gitignore it; it holds screen text and screenshots                         |
| **C12.3** | WARN  | An `any` type annotation                                           | A specific type or `Record<string, unknown>`                               |

**Not run by the script here:** C4.2 (network-idle style waits), C5.5 (session files — no session
mechanism is chosen, `audit/AuthHandling.md`) and C10.3 (order-dependence) are disabled pending a
team decision; **C8.1** is review-only (XPath is this framework's normal Android strategy — review
flags a bare class+index selector). Checked in review (`igs-review-test-scripts`, `igs-pr-review`):
C1.3's meaning, C1.8 vacuous absence checks, C1.9 saves proved by a re-read, C1.10 constant BF
output fields, C2.4 masked failures, C4.5 reads behind a modal / overlay / bottom sheet, C4.6 waits
that miss a list the next read uses, C4.7 a list read before its loading indicator is gone or a
settle on a toast, C6.2/C6.3 catalog references, C10.2 one `step()` per manual step, C10.4 test cohesion.

---

## SECTION 15: ESLINT COMPLIANCE — CODE GENERATION RULES

These rules are framework-agnostic TypeScript hygiene, plus one WDIO-specific addition (15.8).
They are the shared `@igs/mobile-tooling/eslint` `webdriverio` preset's settings
(`npx eslint --print-config <file>` shows the resolved config): 15.1's rules at `error` severity
except `import-x/no-duplicates` (`warn`); `import-x/no-cycle` is **off** (15.2); 15.3 is the
shared Prettier config. A repo that overrides one in its own `eslint.config.mjs` says so in
`tech-stack.md`.

### 15.1 TypeScript Rules

| Rule                                  | Requirement                                 | Example                           |
| ------------------------------------- | ------------------------------------------- | --------------------------------- |
| `consistent-type-definitions: "type"` | Use `type` instead of `interface`           | `export type MyInput = { ... }`   |
| `no-unused-vars`                      | All variables used, unused prefixed `_`     | `catch (_error) { }`              |
| `no-explicit-any`                     | Never use `any`                             | `input: string` not `input: any`  |
| `prefer-optional-chain`               | Use `?.` instead of `&&` chains             | `result?.data?.items`             |
| `return-await`                        | Always `return await` in async functions    | `return await doSomething()`      |
| `default-param-last`                  | Optional/default params come after required | `fn(name: string, force = false)` |
| `no-require-imports`                  | Use ES module `import` syntax               | `import x from 'y'`               |

### 15.2 Import Rules

| Rule                     | Requirement                                                         | Example                                 |
| ------------------------ | ------------------------------------------------------------------- | --------------------------------------- |
| `import-x/no-duplicates` | Merge imports from same module                                      | `import { A, B } from 'mod'`            |
| `import-x/no-cycle`      | **Off** in the shared preset — keep imports one-directional anyway  | Test → BF → PO → Utilities (R1; review) |

### 15.3 Formatting Rules (Prettier)

The shared Prettier config (`@igs/mobile-tooling/prettier`, decision A2): strings use
**double quotes** (Prettier's default; `singleQuote` is not set).

| Setting         | Value  | Meaning                                        |
| --------------- | ------ | ---------------------------------------------- |
| `printWidth`    | 100    | Lines wrap at 100 characters                   |
| `trailingComma` | "all"  | Trailing commas everywhere (cleaner git diffs) |
| `tabWidth`      | 2      | 2-space indentation                            |
| `semi`          | true   | Always add semicolons                          |
| `endOfLine`     | "auto" | Don't enforce LF vs CRLF                       |

### 15.4 Type Definition Pattern (CORRECT)

```typescript
// ✅ CORRECT
export type ExampleDatabaseContactCreationInput = {
  contact: { email: string; firstName: string; lastName: string };
  expect?: { successMessage?: string };
  screenshotName?: string;
  screenshotZoomLevel?: number;
};

export type ExampleDatabaseContactCreationOutput = {
  contactCreated: boolean;
  successMessage: string;
  timestamp: string;
  errorMessage?: string;
  screenshotCaptured: boolean;
};
```

```typescript
// ❌ WRONG — 'interface' keyword
export interface ExampleDatabaseContactCreationInput {
  contact: { email: string; firstName: string };
}
```

### 15.5–15.7 Unused Vars / Optional Chaining / Return Await

Standard TypeScript hygiene, unaffected by framework choice:

- **Unused vars/params:** none — `tsconfig.json` already enforces this (`noUnusedLocals`,
  `noUnusedParameters`).
- **Optional chaining:** prefer `?.`/`??` over manual `&&`-chains for null/undefined checks.
- **Return-await:** always `return await` a returned promise, in or out of a `try`/`catch` — the
  shared preset sets `@typescript-eslint/return-await: ['error', 'always']`, not the
  in-try-catch-only variant (that option would silently pass a bare `return promise` outside a
  try/catch; the preset does not allow that).

### 15.8 WDIO-Specific: No `browser.pause()`

```typescript
// ❌ WRONG — hard sleep, unreliable (audit C4.1 BLOCK; no ESLint rule catches it)
await browser.pause(3000);

// ✅ CORRECT — element-based wait, through UICommands (in a Page Object)
await UICommands.genericWaitForDisplayed(this.saveButton, waitTimeout("standard"), "Wait for Save");
```

`waitForClickable()` works only in web views: on a native screen WDIO throws "The
`waitForClickable` command is only available for desktop and mobile browsers". On native screens
wait for the element to be displayed (or `browser.waitUntil` on a specific state, e.g. a spinner
gone).

### 15.9 Quick Reference — Most Common Violations to Avoid

| #   | Rule                          | Fix                                                                                          |
| --- | ----------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | `no-unused-vars`              | Remove variable or prefix with `_`                                                           |
| 2   | `no-explicit-any`             | Replace `any` with proper type                                                               |
| 3   | `consistent-type-definitions` | `interface` → `type`                                                                         |
| 4   | `prefer-optional-chain`       | `a && a.b` → `a?.b`                                                                          |
| 5   | `return-await`                | Add `await` to returned promises                                                             |
| 6   | `no-duplicates`               | Merge imports from same module                                                               |
| 7   | `default-param-last`          | Move optional params to end                                                                  |
| 8   | No hard sleeps                | `browser.pause()` → `waitForDisplayed()`/`waitUntil()` (`waitForClickable()` web views only) |

---

## APPENDIX A: COMMON MISTAKES TO AVOID (WDIO-Specific Additions)

| Mistake                                                       | Why It's Wrong                                               | Fix                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `browser.pause(3000)`                                         | Hard sleep, unreliable, flaky under load                     | `waitForDisplayed()` on a specific element (`waitForClickable()` only in web views) |
| Caching `$()` result in a constructor field                   | Stale-element errors after SPA re-render                     | Use `get` accessor methods that re-query lazily                                     |
| One locator string shared for Android and iOS                 | The two platforms' accessibility ids/XPath rarely match      | Platform-keyed `LOCATORS` map, resolved once via `getPlatform()` (Section 7.1)      |
| `it.only(...)` left in code                                   | Skips all other tests in CI (C12.1 BLOCK)                    | Remove `.only`, use `TC_GREP` / `TC_SPEC` for local filtering                       |
| Tag only in a comment, not the `it()` title                   | `TC_GREP` and the audit's tag checks can't see it            | Put the canonical tag at the end of the title string                                |
| `console.log('✅ Done')` in Page Object                       | No Allure evidence, violates logging rule                    | Remove — `UICommands` `customDescription` is the only PO logging                    |
| Threading a `page` object through every function              | Not how WDIO works — `browser`/`$`/`$$` are ambient globals  | Drop the parameter; call `$()`/`browser` directly                                   |
| Sequential `waitForDisplayed(10s)` then unbounded `getText()` | Cascading timeout hangs                                      | Single bounded `waitForDisplayed()` then immediate `getText()`                      |
| `import … from "utilities/web/uiCommands"` (bare path)        | Doesn't compile — no `baseUrl` / `paths` here (R5)           | The relative path, e.g. `"../../../../utilities/web/uiCommands"`                    |
| Credentials imported from a JSON file                         | A secret in the repo (R9, C6.1)                              | `getUserCredential` / `getUserPassword` / `getUserPin` with a profile's user key    |
| Expected toast text typed from memory ("Success…")            | The format is an app fact (`app-knowledge.md` §5.2)          | The exact text captured live, as in the approved manual case                        |
| `Promise.all` over getters that wait and throw                | One outcome's timeout rejects the whole check                | `genericIsDisplayedWithin` per outcome, then read the one shown (Section 10)        |
| A BF call or assertion outside any `step()`                   | The run report can't name the manual step (`NO_MANUAL_STEP`) | Wrap it in `step("Step n — …")` / `"Steps a–b — …"` (R18)                           |
| `assertToBe((await executeX()).field, …)`                     | The run report can't name the BF (`NO_BF_CONTEXT`)           | `const out = await executeX();` then assert `out.field` (R19)                       |
| Two checks with the same label in one test                    | Failures group wrongly in the run report                     | Unique labels that start with the step: `"Step 2: list renamed"`                    |
| Test title without `[<MTC-ID>]:`                              | Impact map convention error; run report `NO_MTC_ID`          | `"[PROJ-12-TC05]: <manual case title> @<App>"` (R20)                       |
| `"[PROJ-12-TC05]: … [T1234] @<App>"` (key after the MTC-ID) | The Zephyr reporter reads the key only from the first brackets: no result reaches the case | `"[T1234] [PROJ-12-TC05]: <manual case title> @<App>"` (R20) |
| A `before` that creates data for several tests                | Order-dependent tests (Section 12.1)                         | Each test creates its own data in its first `step()`s (Section 12.2)                |
| Reading the screen while a modal, overlay or bottom sheet is open | The element under it may be covered, not in the accessibility tree, or report stale state: the read hangs, fails or reads the wrong value | Dismiss it (or wait for it to close) first, then read (C4.5) |
| After applying a filter or selection, waiting for one list, then reading another | The other list may still show the previous selection's data — a stale read that can pass | Wait for **every** list or value the next read uses, keyed on the applied selection (e.g. a row or header that only the new selection shows), not one list or a "stable" read (C4.6) |
| Asserting "X is not shown" / "disabled" / "count is 0" on a list read once | An empty or unrendered list passes vacuously | First prove the container rendered other items (a known item is shown, or the count is > 0), then assert the absence (C1.8) |
| Proving a save by re-applying the unchanged filter or action and re-reading | Re-applying an unchanged filter or action may not refetch: the "re-read" is the same screen, so a rejected save still passes | Assert the save's own answer (a field the save writes, its confirmation message); prove persistence only by a real reload or app relaunch (C1.9) |
| `return { dialogClosed: true, … }` after waiting for the dialog to close | Always true when reached: the spec's check on it is a tautology | Read the screen: `dialogClosed: !(await ExamplePage.isDialogDisplayed())`; a literal only on a branch decided by a real read (C1.10) |
| Settling on a toast the case does not assert, or only on the screen title, before reading a list | The toast may already be gone (a hang or a timeout), and the title shows before the rows load (a stale or empty read) | Wait for the durable change: the dialog closed, the row's new state, the list's loading indicator gone (`genericWaitForLoaderGone`) (C4.7) |

---

## APPENDIX B: DYNAMIC DATA GENERATION

**Prefer placeholders in JSON** — `"code": "GRD{{RANDOM}}"`, `"email": "aut{{RANDOM}}{{EMAIL_DOMAIN}}"` —
resolved by `resolveTestData()` (§12.3): every value then lives in the scenario, and one suffix is
shared by the whole scenario. `{{EMAIL_DOMAIN}}` is the catalog's domain
(`utilities/config/testEnvironment.ts`).

When a value must be generated in code (a helper that builds data), use the generators in
`@igs/mobile-core/generateAndStore` through the shim `utilities/web/generateAndStore.ts`
(a re-export like `utilities/utils/PlatformHelper.ts`, added when first needed):

```typescript
// apps/<App>/test/specs/<feature>/<helper>.ts
import {
  generateEmail,
  generateOnlyAlphanumeric,
} from "../../../../../utilities/web/generateAndStore";

const code = await generateOnlyAlphanumeric("studyCode", 3); // e.g. "7X2"
const email = await generateEmail("contactEmail"); // a unique address; see the package for options
```

---

## APPENDIX C: QUICK REFERENCE — IMPORT MAP

**Targets, not import strings:** imports are relative (R5) — `<App>/businessFunction/*` means
`../../businessFunction/…` (or deeper) from the importing file. `utilities/utils/log` and
`utilities/web/generateAndStore` are shims added when first needed; every other `utilities/` file
below exists.

| In a...               | You CAN import                                                                                                                                                                                                                                           | You CANNOT import                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Test**              | `<App>/businessFunction/*`, `<App>/data/*`, `utilities/web/assertCommands`, `utilities/config/resolveTestData`, `utilities/utils/AppHelper`, `utilities/web/generateAndStore`, `utilities/utils/log`, `step` from `@wdio/allure-reporter`, Mocha globals | Page Objects, `WebdriverIO.Element`, `UICommands`, `$()`/`$$()`                           |
| **Business Function** | `<App>/pageObjects/*`, `utilities/utils/log`, `captureGenericScreenshot` from `utilities/web/uiCommands` (§8.1), other BFs from same or cross-app                                                                                                        | `UICommands`, `$()`/`$$()`, `assertCommands`, direct element commands, `console.*`        |
| **Page Object**       | `UICommands` from `utilities/web/uiCommands`, `getPlatform` from `utilities/utils/PlatformHelper`, `$()`/`$$()`/`browser` (ambient)                                                                                                                      | Other Page Objects (avoid), BFs, test files, `console.*`, `utilities/utils/log`, `expect` |


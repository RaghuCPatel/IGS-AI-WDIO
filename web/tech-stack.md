# tech-stack.md — IGS Web Test Automation (WebdriverIO)

**The single binding reference for the web project (`web/`).** Skills, templates, and the two-strike protocol resolve here instead of hard-coding a command, path, or tier. Derived from `web/framework.config.json`, `web/tsconfig.json`, `web/config/wdio.conf.ts`, `web/eslint.config.mjs`, `web/utilities/config/*`, the rendered audit gate and the shared packages in `../packages/`. Checked against the repo on 2026-12-08.

**Workspace kind: `TEST-AUTO`** — we build the automated suite that exercises the IGS web product; we do not build the product. This compresses the risk profile (a defective test causes a false pass or a flaky fail, not a shipped production defect), which is why the default model tier is low (§6).

**Where it lives.** `web/` is a second test project inside the `igs-test-automation-mobile` git repo, beside the mobile project at the repo root. It shares the repo's `node_modules/`, the framework packages in `packages/` and the git history, and has its own kit render (`platform: "web"`), config, utilities, apps and audit gate. **Every path below is relative to `web/`, and every command runs from `web/`** (open `web/` as the workspace folder, or `cd web` first).

> Values marked **⚠ confirm** are best-inference and need a one-line owner decision.

---

## 1. Identity

| Key                | Value                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<PROJECT>`        | IGS Web Test Automation (WebdriverIO)                                                                                                                                      |
| `<PROJECT_SHORT>`  | IGS                                                                                                                                                                        |
| `<WORKSPACE_KIND>` | `TEST-AUTO`                                                                                                                                                                |
| `<REPO_ROOT>`      | the `web/` folder of the clone — every path in this file and the web skills is relative to it                                                                              |
| `<DEFAULT_BRANCH>` | `main` — local repo, no remote yet (root STATUS.md N3)                                                                                                                     |
| `<GIT_POLICY>`     | **PR-only.** Executors/closer commit to a feature branch and open a PR; **no direct push to `<DEFAULT_BRANCH>`**. Branch: `story/<STORY-ID>-<slug>` (`AGENTS.md` → Git)    |
| `<PACKAGES>`       | `../packages/*` (shared with the mobile project; changed under `../packages/AGENTS.md`) and the placeholder app `apps/SampleWebApp/` — replace it with the product web app |

**Story / Task IDs and feature batches:** as in the mobile project — the story's Jira key names the story folder, branch, commits and case IDs (`PROJ-12-TC01`); tasks are named by layer (`TASK-PO`, `TASK-BF`, `TASK-DATA`, `TASK-SPEC`); test cases imported without a story form a feature batch `FEAT-<n>`. **Never reuse `T-##`/`T####`** — that space belongs to Zephyr test-case IDs.

---

## 2. Commands — the verification loop

| Placeholder          | Command (run from `web/`)                                                                                  | Notes                                                                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<INSTALL_CMD>`      | `npm ci` **at the repo root**                                                                              | One install for both projects (npm workspaces); the root `prepare` builds `packages/` and installs the husky hooks                                                                                 |
| `<TYPECHECK_CMD>`    | `npx tsc --noEmit`                                                                                         | This folder's `tsconfig.json` (web types only: no Appium)                                                                                                                                          |
| `<LINT_CMD>`         | `npx eslint .`                                                                                             | `web/eslint.config.mjs` (the repo's shared preset, type information from this folder). The root config ignores `web/`                                                                              |
| `<LINT_GATE_CMD>`    | `npx eslint --max-warnings 0 .`                                                                            | The zero-tolerance gate                                                                                                                                                                            |
| `<FORMAT_CMD>`       | `npx prettier --write`                                                                                     | The repo's Prettier config; kit-owned files are in the root `.prettierignore`                                                                                                                      |
| `<REPO_CHECKS_CMD>`  | `npm --prefix .. run check:waits`                                                                          | Named waits only, in `web/` and the mobile project. Also in the pre-commit hook and `ci.yml` (as part of `check:repo`)                                                                             |
| `<STRUCT_GATE_CMD>`  | `bash audit/scripts/automation-review.sh changed`                                                          | **The structural policy gate** (C1–C13), web render: lists changed files relative to `web/` (kit 0.33.0), so it reviews only this project; includes the web C8.1 WARN scan. `all` for a full sweep |
| `<IMPACT_MAP_CMD>`   | `npx igs-impact-map --app . --check-conventions`                                                           | At every task's acceptance: `npx igs-impact-map --app . --check-conventions --changed main` (no new error on a line you added or changed). It reads the flat `LOCATORS` maps                       |
| `<RUN_ANALYSIS_CMD>` | `npx igs-analyze-run --app <App>`                                                                          | Reads `allure-results/` (under `web/`), writes `reports/<App>-run-analysis.md` + `.json` (gitignored)                                                                                              |
| `<UNIT_TEST_CMD>`    | `npm run test:packages` **at the repo root**                                                               | The shared packages' tests. The web project itself is end-to-end only                                                                                                                              |
| `<INTEG_TEST_CMD>`   | `n/a`                                                                                                      | No separate integration layer                                                                                                                                                                      |
| `<E2E_TEST_CMD>`     | `npx wdio run ./config/wdio.conf.ts --spec "apps/<App>/test/specs/**/*.spec.ts" --mochaOpts.grep "@<App>"` | Select by `--spec` (or `TC_SPEC`) and filter by the R8 title tag. From the repo root: `npm run web:test -- <same args>`                                                                            |
| `<SMOKE_CMD>`        | `TC_GREP="@smoke" npx wdio run ./config/wdio.conf.ts`                                                      | ⚠ confirm: no `test-suites.json` for web yet                                                                                                                                                       |
| `<BUILD_CMD>`        | `npm run build:packages` **at the repo root**                                                              | After changing a shared package                                                                                                                                                                    |
| `<COVERAGE_CMD>`     | `n/a`                                                                                                      | Not collected                                                                                                                                                                                      |
| `<START_STACK_CMD>`  | `n/a`                                                                                                      | The web app is hosted; `QA_BASE_URL` in `.env` points at it. Nothing local to start                                                                                                                |

**Environment dependency (ENVIRONMENT failure class).** E2E runs need a desktop browser (Chrome by default; WebdriverIO finds or downloads it and its driver — a locked-down machine may block the download), the test environment reachable at the base URL, and test users from `.env` (`.env.example` lists the keys). `TEST_ENV` selects the catalog entry (`utilities/config/testEnvironment.ts`, only `qa` today). The executor **sandbox cannot drive a live browser** — a live run is an **operator/CI gate**, never executor acceptance, and any live-app/auth/network failure is class **ENVIRONMENT → human, no strike**.

**Error-count patterns** (delta rule): `<TYPECHECK_ERR_PAT>` = `error TS`; `<LINT_ERR_PAT>` = `(error\|warning)` on eslint stylish output lines.

### Runner configuration (this project's values)

The shared master prompt (`WebdriverIO_Automation_Master_Prompt.md`, kit-owned) §13 explains these settings; this table holds the values.

| Setting               | Value                                                                                                                                                                       | Where                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| App under test        | `SampleWebApp` (`apps/SampleWebApp/`, tag `@SampleWebApp`) — a placeholder; locators not grounded                                                                           | `apps/SampleWebApp/`                          |
| Base URL              | `QA_BASE_URL` (`.env`) for `TEST_ENV=qa`; the catalog names the env var per environment                                                                                     | `utilities/config/testEnvironment.ts`, `.env` |
| Browser reset         | `resetBrowserState()` — `browser.reloadSession()`, then the start page                                                                                                      | `utilities/utils/BrowserHelper.ts`            |
| Spec glob             | `apps/**/test/specs/**/*.spec.ts`; no `suites`                                                                                                                              | `config/wdio.conf.ts`                         |
| Timeouts              | `test: 120000`, `waitfor: 10000`, `pageLoad: 30000`                                                                                                                         | `config/wdio.conf.ts`                         |
| Window                | `1440 × 900`, headed and headless                                                                                                                                           | `config/wdio.conf.ts`                         |
| Browsers              | `BROWSER=chrome` (default) / `edge` / `firefox` / a list; `HEADLESS` (default: headless only under `CI`); `WORKERS` (default 1)                                             | env, read by `createWebWdioConfig`            |
| Cloud / grid          | none yet — `EXECUTION_ENV=cloud` fails (§9 W3)                                                                                                                              | —                                             |
| Self-healing          | not used: it heals native screens only (`@igs/mobile-wdio` 0.11.0)                                                                                                          | —                                             |
| Path aliases          | none — relative imports (master prompt R5)                                                                                                                                  | `tsconfig.json`                               |
| Runs (from repo root) | `npm run web:test` · `npm run web:test:headless` · `npm run web:test:zephyr` · `npm run web:typecheck` · `npm run web:lint` · `npm run web:review` · `npm run web:sync-kit` | `../package.json`                             |
| Catalog               | `utilities/config/testEnvironment.ts`: login and password env-var keys, one profile (`validUser`, one user key); roles empty until confirmed                                | `utilities/config/testEnvironment.ts`, `.env` |

---

## 3. Trust boundaries — what a cheap model must not edit unsupervised

| Boundary                                                                                                                                                                                           | Tier 1 (frontier) | Tier 2 + review | Tier 3 (routine) |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------: | :-------------: | :--------------: |
| Data/env catalog + resolver — `utilities/config/testEnvironment.ts`, `utilities/config/resolveTestData.ts` (engine: `../packages/core/src/resolveTestData.ts`)                                     |        ✅         |                 |                  |
| Shared assertion + command machinery — `utilities/web/assertCommands.ts`, `utilities/web/uiCommands.ts`, `utilities/utils/BrowserHelper.ts`                                                        |        ✅         |                 |                  |
| Auth / session — **⚠ confirm the mechanism.** Today every test signs in after `resetBrowserState()`; any file that would save a signed-in session (cookies / storage state) is this boundary (R16) |        ✅         |                 |                  |
| The enforcement floor — `audit/scripts/automation-review.sh`, `eslint.config.mjs`, `config/wdio.conf.ts`, `tsconfig.json`, `framework.config.json`                                                 |        ✅         |                 |                  |
| The shared framework — `../packages/**` (used by the mobile project too)                                                                                                                           |        ✅         |                 |                  |
| Shared / reused Business Functions and Page Objects (imported by >1 app or feature)                                                                                                                |                   |       ✅        |                  |
| Credential access — any use of `getUserCredential(...)` / new env-var keys                                                                                                                         |                   |       ✅        |                  |
| Per-feature Page Objects & Business Functions (single feature)                                                                                                                                     |                   |                 |        ✅        |
| `apps/*/data/**` JSON scenario data · `apps/*/test/specs/**/*.spec.ts` individual specs · `apps/*/manifest.yaml` patches                                                                           |                   |                 |        ✅        |

---

## 4. Immutable / append-only data

| Placeholder               | Value                                                                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<IMMUTABLE_ENTITIES>`    | **Zephyr test-case records** — never edited directly; the Manual Test artifact (`<TEST_ARTIFACTS_DIR>`) is the source of truth, synced by `igs-push-to-zephyr` (upsert by `zephyrKey`). **Allure results**: append-only per run |
| `<IMMUTABLE_ENFORCED_BY>` | Convention + the `igs-push-to-zephyr` upsert + the PR gate                                                                                                                                                                      |

---

## 5. Wrapper scripts

| Need                                         | Wrapper                    | Status                             |
| -------------------------------------------- | -------------------------- | ---------------------------------- |
| Delta baseline before/after (typecheck/lint) | `./scripts/delta-check.sh` | ✅ rendered by the kit into `web/` |

---

## 6. Model tiers — capability classes, Tier 3 default, escalate on evidence

As in the mobile project's `tech-stack.md` §6: **Tier 1** frontier (Claude Opus-class) only for §3 boundaries with a named reason; **Tier 2** workhorse (Claude Sonnet-class) for planning, review, multi-file work and healing; **Tier 3** utility (Claude Haiku-class) is the default for authoring from a decision-complete task. Escalate one tier only when a Tier-3 attempt fails (the CAPABILITY strike). The **Tier Guard** applies per skill: a stronger model than the skill's sanctioned tier stops, asks the operator, and records the override as a deviation.

---

## 7. IDE / harness

| Placeholder          | Value                                                                                                                                                                                                                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<WORKSPACE_ROOT>`   | `web/` — open this folder (or start Claude Code in it), so its `CLAUDE.md`, `AGENTS.md` and skills apply                                                                                                                                                                                            |
| `<TOOL>`             | Claude Code (`web/.claude/skills/`, `web/CLAUDE.md`) and GitHub Copilot (`web/.github/skills/`) — the same skills, rendered by `npx sync-kit` with `platform: "web"`                                                                                                                                |
| `<AGENT_CONFIG_DIR>` | `.github/`                                                                                                                                                                                                                                                                                          |
| `<SKILLS_DIR>`       | **`.github/skills/`** and **`.claude/skills/`** under `web/` — written by `npx sync-kit` (run in `web/`) from `../packages/process-kit/kit/skills/`; never hand-edited (`npx sync-kit --check` catches drift)                                                                                       |
| MCP                  | **Not configured for web yet** (§9 W4). Without it: a throwaway WDIO session (`npx wdio run ./config/wdio.conf.ts --spec <scratch-spec>`), the REPL (`npx wdio repl chrome`) or the browser's DevTools. Sending app pages to an AI model needs the same approval as the mobile project (its §9 #19) |

---

## 8. Paths

| What                   | Path                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Binding process rules  | `AGENTS.md` (kit-rendered) — points at `WebdriverIO_Automation_Master_Prompt.md` for the product standard             |
| Task/format rules      | `TASK-FORMAT.md`                                                                                                      |
| Templates              | `templates/` (kit-rendered)                                                                                           |
| `<TEST_ARTIFACTS_DIR>` | `apps/<App>/test-artifacts/<STORY-ID>/` (feature batches: `FEAT-<n>/`); runtime JSON data stays in `apps/<App>/data/` |
| Process KB             | `kb/` — points to the repo's shared `../kb/`                                                                          |
| Skills                 | `<SKILLS_DIR>`                                                                                                        |
| Metrics                | `<TEST_ARTIFACTS_DIR>/metrics.jsonl`                                                                                  |

---

## 9. Open items — web project

| #   | Pri | Detail                      | Current value                                                       | Resolve by                                                                 |
| --- | --- | --------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| W1  | 🔴  | The product web app         | `apps/SampleWebApp/` placeholder; locators not grounded             | Name the app, set `QA_BASE_URL`, rename the folder and tag                 |
| W2  | 🟡  | Sign-in for unattended runs | unconfirmed whether the web login uses SSO or MFA                   | Confirm test users sign in without a human step                            |
| W3  | 🟢  | Browser grid / cloud        | local browsers only (`EXECUTION_ENV=cloud` fails)                   | Pick BrowserStack Automate, Selenium Grid or none                          |
| W4  | 🟢  | WebdriverIO MCP for web     | not configured                                                      | Add a `web/.mcp.json` once sending pages to an AI model is approved        |
| W5  | 🟢  | CI for the web project      | none (the root `ci.yml` checks the mobile project only)             | Add a web job: `cd web && tsc`, eslint, the audit gate, `sync-kit --check` |
| W6  | 🟢  | Self-healing on web         | not available (native screens only)                                 | A DOM healer in `@igs/mobile-wdio`, if wanted                              |
| W7  | 🟢  | Package names               | the shared packages are named `@igs/mobile-*` but now serve web too | Rename to `@igs/wdio-*` (a breaking change: major / 0.x minor)             |

---

## 10. Current test scope — all priorities

**No scope limit yet:** Part 1 writes test cases for **every priority** (P0–P3), and issues block as usual. Every Part 1 skill reads this section.

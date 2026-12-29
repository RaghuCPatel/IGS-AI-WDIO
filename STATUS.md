# STATUS — igs-test-automation-mobile

The hand-over file: what is done, what is next, the open decisions. Update it with every change.

_Last updated: 2026-12-29_

**2026-12-29:** brought up to mobile-common `a156fff` and capture-mobile `ba78ca6` (CHANGELOG.md).
The next port starts from those two commits. Static checks and package tests pass; no device,
browser or Device Farm run. Also tooling 0.21.2: a failed `igs-fetch-test-cases` lets Node end by
itself. Branch `feat/mobile-common-update` on `RaghuCPatel/IGS-AI-WDIO`; CI result not checked yet.
On this machine (Node 24.16) WebdriverIO's chromedriver unpack stops partway, so the 6 run-analysis
tests in `packages/wdio` need `CHROMEDRIVER_PATH` set to a driver unzipped by hand (K6 again).
Same day, kit 0.38.0 and wdio 0.17.3: skills, master prompt and audit brought in line with the new
code, as in the Playwright repo (CHANGELOG.md); `npm run check:repo` now also runs at commit.

## State

- **Created 2026-11-20** as one local repo (no remote) for a new IGS mobile product: the shared
  WebdriverIO framework (`packages/`: core 0.16.0, wdio 0.10.0, tooling 0.18.2, kit 0.32.0) and the
  test project (config, utilities, scripts, audit gate, templates, skills) in one npm-workspaces
  repo. Fresh git history.
- **Kit 0.23.0 (2026-11-20):** four process rules (see CHANGELOG.md); text only, kit re-rendered.
- **Automate from test cases, no story (2026-11-20; kit 0.24.0, tooling 0.12.0, core 0.14.0,
  wdio 0.9.4):** new skill `igs-import-test-cases` — one case or a feature's worth, from Zephyr, a
  Jira issue, a file or pasted text → 5 C's check per case → the same artifacts in a feature batch
  `apps/<App>/test-artifacts/FEAT-<n>/` → review → approve → (optional) Zephyr push → Part 2. The
  story flow is unchanged. Zephyr cases are fetched read-only with `npx igs-fetch-test-cases`.
  Not yet tried on real cases (no Zephyr project set — N4).
- **`app-behaviour.md` (2026-11-20; kit 0.25.0, tooling 0.13.0):** how the app behaves now has its
  own file, owned by the Product Owners (`apps/<App>/app-behaviour.md`); `app-knowledge.md` is the
  testers' file. Ported from the mobile framework; see CHANGELOG.md. Kit 0.26.0: the 5 C's check
  (story and imported cases) reads `app-behaviour.md` before raising an issue.
- **Scoped suite sync, worktree usage import, blank-stamp notes (2026-11-21; tooling 0.14.0, core 0.15.0,
  wdio 0.9.5, kit 0.27.0):** `igs-test-suites sync --story <KEY,…>` / `--keys` / `--dry-run`,
  `igs-usage … --worktrees`, planner notes for blank metrics stamps (WARN only at close). Ported from
  the mobile framework (its U30, web B45); see CHANGELOG.md. The ESLint `playwright.local` ignore and
  the API skills are not ported (not applicable here).
- **Manifest YAML check, step budget, attempts (2026-11-23; kit 0.28.0, tooling 0.15.0):**
  `igs-sync-manifest` warns on a manifest that is not valid YAML (`--strict` fails on it), and
  `igs-validate-manifest` joins the `TASK-BF` acceptance and the close gates; C10.1 counts each
  `step()` body; new manual audit rows C1.10 (no constant in an asserted BF output) and C4.7 (wait
  for the list's loader, not a toast); unique attempt numbers in `metrics.jsonl`; acceptance lines
  read only Touches files. Also fixes the wrong kit version ("0.34.0") in `igs-close-story` §7.
  Ported from the mobile framework (its U31, web B46); see CHANGELOG.md.
- **Eight rule promotions (2026-11-24; kit 0.29.0):** key-complete data/spec contracts, a Spec line per
  pinned member, bounded Page Object reads, probe `unobserved` steps, single-launch check, pinned
  detached worktree for live gates, discovery step 1a, executor hygiene. Text only, forward-only.
  Ported from the mobile framework (its U32, kit 0.28.0, web B47); see CHANGELOG.md.
- **Seven rule promotions (2026-11-25; kit 0.30.0, tooling 0.16.0):** exact generated counts, counts
  relative to the starting HEAD, shared users in the story gate, Prettier before the first stamp,
  annotations read from Allure results, close against `origin/<default>`, close checks the suites
  diff; `igs-test-suites sync --story` edits in place (no re-sort). Ported from the mobile framework
  (its U33, kit 0.29.0, tooling 0.15.0, web B49); see CHANGELOG.md.
- **Zephyr push text helpers (2026-11-25; kit 0.31.0, tooling 0.17.0):** `@igs/mobile-tooling/zephyr-text`
  (`markdownToZephyrHtml`, `stripInternalNotes`, ...) and `igs-push-to-zephyr` §2 "Text sent to
  Zephyr: HTML, no internal notes". Forward-only, no gate. Ported from the mobile framework (its
  U34, kit 0.30.0, tooling 0.16.0, web B50); that PR was not merged at the time, so a small re-sync
  may be needed if it changes. See CHANGELOG.md.
- **Timestamped screenshots and a global screenshot switch (2026-11-30; core 0.16.0, wdio 0.10.0,
  tooling 0.18.1, kit unchanged):** every screenshot (UICommands, assertions, `ScreenshotManager`,
  the failure hook) gets a dark strip below it with the local + UTC date-time
  (`@igs/mobile-core/screenshotStamp`, `stampPng`); `configureScreenshots({ screenshots,
screenshotTimestamp })` and `UI_SCREENSHOTS=false` skip success screenshots, failure screenshots
  are always taken. Ported from the mobile framework (its U36: core 0.15.0, wdio 0.10.0, tooling
  0.17.1; web B52). See CHANGELOG.md.
- **zephyr-text types (2026-11-27; tooling 0.18.0, kit unchanged):** `@igs/mobile-tooling/zephyr-text`
  now ships `scripts/lib/zephyrText.d.ts` (`exports` in the `types` / `default` form plus
  `typesVersions`), so `tsc` needs no local stub; type test `test/zephyr-text.types.test.mjs`. Ported
  from the mobile framework (its U35, tooling 0.17.0, web B51). See CHANGELOG.md.
- **Confirmed by name, two PR merges per story, the run digest's real error, Node 20 tests
  (2026-12-03; kit 0.32.0, tooling 0.18.2):** a `confirmed` entry needs only the PO's or SQA's
  name, and an operator who is the PO or SQA confirms their own answer; a story has two merges
  (PR 1 before the Zephyr push, PR 2 after the live run and close); `igs-analyze-run` reports the
  error that ended the test; package tests run on Node 20 (`tools/run-node-tests.mjs`); the
  run-analysis fixture runs without xvfb. Ported from the mobile framework (its U37, U38, U39).
  See CHANGELOG.md.
- **Web apps on WebdriverIO (2026-12-08; wdio 0.11.0, kit 0.33.0; branch `igs/wdio-web`):** the
  kit renders for `platform: "web"` and the `web/` folder is a second test project (desktop
  browser, no Appium) with the same skills, layers and gates. Placeholder app
  `web/apps/SampleWebApp/` (locators not grounded). Its open items are `web/tech-stack.md` §9
  W1–W7 (the real app and base URL first). Work on it from `web/` (`web/CLAUDE.md`). The audit
  gate now reviews the folder it lives in (fix for a project in a subfolder). See CHANGELOG.md.
- **Naming:** packages are `@igs/mobile-*`, CLIs and skills are `igs-*`, env vars `IGS_*`, local
  data folders `.igs-usage/` and `.igs-healing/`.
- **App:** only the placeholder `apps/SampleApp/` — one sign-in page object, business function,
  data file and spec (`SAMPLE-1-TC01`) showing the pattern. Its locators are **not grounded**.
- **Catalog:** `utilities/config/testEnvironment.ts` holds the `qa` environment with the default
  `validUser` account keys only; roles and environment names are empty on purpose.
- **Self-healing:** `off` (approval for this product is open — tech-stack.md §9 #19).

### Checks run on 2026-11-23 (Windows, Node 24)

| Check                                         | Result                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------ |
| `npm run build:packages`                      | ✅                                                                       |
| `npm run typecheck:packages`                  | ✅                                                                       |
| `npx tsc --noEmit` (app vs built packages)    | ✅                                                                       |
| `npm run lint`                                | ✅ 0 problems                                                            |
| `npx prettier --check .`                      | ✅                                                                       |
| `npx sync-kit --check`                        | ✅ 46/46                                                                 |
| `bash audit/scripts/automation-review.sh all` | ✅ PASS                                                                  |
| `npm run impact-map:check`                    | ✅ 0 errors, 1 warning (the unfilled `app-knowledge.md` template)        |
| `npx igs-validate-manifest SampleApp`         | ✅ 1/1 manifests valid                                                   |
| `npx igs-sync-manifest SampleApp --strict`    | ✅ exit 0, no YAML warning                                               |
| `npm run test:packages`                       | core 204/204 ✅ · kit 44/44 ✅ · tooling 175/176 (K4) · wdio 95/101 (K6) |
| Live run on a device                          | ❌ not run — no app build                                                |

### Checks run on 2026-12-08 (Windows, Node 24) — web support

| Check                                                              | Result                                                                                                                                                                        |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| wdio package tests                                                 | ✅ 118/118 (incl. 11 new web tests)                                                                                                                                           |
| kit tests                                                          | ✅ incl. the web example render and the subfolder audit-gate test                                                                                                             |
| Mobile kit render before vs after (`sync-kit --out`)               | ✅ byte-identical except the audit gate's root fix                                                                                                                            |
| `npx sync-kit --check` (root, `web/`)                              | ✅ 46/46 each                                                                                                                                                                 |
| `npx tsc --noEmit`, `npx eslint .` (root, `web/`)                  | ✅                                                                                                                                                                            |
| `bash audit/scripts/automation-review.sh all` (root 12, `web/` 10) | ✅ PASS                                                                                                                                                                       |
| Live web run, headless Chrome 158, against a throwaway local page  | ✅ `SAMPLEWEB-1-TC01` passes; with no error banner it fails at Step 3 and `igs-analyze-run` names the step, BF field and screenshots; the password is not in `allure-results` |

## Next

| ID  | What                                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | Add the product app: rename `apps/SampleApp/` (folder, `framework.config.json` `apps`, tags, `config/app.config.ts` `APP_NAME`), ground its locators, fill `app-behaviour.md` (Product Owners) and `app-knowledge.md` (testers).                                                               |
| N2  | Fill the env catalog (`utilities/config/testEnvironment.ts`): environments, roles, one user key per role; set `TEST_EMAIL_DOMAIN`.                                                                                                                                                             |
| N3  | Create the remote, push, and work through [GITHUB-SETUP.md](GITHUB-SETUP.md) (R1, R1b, R4, R8, R13).                                                                                                                                                                                           |
| N4  | Zephyr: set `ZEPHYR_PROJECT_KEY` and re-read the field map read-only (utilities/zephyr/README.md) before the first push.                                                                                                                                                                       |
| N5  | Client / security approval to send app screens to an AI (MCP server, self-healing) — tech-stack.md §9 #19.                                                                                                                                                                                     |
| N7  | Web: name the real web app, set `QA_BASE_URL`, ground `web/apps/SampleWebApp/` (web/tech-stack.md §9 W1–W2); then a CI job for `web/` (W5).                                                                                                                                                    |
| N6  | `tech-stack.md` was brought in line with this repo on 2026-11-20 (story IDs = Jira keys, test scope = all priorities, §10). Still open, with the product app: how a signed-in session carries across specs (§3 auth row, §9 🔴) and whether the test users sign in without SSO / MFA (§9 #10). |

## Known

| ID  | What                                                                                                                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | No real specs, page objects or business functions yet — only the placeholder app (closes with N1).                                                                                                                                                                                                                                  |
| K2  | **Device Farm** — `devicefarm.yml`, `testspec.yaml` and `scripts/run-devicefarm.ts` are unverified (no Device Farm project). Create the project and pool, set the GITHUB-SETUP.md R8 variables. App-account credentials are not passed to the device host yet.                                                                      |
| K3  | `.env` (every secret) never goes into a Device Farm bundle; `scripts/run-devicefarm.ts` is the one packaging path.                                                                                                                                                                                                                  |
| K4  | `packages/tooling/test/impact-map.changed.test.mjs` "8.3 name, link" fails on this Windows machine (`ERR_FS_EISDIR` in its cleanup). Pre-existing: it fails the same way in the framework it came from; CI runs on Linux. Passed on 2026-12-03 (Node 20); keep the row until it passes twice.                                       |
| K5  | TypeScript 6 builds the packages: `tsconfig.base.json` sets `ignoreDeprecations: "6.0"` for the `baseUrl` tsup's declaration build adds.                                                                                                                                                                                            |
| K6  | ✅ closed 2026-12-03: `packages/wdio/test/run-analysis.test.mjs` (6 tests) passes on this machine (Node 20 and 24). It used to fail here on a corrupt chromedriver download; on a Linux runner it would also have failed on `xvfb-run` breaking the worker's IPC, fixed by `autoXvfb: false` in the fixture (CHANGELOG 2026-12-03). |

# igs-test-automation-mobile

> **WebdriverIO v9 + Appium + TypeScript** — End-to-end test automation for the IGS mobile
> product on Android & iOS, with BrowserStack and AWS Device Farm cloud execution support.

One repo holds both halves:

- **The shared framework** — `packages/` (npm workspaces): `@igs/mobile-core` (runner-neutral
  utilities, test-data resolver, usage tracker, self-healing engine), `@igs/mobile-wdio`
  (WebdriverIO/Appium helpers, `createWdioConfig`), `@igs/mobile-tooling` (ESLint / Prettier /
  tsconfig presets, impact map, manifest and Jira scripts) and `@igs/mobile-kit` (skills,
  templates, `AGENTS.md`, the audit gate, rendered by `npx sync-kit`). Rules for changing them:
  [`packages/AGENTS.md`](packages/AGENTS.md).
- **The test project** — `apps/<App>/` (page objects, business functions, data, specs, manifest),
  `config/`, `utilities/`, `scripts/`. `apps/SampleApp/` is a placeholder showing the pattern;
  replace it with the product's app.

Current state and open items: [`STATUS.md`](STATUS.md).

---

## Table of Contents

1. [Technology Stack](#technology-stack)
2. [Project Structure](#project-structure)
3. [Setup After Cloning](#setup-after-cloning)
4. [Prerequisites](#prerequisites)
5. [Environment Configuration](#environment-configuration)
6. [Running the Tests](#running-the-tests)
7. [Filtering Tests by TC ID](#filtering-tests-by-tc-id)
8. [Test Suites (Smoke, Sanity, Regression)](#test-suites-smoke-sanity-regression)
9. [BrowserStack Cloud Execution](#browserstack-cloud-execution)
10. [AWS Device Farm Execution](#aws-device-farm-execution)
11. [Test Cases](#test-cases)
12. [Allure Reports](#allure-reports)
13. [Code Quality](#code-quality)
14. [Per story: what to run when](#per-story-what-to-run-when)
15. [Self-healing locators](#self-healing-locators)
16. [Impact map](#impact-map)
17. [Troubleshooting](#troubleshooting)

---

## Technology Stack

| Technology          | Version       | Purpose                                 |
| ------------------- | ------------- | --------------------------------------- |
| WebdriverIO         | v9.x          | Test framework & runner                 |
| Appium              | v2.x or v3.x  | Mobile automation driver (global)       |
| TypeScript          | v6.x          | Strongly typed test scripts             |
| tsx                 | v4.x          | Runs the `.ts` helper scripts           |
| Mocha               | via WDIO      | Test framework (describe/it/beforeEach) |
| UiAutomator2        | Appium driver | Android test engine                     |
| XCUITest            | Appium driver | iOS test engine                         |
| BrowserStack        | App Automate  | Cloud device farm                       |
| AWS Device Farm     | App Testing   | AWS cloud device farm                   |
| Allure Reporter     | v9.x          | HTML test reports                       |
| ESLint + Prettier   | v9.x + v3.x   | Code quality & formatting               |
| Husky + lint-staged | —             | Pre-commit hooks                        |
| Node.js             | v22+          | Runtime environment                     |

---

## Project Structure

```
igs-test-automation-mobile/
│
├── packages/                         ← The shared framework (npm workspaces) — see packages/AGENTS.md
│   ├── core/  wdio/  tooling/  process-kit/
│
├── apps/                             ← Per-app tests live here — see apps/README.md
│   └── SampleApp/                    ← Placeholder app (the pattern) — replace with the product app
│       ├── pageObjects/              ← Layer 3: locators + element interactions
│       ├── businessFunction/         ← Layer 2: reusable business-flow logic
│       ├── data/                     ← Test data
│       ├── test/specs/               ← Layer 1: Mocha specs
│       ├── test-artifacts/           ← Per-story artifacts
│       └── manifest.yaml
│
├── config/
│   ├── wdio.conf.ts                  ← WDIO config: settings for the shared createWdioConfig (local + BrowserStack)
│   ├── wdio.devicefarm.conf.ts       ← WDIO config for AWS Device Farm
│   ├── app.config.ts                 ← App-under-test identity (apk/ipa path, package, bundle ID)
│   ├── cloud.capabilities.ts         ← BrowserStack device matrix
│   ├── android.capabilities.ts       ← Capabilities for one local Android device
│   └── ios.capabilities.ts           ← Capabilities for one local iOS device
│
├── utilities/
│   ├── config/
│   │   ├── testEnvironment.ts        ← Test-data catalog (TEST_ENV; env-var keys, no secrets)
│   │   ├── resolveTestData.ts        ← @token / {{RANDOM}} resolver, getProfile, getUserCredential
│   │   └── testCredentials.ts        ← Credentials loaded from .env (older; prefer the resolver)
│   └── utils/
│       ├── AppHelper.ts              ← App reset/launch utility
│       ├── PlatformHelper.ts         ← Platform detection helper
│       └── ScreenshotManager.ts      ← Screenshot capture & Allure attachment
│
├── scripts/
│   ├── run-devicefarm.ts             ← AWS Device Farm runner script
│   ├── ios-start-wda.ts              ← Starts WebDriverAgent on a real iPhone (npm run ios:wda)
│   ├── delta-check.sh, impact-changed.sh ← Static-check helpers the skills and CI run
│
├── android_apk/                      ← Create it: app builds (not in git; default paths, see Step 9)
│   ├── SampleApp.apk                 ← Android binary
│   └── SampleApp.ipa                 ← iOS binary
│
├── kb/                               ← Process lessons the planner reads first
├── audit/                            ← Code-quality checks + the audit gate (automation-review.sh)
├── templates/                        ← Story, task and test-case templates (rendered by sync-kit)
├── AGENTS.md, TASK-FORMAT.md         ← Process rules for people and AI agents (rendered by sync-kit)
├── tech-stack.md                     ← Commands, tiers, paths and decisions for this repo
├── framework.config.json             ← Settings sync-kit renders the kit files from
├── STATUS.md, CHANGELOG.md           ← Hand-over state; changes per package version
├── GITHUB-SETUP.md                   ← Everything that depends on GitHub (workflows, secrets)
│
├── allure-results/                   ← Raw Allure output (auto-cleaned each run)
├── allure-report/                    ← Generated HTML report
├── testspec.yaml                     ← AWS Device Farm test spec
├── .env                              ← Local environment variables (not committed)
├── package.json                      ← npm scripts & dependencies
└── tsconfig.json                     ← TypeScript configuration
```

---

## Setup After Cloning

### Step 1 — Clone and open

```bash
git clone <repository-url>
cd igs-test-automation-mobile
code .
```

### Step 2 — Install dependencies

Needs **Node.js 22 or newer**.

```bash
npm install          # installs everything, builds packages/ (prepare) and sets up husky
```

**Where the shared-framework code comes from.** The four shared packages live in this repo under
`packages/` as npm workspaces; `npm install` links them into `node_modules/@igs/` and builds
them. No registry and no token are needed.

| Package               | Gives you                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `@igs/mobile-core`    | test-data resolver, logging, BF output types, Zephyr client, usage tracker, self-healing engine                       |
| `@igs/mobile-wdio`    | `UICommands`, the assertions, `createWdioConfig`, `getPlatform`, `resetApp`, `ScreenshotManager`, the Zephyr reporter |
| `@igs/mobile-kit`     | the skills, templates, `AGENTS.md` and audit gate (`npx sync-kit`)                                                    |
| `@igs/mobile-tooling` | ESLint, Prettier and tsconfig presets; impact map; manifest, Jira, Zephyr test-case and test-suite scripts            |
| `@igs/mobile-usage`   | AI usage tracking and its dashboard (`npx igs-usage`)                                                                 |
| `@igs/mobile-healing` | self-healing locators (off by default)                                                                                |

The code uses them through the shims in `utilities/utils/` and `utilities/web/`. The skills
(`.claude/skills/`, `.github/skills/`) and other kit files are rendered from `packages/process-kit`:
never edit them by hand.

**Changing a shared package.** Edit it under `packages/<pkg>/`, then
`npm run build:packages && npm run typecheck:packages && npm run test:packages`, and check the
test project against it (`npx tsc --noEmit`, `npm run lint`). After a kit change run
`npx sync-kit` and commit the re-rendered files (`npx sync-kit --check` catches drift). Bump the
package version and add a [`CHANGELOG.md`](CHANGELOG.md) entry.

### Step 3 — Install Appium globally

```bash
npm install -g appium
```

### Step 4 — Install Appium drivers

```bash
appium driver install uiautomator2   # Android
appium driver install xcuitest       # iOS
```

### Step 5 — Verify Appium

```bash
appium driver list --installed
appium driver doctor uiautomator2   # Android
appium driver doctor xcuitest       # iOS
```

### Step 6 — Android device setup

**6a. Install Android Studio**

- Download from [developer.android.com/studio](https://developer.android.com/studio)
- During install, make sure **Android SDK** and **Android Virtual Device** are checked
- Note the SDK installation path (e.g. `C:\Users\<you>\AppData\Local\Android\Sdk`)

**6b. Set ANDROID_HOME environment variable (Windows)**

1. Open **Start** → search `Environment Variables` → click **Edit the system environment variables**
2. Click **Environment Variables** button
3. Under **System variables** → click **New**
   - Variable name: `ANDROID_HOME`
   - Variable value: `C:\Users\<you>\AppData\Local\Android\Sdk`
4. Find **Path** under System variables → click **Edit** → click **New** → add:
   - `%ANDROID_HOME%\platform-tools`
   - `%ANDROID_HOME%\emulator`
5. Click **OK** on all dialogs → **restart your terminal**

**6c. Verify SDK tools**

```cmd
adb --version
```

Expected output: `Android Debug Bridge version 1.x.x`

**6d. Enable Developer Mode on Android device**

1. Go to **Settings** → **About phone**
2. Tap **Build number** 7 times until you see "You are now a developer!"
3. Go back to **Settings** → **Developer options**
4. Enable **USB debugging**

**6e. Connect and verify device**

```cmd
adb devices
```

Expected output:

```
List of devices attached
XXXXXXXXXXXX    device
```

> If you see `unauthorized` — check your phone screen and tap **Allow** on the USB debugging prompt.

### Step 7 — iOS device setup (macOS only)

**7a. Install Xcode tools**

```bash
xcode-select --install
```

**7b. Install device utilities via Homebrew**

```bash
brew install ideviceinstaller
brew install ios-deploy
brew install libimobiledevice
```

**7c. Connect and verify device**

1. Connect iPhone via USB
2. On the iPhone, tap **Trust** when prompted
3. Verify the device is detected:

```bash
idevice_id -l
```

Expected output: a UDID string like `00008101-000XXXXXXXXX`

**7d. A real iPhone with the app already installed (TestFlight / App Store)**

On newer macOS / Xcode, Appium often can't reach a real device or start WebDriverAgent itself.
Install WebDriverAgent on the device once (from Xcode), then:

```bash
npm run ios:wda      # starts WebDriverAgent on the connected device and prints IOS_WDA_URL
```

and set in `.env`:

```env
IOS_APP_INSTALLED=true          # never install or uninstall the app; launch it by bundle ID
IOS_BUNDLE_ID=<the app's bundle ID>
IOS_WDA_URL=<the URL ios:wda printed>
IOS_DEVICE_UDID=<only if more than one device is connected>
IOS_WDA_BUNDLE_ID=<only if more than one WebDriverAgent app is installed>
```

Run `npm run ios:wda` again after the device reconnects or restarts (the address can change).

### Step 8 — Configure environment variables

**8a. Create `.env`** in the repo root. It is gitignored — never commit it. There is no template
file: the variables are listed below and in
[Environment Configuration](#environment-configuration); ask the team for the values.

**8b. Fill in your values.** For a local run you need at least the app login:

```env
VALID_USERNAME=<your_sample_app_username>
VALID_PASSWORD=<your_password>
VALID_PIN=<your_pin_if_the_app_uses_one>
```

To start a story (`plan-manual-tests` fetches it with `npx igs-fetch-jira-story <KEY> --app
SampleApp`), add your Jira site, account e-mail and an
[Atlassian API token](https://id.atlassian.com/manage-profile/security/api-tokens):

```env
JIRA_HOST=https://<company>.atlassian.net
JIRA_EMAIL=<your_jira_email>
JIRA_API_TOKEN=<your_api_token>
```

No story, only test cases? `import-test-cases` takes one case or a feature's worth — Zephyr keys or
a Zephyr folder, a Jira issue, a file, or pasted text — checks each case with the 5 C's, and writes
the same manual test artifacts in a feature batch `apps/SampleApp/test-artifacts/FEAT-<n>/`. For
cases in Zephyr it runs `npx igs-fetch-test-cases <KEY>... --app SampleApp --batch FEAT-<n>`
(read-only). A Jira issue as the source uses the `JIRA_*` values above. The story flow is unchanged.

For Zephyr — fetching test cases, `igs-push-to-zephyr`, or sending run results with
`npm run test:zephyr` — add (see [`utilities/zephyr/README.md`](utilities/zephyr/README.md); the
product's project key is not set yet):

```env
ZEPHYR_API_TOKEN=<your_zephyr_api_token>
ZEPHYR_PROJECT_KEY=<the product's Jira project key>
```

See [Environment Configuration](#environment-configuration) for every variable.

### Step 9 — Place app binaries

Create an `android_apk/` folder in the repo root and copy the app builds into it — these are the
default paths (`config/app.config.ts`):

- `android_apk/SampleApp.apk`
- `android_apk/SampleApp.ipa`

Or point at builds elsewhere with `ANDROID_APP_PATH` / `IOS_APP_PATH` in `.env`. The builds are not
committed to git. Not needed for an iOS app that is already installed (Step 7d).

### Step 10 — Smoke test

> The only spec is the placeholder `apps/SampleApp/test/specs/signIn/signin.spec.ts`; its locators
> are not grounded in a real app yet. Until the product app is added, check the setup with the
> static gates under [Code Quality](#code-quality). Once real specs exist:

```cmd
# Windows CMD
set "TC_GREP=[SAMPLE-1-TC01]" && npm test

# Windows PowerShell
$env:TC_GREP="[SAMPLE-1-TC01]"; npm test

# macOS / Linux
TC_GREP="[SAMPLE-1-TC01]" npm test
```

Expected: 1 test runs and passes. If it fails check device connection and `.env` values.

---

## Prerequisites

| Software         | Min Version     | Install                                                       | Required For    |
| ---------------- | --------------- | ------------------------------------------------------------- | --------------- |
| Node.js          | v22.0+          | [nodejs.org](https://nodejs.org)                              | All             |
| Git              | Any             | [git-scm.com](https://git-scm.com/download/win)               | All             |
| Appium           | v2.0+ (v3 fine) | `npm i -g appium`                                             | All             |
| Java JDK         | v11+            | [OpenJDK](https://adoptium.net)                               | Android         |
| Android Studio   | API 30+         | [developer.android.com](https://developer.android.com/studio) | Android         |
| Xcode            | v14+            | Mac App Store                                                 | iOS             |
| ideviceinstaller | Any             | `brew install ideviceinstaller`                               | iOS             |
| libimobiledevice | Any             | `brew install libimobiledevice`                               | iOS             |
| AWS CLI          | v2.x            | [aws.amazon.com/cli](https://aws.amazon.com/cli/)             | AWS Device Farm |
| Allure CLI       | v2.x            | `brew install allure`                                         | Reports         |

---

## Environment Configuration

All sensitive values live in `.env` — never committed to version control. There is no template file:
the block below lists every variable the repo reads; ask the team for the values. You only need
the groups for what you run.

```env
# BrowserStack Credentials
BROWSERSTACK_USERNAME=your_username
BROWSERSTACK_ACCESS_KEY=your_access_key

# BrowserStack App URLs (from upload step)
BS_APP_URL_ANDROID=bs://abc123...
BS_APP_URL_IOS=bs://xyz789...

# App under test — SampleApp (see config/app.config.ts)
ANDROID_APP_PATH=android_apk/SampleApp.apk
ANDROID_APP_PACKAGE=<sample_app_android_application_id>   # optional — read from the .apk if unset
ANDROID_APP_ACTIVITY=<sample_app_launch_activity>          # optional — read from the .apk if unset
IOS_APP_PATH=android_apk/SampleApp.ipa
IOS_BUNDLE_ID=<sample_app_ios_bundle_id>                   # required for app reset on iOS
IOS_APP_INSTALLED=false        # true: app already on the device (TestFlight) — Step 7d
IOS_WDA_URL=                   # a running WebDriverAgent (npm run ios:wda prints it) — Step 7d
IOS_WDA_BUNDLE_ID=             # optional — which WebDriverAgent app ios:wda starts

# Local devices — only when adb / the iOS tools can't tell (e.g. on CI)
DEVICE_UDID=
DEVICE_NAME=
ANDROID_VERSION=
IOS_DEVICE_UDID=
IOS_DEVICE_NAME=
IOS_VERSION=

# Test data (utilities/config/testEnvironment.ts)
TEST_ENV=qa                    # which catalog environment; an unknown name fails
TEST_EMAIL_DOMAIN=@example.com # domain for generated e-mail addresses

# User credentials (Android)
VALID_USERNAME=<your_sample_app_username>

# User credentials (iOS)
VALID_USERNAME_IOS=<your_sample_app_ios_username>

# Authentication
VALID_PASSWORD=<your_password>
VALID_PIN=<your_pin_if_the_app_uses_one>
INCORRECT_PASSWORD=<a_wrong_password>

# AWS Device Farm
AWS_DEVICE_FARM_PROJECT_ARN=arn:aws:devicefarm:us-west-2:ACCOUNT_ID:project:PROJECT_ID
AWS_DEVICE_FARM_DEVICE_POOL_ARN=arn:aws:devicefarm:us-west-2::devicepool:POOL_ID
DEVICEFARM_APP_PATH=android_apk/SampleApp.apk

# Jira (Part 1 skills: fetch a story or an issue)
JIRA_HOST=https://<company>.atlassian.net
JIRA_EMAIL=<your_jira_email>
JIRA_API_TOKEN=<your_api_token>

# Zephyr Scale (fetch test cases, push-to-zephyr, run results)
ZEPHYR_API_TOKEN=<your_zephyr_api_token>
ZEPHYR_PROJECT_KEY=<the product's Jira project key>
ZEPHYR_ENABLED=false           # true (or npm run test:zephyr): post run results
ZEPHYR_ACCOUNT_ID=             # run results: the Jira account the results are recorded as
ZEPHYR_CYCLE_NAME=             # run results: name of the new test cycle
ZEPHYR_CYCLE_KEY=              # run results: report into this existing cycle instead

# Self-healing locators (off until approved — see Self-healing locators)
IGS_SELF_HEALING_MODE=         # optional per-run override: off | suggest | heal (heal: local only)
ANTHROPIC_API_KEY=             # only when self-healing is turned on

# Logging
LOG_LEVEL=info                 # debug | info | warn | error
```

### Environment Parameters

| Parameter                 | Values                       | Default                                | Description                                                                                                                                                   |
| ------------------------- | ---------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXECUTION_ENV`           | `local` \| `cloud`           | `local`                                | Switch between local Appium and BrowserStack; empty or unset is `local` (wdio ≥ 0.8.3); any other value fails                                                 |
| `PLATFORM`                | `android` \| `ios` \| `both` | Local: what's connected; cloud: `both` | Target platform(s); any other value fails                                                                                                                     |
| `PARALLEL`                | `true` \| `false`            | `false`                                | One session per device at once. Local devices share the work (spec files round-robin, or one spec's tests by TC ID); each BrowserStack device runs everything |
| `TC_GREP`                 | title pattern                | —                                      | Filter tests by title (e.g. `[TC002]\|[TC003]`; brackets are literal)                                                                                         |
| `TC_SPEC`                 | repo-relative file path      | the spec glob                          | Run a specific spec file                                                                                                                                      |
| `ZEPHYR_ENABLED`          | `true` \| `false`            | `false`                                | Post results to Zephyr Scale (needs `ZEPHYR_API_TOKEN`, `ZEPHYR_PROJECT_KEY`; see [`utilities/zephyr/README.md`](utilities/zephyr/README.md))                 |
| `TEST_ENV`                | a catalog environment        | `qa`                                   | Which environment's test data `getProfile` / `getUserCredential` read (`utilities/config/testEnvironment.ts`)                                                 |
| `BROWSERSTACK_USERNAME`   | string                       | —                                      | BrowserStack username (required for `cloud`)                                                                                                                  |
| `BROWSERSTACK_ACCESS_KEY` | string                       | —                                      | BrowserStack access key (required for `cloud`)                                                                                                                |
| `BS_APP_URL_ANDROID`      | `bs://...`                   | — (required for an Android cloud run)  | Uploaded Android app URL                                                                                                                                      |
| `BS_APP_URL_IOS`          | `bs://...`                   | — (required for an iOS cloud run)      | Uploaded iOS app URL                                                                                                                                          |

The run config is `config/wdio.conf.ts` on the shared factory `createWdioConfig`
(`@igs/mobile-wdio`; its README has the full behaviour).

---

## Running the Tests

### Full suite — auto-detect device

```bash
npm test
```

### Full suite — specific platform

```bash
# macOS / Linux
PLATFORM=android npm test
PLATFORM=ios npm test

# Windows CMD
set "PLATFORM=android" && npm test

# Windows PowerShell
$env:PLATFORM="android"; npm test
```

### Run in parallel (both platforms simultaneously)

```bash
# macOS / Linux
PARALLEL=true PLATFORM=both npm test

# Windows CMD
set "PARALLEL=true" && set "PLATFORM=both" && npm test
```

### All npm scripts

| Script                                                                                                    | Description                                                           |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `npm test`                                                                                                | Run all tests — auto-detect local device                              |
| `npm run test:local`                                                                                      | Explicitly run locally                                                |
| `npm run test:cloud`                                                                                      | BrowserStack — Android + iOS both                                     |
| `npm run test:cloud:android`                                                                              | BrowserStack — Android only                                           |
| `npm run test:cloud:ios`                                                                                  | BrowserStack — iOS only                                               |
| `npm run test:cloud:parallel`                                                                             | BrowserStack — Android + iOS in parallel                              |
| `npm run test:cloud:android:parallel`                                                                     | BrowserStack — Android parallel workers                               |
| `npm run test:devicefarm:aws`                                                                             | AWS Device Farm — schedule a run                                      |
| `npm run test:grep`                                                                                       | Same as `npm test`, for use with `TC_GREP`                            |
| `npm run test:smoke` / `test:sanity` / `test:regression` / `test:suite <name>`                            | A test suite from `test-suites.json`                                  |
| `npm run test:zephyr`                                                                                     | Run and post results to Zephyr (`ZEPHYR_ENABLED=true`)                |
| `npm run ios:wda`                                                                                         | Start WebDriverAgent on a real iPhone; prints `IOS_WDA_URL` (Step 7d) |
| `npm run allure:generate` / `allure:open` / `allure:report` / `allure:clean`                              | Allure report                                                         |
| `npm run report:analyze`                                                                                  | Failure digest of the last run (`allure-results/`)                    |
| `npm run lint` / `lint:fix` · `npm run format` / `format:check`                                           | ESLint · Prettier                                                     |
| `npm run review` / `review:all`                                                                           | Audit gate on changed / all files                                     |
| `npm run impact-map` / `impact-map:check` / `impact-map:changed`                                          | Impact map: HTML page / convention check / check of your changes      |
| `npm run suites:sync` / `suites:check` / `suites:export` / `suites:import`                                | Maintain `test-suites.json`                                           |
| `npm run usage:import` / `usage:summary` / `usage:snapshot` / `usage:total` / `usage:all` / `usage:serve` | Agent token use and cost                                              |
| `npm run build:packages` / `typecheck:packages` / `test:packages`                                         | Build, typecheck and test the shared packages                         |

---

## Filtering Tests by TC ID

A test's ID is the first `[…]` token of its `it()` title: the manual test case's MTC-ID
(`[PROJ-12-TC01]: …`, the same ID as its JSON scenario `id`), or the older `[TC001]` form. Use the
whole token in `TC_GREP`, e.g. `TC_GREP="[PROJ-12-TC01]"`. WDIO's `testId` pattern in
`config/wdio.conf.ts` accepts both forms.

Use the `TC_GREP` environment variable to run specific test cases. The framework escapes the brackets, so `[TC002]` matches the title literally and `|` separates alternatives. Because every `[` and `]` is literal, a character-class range such as `[1-5]` is not available — list the IDs instead. Prefer `TC_GREP` over `--mochaOpts.grep`: WDIO applies the CLI value as typed (brackets become a regex class) and it turns off splitting across devices.

### Windows CMD

```cmd
# Single test case
set "TC_GREP=[TC002]" && npm test

# Multiple test cases
set "TC_GREP=[TC002]|[TC003]" && npm test

# Several (no ranges: brackets are literal)
set "TC_GREP=[TC001]|[TC002]|[TC003]|[TC004]|[TC005]" && npm test
```

### Windows PowerShell

```powershell
# Single test case
$env:TC_GREP="[TC002]"; npm test

# Multiple test cases
$env:TC_GREP="[TC002]|[TC003]"; npm test
```

### macOS / Linux

```bash
TC_GREP="[TC002]|[TC003]" npm test
```

### Custom spec path + filter

```cmd
# Windows CMD
set "TC_SPEC=apps/<App>/test/specs/<feature>/<scenario>.spec.ts" && set "TC_GREP=[TC002]|[TC003]" && npm test

# PowerShell
$env:TC_SPEC="apps/<App>/test/specs/<feature>/<scenario>.spec.ts"; $env:TC_GREP="[TC002]|[TC003]"; npm test
```

---

## Test Suites (Smoke, Sanity, Regression)

Which tests run in which suite is kept in **`test-suites.json`**, one row per test, keyed by its
**Zephyr test-case key** (`PROJ-T1234`), not by a tag on the test. Suites nest: a Smoke test also
runs in Sanity and Regression; a Sanity test also runs in Regression; `None` = no suite. A run
selects the suite's tests through `TC_GREP` (see [Filtering Tests by TC ID](#filtering-tests-by-tc-id)).

| Command                                      | What it does                                                                                                                                                                                | When to use it                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `npm run suites:export`                      | Writes `test-suites.xlsx` from `test-suites.json`, with the **Suite** drop-down                                                                                                             | Before you edit the suites in Excel                 |
| `npm run suites:import`                      | Reads only the **Suite** column of `test-suites.xlsx` back into `test-suites.json`; nothing is written if a row is wrong (preview: `npx igs-test-suites import test-suites.xlsx --dry-run`) | After you save your Excel edits                     |
| `npm run suites:sync`                        | Adds new tests that have a Zephyr key (in Regression), refreshes descriptions, keeps every suite choice                                                                                     | After tests are added, or pushed to Zephyr          |
| `npm run suites:check`                       | Reports tests missing from the list, deleted tests and wrong suite values (warnings only)                                                                                                   | Any time, and before a PR                           |
| `npm run test:smoke`                         | Runs the Smoke suite (`wdio run ./config/wdio.conf.ts` with the suite's `TC_GREP`)                                                                                                          | Quick check after a new app build                   |
| `npm run test:sanity`                        | Runs Sanity (its own tests and every Smoke test)                                                                                                                                            | Wider check of the main flows                       |
| `npm run test:regression`                    | Runs Regression (every test that has a suite)                                                                                                                                               | Full run before a release                           |
| `npm run test:suite -- <suite> -- <options>` | Runs any suite with extra WebdriverIO options, e.g. `npm run test:suite -- smoke -- --spec apps/SampleApp/test/specs/signIn/signin.spec.ts`                                                 | When you need one spec or other WebdriverIO options |

- Where the run goes is set the usual way: `EXECUTION_ENV=cloud PLATFORM=android npm run test:smoke`
  runs Smoke on BrowserStack Android (see [Running the Tests](#running-the-tests)).
- Only tests pushed to Zephyr (their title is `[T####] [<STORY>-TCnn]: …`) can be in a suite.
  `suites:sync` and `suites:check` name the tests that are not in Zephyr yet, per story. The list
  is empty until the first such test exists.
- A suite with no tests stops with an error instead of passing with nothing run.
- In Excel change only **Suite**; the other columns come from the code. The `.xlsx` is a working
  copy (git-ignored); commit `test-suites.json`.
- Details: `node_modules/@igs/mobile-tooling/README.md`, "Test suites".

---

## BrowserStack Cloud Execution

### One-time setup

**Step 1 — Create a BrowserStack account**

- Go to [browserstack.com/app-automate](https://www.browserstack.com/app-automate)
- Sign up and log in

**Step 2 — Get your credentials**

- Go to **Profile** (top right) → **Account Settings**
- Copy your **Username** and **Access Key**
- Add them to your `.env`:

```env
BROWSERSTACK_USERNAME=your_username
BROWSERSTACK_ACCESS_KEY=your_access_key
```

**Step 3 — Upload Android APK**

macOS / Linux:

```bash
curl -u "YOUR_USERNAME:YOUR_ACCESS_KEY" \
  -X POST "https://api-cloud.browserstack.com/app-automate/upload" \
  -F "file=@./android_apk/SampleApp.apk"
```

Windows CMD:

```cmd
curl -u "YOUR_USERNAME:YOUR_ACCESS_KEY" -X POST "https://api-cloud.browserstack.com/app-automate/upload" -F "file=@android_apk/SampleApp.apk"
```

Copy the `app_url` from the response (e.g. `bs://abc123...`) and add to `.env`:

```env
BS_APP_URL_ANDROID=bs://abc123...
```

**Step 4 — Upload iOS IPA**

macOS / Linux:

```bash
curl -u "YOUR_USERNAME:YOUR_ACCESS_KEY" \
  -X POST "https://api-cloud.browserstack.com/app-automate/upload" \
  -F "file=@./android_apk/SampleApp.ipa"
```

Windows CMD:

```cmd
curl -u "YOUR_USERNAME:YOUR_ACCESS_KEY" -X POST "https://api-cloud.browserstack.com/app-automate/upload" -F "file=@android_apk/SampleApp.ipa"
```

Copy the `app_url` from the response and add to `.env`:

```env
BS_APP_URL_IOS=bs://xyz789...
```

### Run on BrowserStack

**Windows CMD:**

```cmd
# Android only
set "EXECUTION_ENV=cloud" && set "PLATFORM=android" && npm test

# iOS only
set "EXECUTION_ENV=cloud" && set "PLATFORM=ios" && npm test

# Both platforms
set "EXECUTION_ENV=cloud" && set "PLATFORM=both" && npm test
```

**Windows PowerShell:**

```powershell
# Android only
$env:EXECUTION_ENV="cloud"; $env:PLATFORM="android"; npm test

# iOS only
$env:EXECUTION_ENV="cloud"; $env:PLATFORM="ios"; npm test
```

**npm script shortcuts:**

```bash
npm run test:cloud:android    # Android only
npm run test:cloud:ios        # iOS only
npm run test:cloud            # Both platforms
npm run test:cloud:parallel   # Both platforms in parallel
```

> **Note:** BrowserStack app URLs expire after **30 days** of inactivity. Re-upload if you get an "app not found" error.

---

## AWS Device Farm Execution

### Prerequisites

- AWS CLI v2 installed — [aws.amazon.com/cli](https://aws.amazon.com/cli/)
- An AWS account with Device Farm access
- Project ARN and Device Pool ARN set in `.env`

### One-time setup

**Step 1 — Install and configure AWS CLI**

Download and install from [aws.amazon.com/cli](https://aws.amazon.com/cli/), then configure:

```cmd
aws configure
```

Enter when prompted:

```
AWS Access Key ID:     <your_access_key_id>
AWS Secret Access Key: <your_secret_access_key>
Default region name:   us-west-2
Default output format: json
```

Verify it works:

```cmd
aws sts get-caller-identity
```

**Step 2 — Get your Device Farm Project ARN**

```cmd
aws devicefarm list-projects --region us-west-2
```

Copy the `arn` value from the project you want to use.

**Step 3 — Get your Device Pool ARN**

```cmd
aws devicefarm list-device-pools --arn <PROJECT_ARN> --region us-west-2
```

Copy the `arn` of the device pool (e.g. `Top Devices`).

**Step 4 — Update `.env`**

```env
AWS_DEVICE_FARM_PROJECT_ARN=arn:aws:devicefarm:us-west-2:ACCOUNT_ID:project:PROJECT_ID
AWS_DEVICE_FARM_DEVICE_POOL_ARN=arn:aws:devicefarm:us-west-2::devicepool:POOL_ID
DEVICEFARM_APP_PATH=android_apk/SampleApp.apk
```

### Run on AWS Device Farm

```cmd
# Schedule a run (returns immediately with console URL)
npm run test:devicefarm:aws

# Schedule and wait for results inline
npm run test:devicefarm:aws -- --wait
```

The script (`scripts/run-devicefarm.ts`) automatically:

1. Packages `packages` (shared framework sources), `tsconfig.base.json`, `apps`, `config`, `utilities`, `package.json`, `package-lock.json`, `tsconfig.json`, `testspec.yaml` and, when a spec or filter is set, `devicefarm-run.json` into `test_bundle.zip` — **never `.env`** (secrets must not leave this machine in the bundle) and not `node_modules` (`testspec.yaml` installs Linux-built ones on the Device Farm host)
2. Uploads the APK to Device Farm
3. Uploads `test_bundle.zip` as the test package
4. Uploads `testspec.yaml` as the test spec
5. Schedules the run
6. Prints a direct AWS console URL to monitor live results

### Run from GitHub Actions

Actions → **Device Farm tests** → Run workflow (`.github/workflows/devicefarm.yml`): give the
`.apk` URL (or leave it empty to use the `DEVICEFARM_APP_URL` secret), optionally one spec file
(`TC_SPEC`), a **suite** (Smoke / Sanity / Regression from `test-suites.json`; an empty suite
fails the run) or a title filter (`TC_GREP`, brackets literal; it wins over the suite), and whether
to wait for the result.
The workflow signs in to AWS (an OIDC role or access keys), runs the same
`npm run test:devicefarm:aws`, and writes the result and the console link to the job summary. The
settings it needs are listed in [GITHUB-SETUP.md](GITHUB-SETUP.md) R8. A spec or filter reaches the
device host as `devicefarm-run.json` in the bundle (never a secret); `config/wdio.devicefarm.conf.ts`
reads it. Locally, set `TC_SPEC` / `TC_GREP` before `npm run test:devicefarm:aws` the same way.

### Monitor results

After running, open the printed console URL in your browser:

```
https://us-west-2.console.aws.amazon.com/devicefarm/home?region=us-west-2#/projects/<id>/runs/<run-id>
```

Or wait inline for completion:

```cmd
npm run test:devicefarm:aws -- --wait
```

This polls every 30 seconds and prints pass/fail/skip counts when done.

### How it works

Device Farm uses `testspec.yaml` which runs on the device host:

```
install  →  npm ci --ignore-scripts + npm run build:packages (the shared packages, from source)
pre_test →  adb wait-for-device + start the host's Appium on port 4723 and wait for it
test     →  npx wdio run config/wdio.devicefarm.conf.ts
artifacts → $DEVICEFARM_LOG_DIR (logs collected automatically)
```

> **Secrets on Device Farm:** the bundle has no `.env`, so a device run gets no credentials from
> it. The plan is for the Device Farm workflow to pass the ones the run needs, from GitHub secrets,
> as Device Farm run parameters (`GITHUB-SETUP.md` R9) — not wired yet (STATUS K2). Don't add
> `.env` to the bundle to work around it.

> **Note:** `test_bundle.zip` is git-ignored and recreated fresh on every run. If you get a "file locked" error on Windows, delete `test_bundle.zip` manually and re-run.

---

## Test Cases

Only the placeholder `SampleApp` exists (`SAMPLE-1-TC01`, a sign-in pattern with placeholder
locators). This section will list real test cases once the product app is added under
`apps/<App>/` — see `apps/README.md` for the onboarding convention.

---

## Allure Reports

Allure results are **automatically cleaned before every run** — no stale data from previous runs.

```bash
# Live server (opens automatically in browser)
allure serve allure-results

# Generate static HTML report
allure generate allure-results --clean -o allure-report
allure open allure-report

# Using npm scripts
npm run allure:report    # generate + open
npm run allure:generate  # generate only
npm run allure:open      # open existing report
npm run allure:clean     # delete results and report
npm run report:analyze   # where each failed test failed: reports/SampleApp-run-analysis.md
```

---

## Code Quality

The project enforces code quality via ESLint, Prettier, Husky pre-commit hooks, and a structural
audit gate.

```bash
# Check for lint errors
npm run lint

# Auto-fix lint errors
npm run lint:fix

# Zero-tolerance gate (what CI/the strictest check runs — fails on any warning, no --fix)
npm run lint:pre-commit

# Check formatting
npm run format:check

# Auto-fix formatting
npm run format

# TypeScript type check (no emit)
npx tsc --noEmit

# Structural policy gate — assertion integrity, layer boundaries, no-false-pass, etc.
bash audit/scripts/automation-review.sh changed   # only files changed vs. base branch
bash audit/scripts/automation-review.sh all       # whole workspace
```

Pre-commit hooks run automatically on `git commit` via Husky + lint-staged
(`npm run lint:pre-commit -- --fix`, the zero-warning ESLint gate, then `prettier --write` on
staged files; any warning left after `--fix` blocks the commit), then the audit review — see `audit/README.md` for the structural gate and
`AGENTS.md`/`.github/copilot-instructions.md` for the full AI-agent-driven workflow this repo is
built around (skills in `.github/skills/` and `.claude/skills/`, process rules in `AGENTS.md`, the
task format in `TASK-FORMAT.md`, product standard in `WebdriverIO_Automation_Master_Prompt.md`,
lessons in `kb/`, the framework walkthrough in `FRAMEWORK_GUIDE.md`, commands and decisions in
`tech-stack.md`; the WebdriverIO MCP server for agents is set up in `.mcp.json`, `tech-stack.md` §7).

**CI (pull requests).** Two workflows run on every PR into `main`
([GITHUB-SETUP.md](GITHUB-SETUP.md) R1, R1b; not run yet — the repo has no remote):

- `.github/workflows/ci.yml` — the test project: `npx tsc --noEmit`, `npm run lint:pre-commit`,
  `npx sync-kit --check`, the audit gate, `npm run impact-map:check` (plus the changed-lines check)
  and `npm run suites:check`.
- `.github/workflows/packages-ci.yml` — the shared packages on Node 22 and 24: build, typecheck,
  test, `prettier --check`.

## Per story: what to run when

The skills and their order are in the runbook,
[`.github/copilot-instructions.md`](.github/copilot-instructions.md). This table adds the commands
that go with each stage:

| Stage                                  | Run                                                                                                                              | Why                                                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Before any agent session               | Start Claude Code from **this folder**, with the story branch checked out                                                        | A session started elsewhere records no branch, so its cost can't be counted against the story                                |
| Part 1, plan (`plan-manual-tests`)     | `npx igs-fetch-jira-story <JIRA-KEY> --app SampleApp` (the skill runs it)                                                        | Pulls the story; the skill also asks the impact map what already exists on the same screen                                   |
| Part 1, no story (`import-test-cases`) | `npx igs-fetch-test-cases <KEY>... --app SampleApp --batch FEAT-<n>` for Zephyr cases (the skill runs it)                        | Read-only copies in the batch's `source/`; the skill checks each case (5 C's) and marks it against existing cases            |
| Part 2, detail (`detail-story`)        | `npx igs-impact-map --app . --affected <item>` (the skill runs it)                                                               | Reuse existing Page Object code. Check `story.md`'s Reuse/GAP table lists real results, not "Impact map: not available"      |
| Part 2, each task                      | `npx tsc --noEmit` · `npm run lint` · `npm run review`; a `TASK-BF` also `npx igs-sync-manifest SampleApp` (dry run → `IN SYNC`) | The task's static acceptance; the planner re-checks and logs `green @ <commit>`; a commit also refreshes your usage snapshot |
| Live gate                              | **The command in the story's `story.md` § Gates**, verbatim                                                                      | Tests under "On request only" (a locked account, a real message) run only when you say yes                                   |
| Close (`close-story`)                  | `npx igs-usage snapshot --story <STORY-ID> --import`, then `npx igs-usage story-total --story <STORY-ID>` (the skill runs them)  | The story's agent cost, summed over everyone's snapshots                                                                     |
| A run failed                           | `npm run report:analyze` (the digest), `npm run allure:report` to look, then `analyze-test-run`                                  | Part 3 of the runbook                                                                                                        |

**Agent token cost.** `close-story` reports each story's Claude Code token use and cost. By hand:

```bash
npm run usage:import                                                 # add this repo's new session messages
npm run usage:serve                                                  # http://127.0.0.1:4321/: stories, skill runs, by skill / model / person; filters
npx igs-usage summary --limit 0 --story <STORY-ID>                 # one story's totals on this machine
npm run usage:snapshot                                               # your snapshot of the current story branch
npm run usage:total -- --story <STORY-ID>                            # a story's cost, summed over everyone's snapshots
npm run usage:all                                                    # every story, one row each, and a grand total
npx igs-usage reprice --unpriced                                   # after adding a missing price
```

**Usage snapshots (several people on one story).** On a `story/<KEY>-…` branch, every commit
refreshes and stages your snapshot — `apps/SampleApp/test-artifacts/<KEY>/usage/<your email>.json`,
totals only — through a pre-commit step in `.husky/pre-commit` (added by `npx igs-usage install-hook`;
`npm install` runs husky, so everyone who clones gets it). The skills (`author-test-scripts`,
`plan-automation-tests`, `close-story`) refresh it too, and `close-story` sums every person's file.
`npm run usage:all -- --format csv` gives a spreadsheet of all stories. The file holds your email,
cost and working time and is visible to everyone with repo access — agree this with the team
before the first story. To skip it for one commit: `IGS_USAGE_SNAPSHOT=off git commit …`; to remove the step:
`npx igs-usage install-hook --remove`. It never blocks a commit.

Costs are API list prices from `.igs-usage/rates.json` (Anthropic prices as of 2026-10-07),
fixed at the price in force when a session is imported. The log is local to your machine
and holds your email, so it stays git-ignored; only `rates.json` in that folder is committed. Copilot sessions record no token counts and are not measured. Details:
`node_modules/@igs/mobile-core/README.md`, "Usage tracker".

## Self-healing locators

When a step's element can't be found, `UICommands` can ask an AI for a replacement locator
(decision A13). It is configured in `utilities/web/uiCommands.ts` and is **`off`** in this repo
until sending app screens to the AI model is approved for this product (`tech-stack.md` §9 #19).
It only acts when a locator finds nothing, and it needs
`ANTHROPIC_API_KEY`: without the key a heal fails quietly and the step fails with its own error.

```bash
# In .env (git-ignored)
ANTHROPIC_API_KEY=<your key>
```

**To change the mode** (the first that applies wins: environment variable, then `.env`, then the
shim):

```bash
# 1. For one run — macOS / Linux
IGS_SELF_HEALING_MODE=suggest npm test
# Windows PowerShell
$env:IGS_SELF_HEALING_MODE="suggest"; npm test
# Windows CMD
set "IGS_SELF_HEALING_MODE=suggest" && npm test
```

2. For every local run — `IGS_SELF_HEALING_MODE=suggest` (or `heal`) in `.env`.
3. For everyone (after the approval) — change `mode: "off"` to `"suggest"` in `utilities/web/uiCommands.ts` and commit it.
   `IGS_SELF_HEALING_MODE=heal` is local only; never commit `"heal"`.

On **AWS Device Farm** the bundle carries no `.env`, so a heal can't run there unless
`ANTHROPIC_API_KEY` is passed as a run parameter and the mode is `suggest`. To check that it
is active, run a test with a deliberately wrong locator: the log shows `Self-healing: …`, the Allure
report gets a "[self-healing] suggestion" attachment, and `.igs-healing/heal-log.jsonl` gets a
line.

- **What it does:** only for an action or read (`genericClick`, `genericSetValue`, `genericGetText`,
  …) whose locator finds **nothing**, on a native screen: it reads the screen's page source, asks the
  model for one replacement, and accepts it only if it matches exactly one displayed element. A wait
  (`genericWaitFor*`, the page object's gate), a state check or an assertion never heals.
- **`suggest`:** the step still fails with its own error; the report gets a "[self-healing]
  suggestion" attachment and the Allure tag `self-healing-suggestion`. **`heal`:** a healed test is
  tagged `self-healed` and is **not a clean pass**; CI and the AWS Device Farm host run it as
  `suggest`. Neither writes anything back: the fix is a page-object change made through
  `heal-test-scripts`, then a PR. Never commit `mode: "heal"` (audit gate C1.6).
- **What leaves the machine:** a structural snapshot of the screen — element types, resource ids,
  accessibility ids, short visible text, state and bounds — with emails and runs of 4+ digits
  masked. Text a person typed, passwords and iOS values are never collected. **Off in this repo** until client /
  security approval to send app screens to an AI model is recorded for this product
  (`tech-stack.md` §9 #19); then set `mode: "suggest"` in `utilities/web/uiCommands.ts`.
- **Needs** `ANTHROPIC_API_KEY` in `.env` (without one a heal fails quietly and the step fails with
  its own error); the model is set in the shim (`claude-sonnet-5-5`); each AI call shows in the usage
  dashboard as `heal-locator`. The heal log, cache and screenshots are in `.igs-healing/`
  (git-ignored). Details: `node_modules/@igs/mobile-wdio/README.md`.

## Impact map

One page that answers, for any change: what code it affects, which tests to run, and what
already exists to reuse — mobile-common function → app wiring (`utilities/` shims) → locator
(`// EI#`) → Page Object method → Business Function → spec `it()` → manual test case → story →
`app-behaviour.md` / `app-knowledge.md`. It reads the source (no build, no test run) with the TypeScript compiler, so
every use is resolved to the declaration it names.

```bash
npm run impact-map          # writes impact-map/impact-map.html (git-ignored); open it in a browser
npm run impact-map:check    # conventions: exit 1 on an error
npx igs-impact-map --app . --affected <item> --json   # one item's answer (the skills use this)
```

`<item>` is a function or method (`genericClick`, `LoginPage.clickSubmit`), a locator (`EI3` or its
name in the `LOCATORS` map), a Business Function, a test case ID, a story, a `PRE-##` or
`<file>:<line>`. The answer is a **list to verify**, never proof: open each `file:line`. The
conventions it needs are in the master prompt §6 and §7 — a locator map per platform with a
`// EI#` beside every name, and a test case ID at the start of every `it()` title
(`[ST-1-TC01]: …`, `[TC001] …` or `T2113: …`). A title without one, or a locator without `// EI#`,
is an error; the PR checks (`.github/workflows/ci.yml`) run it after the audit gate and keep the
page as an artifact. **Only the placeholder `SampleApp` exists so far**, so today the map shows the
shared packages, the `utilities/` wiring and the one sign-in pattern; it fills in as the product's
Page Objects, Business Functions and specs are added. Details:
`node_modules/@igs/mobile-tooling/README.md`, "Impact map".

---

## Troubleshooting

| Error                               | Cause                         | Fix                                                                                                         |
| ----------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `adb: command not found`            | SDK not in PATH               | Add `%ANDROID_HOME%\platform-tools` to PATH                                                                 |
| `No devices detected`               | USB debugging off             | Run `adb devices` — enable USB Debugging on device                                                          |
| `idevice_id: command not found`     | libimobiledevice missing      | `brew install libimobiledevice`                                                                             |
| `Could not start Appium`            | Port 4723 in use              | Restart terminal or kill process on port 4723                                                               |
| `app_url not found` on BrowserStack | bs:// URL expired             | Re-upload APK/IPA with curl and get new URL                                                                 |
| Tests pass locally, fail on cloud   | Cloud devices are slower      | Increase `timeouts.waitfor` in `config/wdio.conf.ts` (`waitforTimeout` in `config/wdio.devicefarm.conf.ts`) |
| TypeScript errors                   | Syntax / missing types        | Run `npx tsc --noEmit` to see all errors                                                                    |
| Allure report not opening           | Allure CLI missing            | `brew install allure` or `scoop install allure`                                                             |
| `Unknown file extension ".ts"`      | Using `node` instead of `tsx` | Use `npx tsx` to run `.ts` scripts directly                                                                 |
| `TC_GREP` runs all tests            | Pipe `\|` treated as command  | Use `set "TC_GREP=..."` syntax on Windows CMD                                                               |
| Git not found in PowerShell         | Git not installed             | Install from [git-scm.com](https://git-scm.com/download/win) and restart terminal                           |
| `test_bundle.zip` locked            | OneDrive syncing the file     | Delete the zip manually then re-run                                                                         |
| Device Farm `app not found`         | Upload ARN expired            | Re-run `npm run test:devicefarm:aws` to re-upload                                                           |

---

_IGS Mobile Automation Framework — created November 2026_

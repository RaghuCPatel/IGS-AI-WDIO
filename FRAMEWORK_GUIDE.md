# IGS Mobile Automation Framework — Complete Guide

---

## Table of Contents

1. [Framework Overview](#1-framework-overview)
2. [Technology Stack](#2-technology-stack)
3. [Project Structure](#3-project-structure)
4. [How the Framework Works — End to End](#4-how-the-framework-works--end-to-end)
5. [Platform Auto-Detection](#5-platform-auto-detection)
6. [Parallel Execution — How It Works](#6-parallel-execution--how-it-works)
7. [Configuration Files Explained](#7-configuration-files-explained)
8. [Page Objects — Locator Strategy](#8-page-objects--locator-strategy)
9. [Business Functions — What They Do](#9-business-functions--what-they-do)
10. [Test Cases](#10-test-cases)
11. [Test Data](#11-test-data)
12. [Utilities](#12-utilities)
13. [Step-by-Step: How to Run Tests](#13-step-by-step-how-to-run-tests)
14. [Running Specific Test Cases](#14-running-specific-test-cases)
15. [Allure Reports](#15-allure-reports)
16. [Adding iOS Locators](#16-adding-ios-locators)
17. [Troubleshooting](#17-troubleshooting)

---

## 1. Framework Overview

This is a **cross-platform mobile test automation framework** for IGS mobile apps. It is built to run the same test cases on both **Android** and **iOS** devices without any code changes — simply plug in a device and run. The framework is app-agnostic: apps are onboarded under `apps/<App>/` following the layered structure documented in `apps/README.md`, and no app is onboarded yet.

### Key Capabilities

| Capability            | Description                                       |
| --------------------- | ------------------------------------------------- |
| Cross-platform        | Single codebase runs on Android and iOS           |
| Auto device detection | Framework detects connected devices automatically |
| Parallel execution    | Multiple devices run tests simultaneously         |
| Test splitting        | Tests are divided across devices — no duplication |
| Allure reporting      | Rich HTML reports with screenshots per test       |
| CI ready              | Runs on any machine with Node.js and Appium       |

---

## 2. Technology Stack

| Tool                      | Purpose                                                   |
| ------------------------- | --------------------------------------------------------- |
| **WebdriverIO (WDIO) v9** | Test runner and browser/device automation API             |
| **Appium**                | Mobile automation server (bridges WDIO to the device)     |
| **XCUITest**              | iOS automation driver (Apple's native driver)             |
| **UiAutomator2**          | Android automation driver                                 |
| **Mocha**                 | Test framework (describe/it blocks)                       |
| **TypeScript**            | Programming language (compiled to JS at runtime)          |
| **Allure Reporter**       | Test report generation with screenshots                   |
| **libimobiledevice**      | macOS tool to detect connected iOS devices (`idevice_id`) |
| **ADB**                   | Android Debug Bridge — detects Android devices            |

---

## 3. Project Structure

```
oe-mobile-automation/
│
├── config/
│   ├── wdio.conf.ts                  ← Settings for the shared config factory (createWdioConfig)
│   ├── android.capabilities.ts       ← Capabilities for one Android device (devices auto-detected)
│   ├── ios.capabilities.ts           ← Capabilities for one iOS device (devices auto-detected)
│   └── cloud.capabilities.ts         ← BrowserStack device matrix
│
├── apps/                             ← Per-app tests live here — see apps/README.md
│   └── SampleApp/               ← Sample App mobile app (the app under test)
│       ├── pageObjects/              ← Layer 3: locators + element interactions
│       ├── businessFunction/         ← Layer 2: reusable business-flow logic
│       ├── data/                     ← Test data
│       ├── test/specs/               ← Layer 1: Mocha specs
│       ├── test-artifacts/           ← Per-story artifacts
│       ├── prompts/
│       └── manifest.yaml
│
├── utilities/
│   └── utils/
│       ├── AppHelper.ts              ← Platform-aware app reset utility
│       ├── PlatformHelper.ts         ← Returns 'android' or 'ios' at runtime
│       └── ScreenshotManager.ts      ← Attaches failure screenshots to Allure
│
├── android_apk/                      ← APK and IPA files stored here
│   ├── SampleApp.apk            ← default; override with ANDROID_APP_PATH
│   └── SampleApp.ipa            ← default; override with IOS_APP_PATH
│
├── allure-results/                   ← Raw test results (auto-generated)
├── allure-report/                    ← Final HTML report (generated on demand)
├── package.json                      ← Project dependencies and run scripts
└── tsconfig.json                     ← TypeScript compiler settings
```

---

## 4. How the Framework Works — End to End

When you run `npm test`, the following happens in sequence:

```
npm test
    │
    ▼
wdio.conf.ts loads → createWdioConfig (shared factory, @igs/mobile-wdio)
    │
    ├── Chooses the platform
    │       PLATFORM set → use it; otherwise checks adb devices / idevice_id -l
    │       → 'android' | 'ios' | 'both'
    │
    ├── Detects the devices of that platform and builds their capabilities
    │       Android → androidCapabilities(device) (UiAutomator2 + APK)
    │       iOS     → iosCapabilities(device)     (XCUITest + IPA)
    │
    ├── Plans the run once (which device runs which specs / tests)
    │
    ├── Appium service starts automatically on port 4723
    │
    ├── Worker process(es) start
    │       Each worker = one spec file on one device
    │       Workers reuse the launcher's plan (no second device detection)
    │
    ├── beforeEach() → resetAppUnderTest()
    │       iOS:     terminateApp + launchApp (fresh state)
    │       Android: clearApp    + activateApp (fresh state)
    │
    ├── Test case runs
    │       Test calls BusinessFunction
    │       BusinessFunction calls PageObject methods
    │       PageObject uses locators for the current platform
    │
    ├── afterTest()
    │       On failure → screenshot attached to Allure
    │       Console logs attached to Allure
    │
    └── Allure results written to allure-results/
```

---

## 5. Platform Auto-Detection

**Where:** the shared factory `createWdioConfig` (`@igs/mobile-wdio`), called from
`config/wdio.conf.ts`. This repo's capability files only describe one device each.

The framework automatically detects which type of device is connected — no manual switching needed.
A `PLATFORM` value other than `android`, `ios` or `both` fails the run.

```
Device plugged in via USB
        │
        ▼
platform detection runs (unless PLATFORM is set)
        │
        ├── Runs: adb devices
        │       If output contains "device" line → hasAndroid = true
        │
        ├── Runs: idevice_id -l
        │       If output has a UDID → hasIos = true
        │
        └── Returns:
                hasAndroid + hasIos  → 'both'
                hasIos only          → 'ios'
                hasAndroid only      → 'android'
                Neither              → 'android' (default + warning)
```

### iOS Device Auto-Detection

Uses `idevice_id -l` to list connected iPhone/iPad UDIDs, then `ideviceinfo` to get:

- **UDID** — unique device identifier
- **ProductVersion** — iOS version (e.g. 26.2.1)
- **ProductType** — device model (e.g. iPhone14,7)

With no iOS device connected, one device is taken from `IOS_DEVICE_UDID` / `IOS_VERSION` /
`IOS_DEVICE_NAME` (CI / manual override).

### Android Device Auto-Detection

Uses `adb devices` to list connected, **authorised** devices (`unauthorized` / `offline` ones are
skipped), then `adb shell getprop` to get:

- **UDID** — serial number
- `ro.build.version.release` — Android version
- `ro.product.model` — device model (e.g. SM-A127F)

With no Android device connected, one device is taken from `DEVICE_UDID` / `ANDROID_VERSION` /
`DEVICE_NAME`.

---

## 6. Parallel Execution — How It Works

**Controlled by the `PARALLEL` env var** (`PARALLEL=true npm test`; default off).

### What Happens With PARALLEL off (Sequential)

```
Device 1 → runs every spec, one at a time
Device 2 → then runs every spec, one at a time
```

### What Happens With PARALLEL=true (Parallel, local devices)

Every device runs at the same time, each **one session at a time**. The work is shared out
**within each platform**, so each test runs once on Android and once on iOS:

```
Several spec files (round-robin):          One spec file (tests split evenly by TC ID):
Android 1 → a.spec, c.spec  ──┐            Android 1 → TC001, TC002  ──┐
Android 2 → b.spec          ──┤ parallel   Android 2 → TC003         ──┤ parallel
iPhone 1  → a.spec, b.spec, c.spec ─┘      iPhone 1  → TC001, TC002, TC003 ─┘
```

### How Test Splitting Works

With one spec file, the launcher reads the `[TC###]` ID at the start of each `it()` title, divides
the tests evenly across each platform's devices (group sizes differ by at most one), and gives
each device a mocha grep for its group. A device with nothing left to run isn't started:

```
// Example: 5 tests, 4 Android devices
Android 1 → grep: [TC001]|[TC002]
Android 2 → grep: [TC003]
Android 3 → grep: [TC004]
Android 4 → grep: [TC005]
```

This ensures:

- **No test runs twice on a platform** — give every test its own `[TC###]` and don't mention
  another test's ID in its title (a test without an ID is matched by its full title)
- **No device runs two sessions at once**
- **Total execution time ≈ the longest group**, not the sum of all

**BrowserStack (`EXECUTION_ENV=cloud`) is never split:** its devices are a coverage matrix, so
with `PARALLEL=true` each runs every spec at the same time.

---

## 7. Configuration Files Explained

### `config/wdio.conf.ts` — Master Control

A short file: this repo's settings for the shared factory `createWdioConfig` — the spec glob
(`apps/**/test/specs/**/*.spec.ts`), the test-ID format (`[TC###]`), the three capability
sources, timeouts (test 360 s, waits 10 s) and the Appium port (4723). Runs are switched with env
vars, never by editing the file:

| Switch           | Default       | Description                                                                         |
| ---------------- | ------------- | ----------------------------------------------------------------------------------- |
| `EXECUTION_ENV`  | `local`       | `local` = physical device, `cloud` = BrowserStack                                   |
| `PLATFORM`       | Auto-detected | Local: what's connected; cloud: `both`. `android` / `ios` / `both` to override      |
| `PARALLEL`       | off           | `true` = all devices run simultaneously (see §6)                                    |
| `TC_SPEC`        | the spec glob | Run a single spec file (repo-relative) — see [§14](#14-running-specific-test-cases) |
| `TC_GREP`        | —             | Which test case(s) to run, by title; brackets are literal (`[TC001]\|[TC002]`)      |
| `ZEPHYR_ENABLED` | off           | `true` = post results to Zephyr Scale                                               |

### `config/ios.capabilities.ts` — iOS Device Settings

| Capability         | Value                                                              | Purpose                                  |
| ------------------ | ------------------------------------------------------------------ | ---------------------------------------- |
| `platformName`     | `iOS`                                                              | Tells Appium this is iOS                 |
| `automationName`   | `XCUITest`                                                         | Use Apple's native driver                |
| `app`              | path to the app's `.ipa`                                           | IPA to install                           |
| `bundleId`         | `IOS_BUNDLE_ID` env, via `config/app.config.ts` (omitted if unset) | App identifier to launch                 |
| `noReset`          | `false`                                                            | Reinstall app each session               |
| `wdaLaunchTimeout` | `120000`                                                           | Time to wait for WebDriverAgent to start |

### `config/android.capabilities.ts` — Android Device Settings

| Capability       | Value                                                                                          | Purpose                      |
| ---------------- | ---------------------------------------------------------------------------------------------- | ---------------------------- |
| `platformName`   | `Android`                                                                                      | Tells Appium this is Android |
| `automationName` | `UiAutomator2`                                                                                 | Use Google's native driver   |
| `app`            | path to the app's `.apk`                                                                       | APK to install               |
| `appPackage`     | `ANDROID_APP_PACKAGE` env, via `config/app.config.ts` (omitted if unset → read from the .apk)  | App package name             |
| `appActivity`    | `ANDROID_APP_ACTIVITY` env, via `config/app.config.ts` (omitted if unset → read from the .apk) | Entry activity to launch     |

---

## 8. Page Objects — Locator Strategy

Page Objects are Layer 3 (`apps/<App>/pageObjects/`): a class per screen (or group of related
screens) that holds locators and the low-level interaction methods built on them. They never
contain assertions or business logic — that belongs in the Business Function layer above them.

Platform-specific locators (Android XPath/resource-id vs. iOS accessibility id) are kept in
per-platform locator maps within the Page Object, selected at runtime via the active session's
`platformName` capability — the same pattern for every app onboarded into this framework.

For the canonical Page Object pattern — locator-map shape, naming conventions, and worked
examples — see `WebdriverIO_Automation_Master_Prompt.md` Section 7.

---

## 9. Business Functions — What They Do

Business Functions are Layer 2 (`apps/<App>/businessFunction/`). They sit between test specs and
Page Objects, composing Page Object actions into a meaningful, reusable scenario (e.g. "log in",
"submit a form") and returning **actual UI values** for the spec to assert on — never a bare
`{ success: boolean }` (see AGENTS.md rule 3, No-False-Pass).

For the canonical Business Function pattern and worked examples, see
`WebdriverIO_Automation_Master_Prompt.md`'s Business Function section.

---

## 10. Test Cases

The framework is scaffolded with no app under test yet. This section will be repopulated with
real test cases once the first app is added under `apps/<App>/test/specs/`.

---

## 11. Test Data

The framework is scaffolded with no app under test yet. Test data conventions (JSON fixtures
under `apps/<App>/data/`, `@token` references, `getProfile()`/`resolveRandomPlaceholders()` for
reference data) are documented in AGENTS.md and `WebdriverIO_Automation_Master_Prompt.md`; this
section will show a worked example once the first app is added.

---

## 12. Utilities

### `utilities/utils/AppHelper.ts`

Central app reset utility used by all spec files.

| Export                | Usage                                       | What It Does                                                                                     |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `resetAppUnderTest()` | `await resetAppUnderTest()` in `beforeEach` | Auto-detects platform and resets SampleApp to fresh state                                        |
| `resetApp(bundleId)`  | `await resetApp('com.example.app')`         | Resets any app by its bundle/package ID                                                          |
| `getAppBundleId()`    | Used internally (async)                     | Per-platform ID from `config/app.config.ts`; Android falls back to the session's current package |

**Reset behaviour by platform:**

```
iOS:     mobile: terminateApp  → pause 1.5s → mobile: launchApp
Android: mobile: clearApp      → pause 1s   → mobile: activateApp
```

### `utilities/utils/PlatformHelper.ts`

```typescript
getPlatform(); // returns 'android' or 'ios'
```

Reads `browser.capabilities.platformName` from the active Appium session. Used by page objects to pick the correct locator set.

### `utilities/utils/ScreenshotManager.ts`

Automatically called in `afterTest` when a test fails. Captures the current screen and attaches it to the Allure report as a PNG image.

---

## 13. Step-by-Step: How to Run Tests

### Prerequisites

Before running for the first time, ensure the following are installed:

**On the Mac (required for iOS):**

```bash
brew install libimobiledevice   # idevice_id + ideviceinfo
brew install nodejs             # Node.js
xcode-select --install          # Xcode Command Line Tools
```

**Node.js packages:**

```bash
npm install -g appium
appium driver install xcuitest    # iOS driver
appium driver install uiautomator2 # Android driver
```

### First Time Setup

```bash
# 1. Clone / open the project
cd /path/to/appiumwdio

# 2. Install project dependencies (MUST be done on macOS — not copied from Windows)
npm install

# 3. Trust your device
#    iOS:     Connect iPhone → tap "Trust" on device
#    Android: Connect phone → enable USB Debugging → tap "Allow" on device
```

### Running Tests

```bash
# Run tests (platform auto-detected from connected device)
npm test
```

That's it. The framework handles everything else automatically.

---

## 14. Running Specific Test Cases

Use the **`TC_GREP`** env var — never edit `config/wdio.conf.ts`. It is matched against each
test's title, with `[` and `]` taken literally and `|` separating alternatives (Windows CMD:
`set "TC_GREP=…" && npm test`; PowerShell: `$env:TC_GREP="…"; npm test`).

### Run a Single Test Case

```bash
TC_GREP="[TC001]" npm test
```

### Run Multiple Specific Test Cases

```bash
TC_GREP="[TC001]|[TC002]|[TC003]" npm test
```

### Run a Range of Test Cases

Ranges such as `[1-5]` aren't available (the brackets are literal) — list the IDs:

```bash
TC_GREP="[TC001]|[TC002]|[TC003]|[TC004]|[TC005]" npm test
```

### Run All Test Cases

Leave `TC_GREP` unset.

`TC_GREP` also works with `PARALLEL=true`: the matching tests are then shared across the devices.
A CLI `--mochaOpts.grep` is applied by WebdriverIO as typed (brackets become a regex class) and
turns that sharing off — prefer `TC_GREP`.

### Change Which Spec File to Run

The spec file(s) come from, in this order: the `TC_SPEC` env var (repo-relative), a `--spec` CLI
flag (relative to where you run the command), then every spec matching
`apps/**/test/specs/**/*.spec.ts`. To run a single spec, set `TC_SPEC`:

```bash
# macOS / Linux
TC_SPEC=apps/<App>/test/specs/<feature>/<scenario>.spec.ts npm test

# Windows CMD
set "TC_SPEC=apps/<App>/test/specs/<feature>/<scenario>.spec.ts" && npm test

# Windows PowerShell
$env:TC_SPEC="apps/<App>/test/specs/<feature>/<scenario>.spec.ts"; npm test
```

Omit `TC_SPEC` (and any `--spec` flag) to run every spec matching the glob.

---

## 15. Allure Reports

### Generate and Open Report

```bash
# After running tests, generate the HTML report
npx allure generate allure-results --clean -o allure-report

# Open the report in browser
npx allure open allure-report
```

### What the Report Shows

- **Pass / Fail** status per test case
- **Console logs** captured during each test (attached as text file)
- **Screenshots** on failure (and at key steps)
- **Device info** — model, UDID, OS version per test
- **Allure steps** — each business function step is labelled
- **Environment** widget — which devices ran the suite

### Clean Old Results

```bash
rm -rf allure-results
```

---

## 16. Adding iOS Locators

When you have new iOS locators from Appium Inspector, add them to the `ios` block of the relevant
Page Object's locator map (see [§8](#8-page-objects--locator-strategy)) — the platform is picked
automatically at runtime, so **no other changes are needed** once the locator is added.

### How to Get Locators Using Appium Inspector

1. Open **Appium Inspector** (download from appium.github.io)
2. Connect to `http://127.0.0.1:4723` with the same capabilities as `ios.capabilities.ts`
3. Click the element on the screenshot
4. In the attribute panel, copy the **accessibility id** value
5. Prefix it with `~` when adding to the locator map

---

## 17. Troubleshooting

### iOS device not detected

```bash
idevice_id -l       # should show a UDID
ideviceinfo -u <UDID> -k ProductVersion  # should show iOS version

# If no output:
brew reinstall libimobiledevice
# Disconnect and reconnect device, tap "Trust"
```

### Android device not detected

```bash
adb devices         # should show device serial + "device"

# If "unauthorized":
# On the phone → tap "Allow USB Debugging"

# If not found:
adb kill-server && adb start-server
```

### Appium session fails to start on iOS

```bash
# Check XCUITest driver is installed
appium driver list --installed

# Install if missing
appium driver install xcuitest

# Verify WDA can be built (requires Xcode)
xcode-select -p     # should show Xcode path
```

### `Permission denied` error on npm test

```bash
chmod +x node_modules/.bin/wdio
```

### `esbuild` platform error

This happens when `node_modules` was installed on Windows and copied to Mac.

```bash
rm -rf node_modules package-lock.json
npm install         # reinstall natively on macOS
```

### App installed but not launching (iOS)

- Verify the **bundle ID** matches the IPA: unzip the IPA and check `Info.plist` → `CFBundleIdentifier`
- Ensure the device is **trusted** and **developer mode** is enabled (iOS 16+: Settings → Privacy & Security → Developer Mode)
- Check the IPA is **development signed** for the device's UDID

### Test fails on `waitForDisplayed` for iOS element

XCUITest sometimes marks an element as "not displayed" even when visible. Use `waitForExist` instead in the page object method. This is already handled for the PIN input fields.

---

_Framework maintained by the QA Automation team._
_Last updated: May 2026_

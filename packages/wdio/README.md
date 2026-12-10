# @igs/mobile-wdio

WebdriverIO helpers shared by the mobile app repos (Appium) and, from 0.11.0, the web app repos
(a desktop browser: [Web apps](#web-apps-desktop-browser-0110)). App identity (bundle IDs, app
paths, base URLs, credentials) stays in each repo and is passed in.

**ESM only** (an exception to AGENTS.md rule 7): `@wdio/globals` is ESM-only, and the mobile app
repos are ESM. Peer dependencies: `@wdio/globals`, `@wdio/allure-reporter`, `@wdio/reporter` and
`webdriverio` 9.21+ or 10, and `expect-webdriverio` 6.

| Export                                  | What                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `UICommands`                            | the page-object action layer: `generic*` commands with Allure steps (below)                                 |
| `captureGenericScreenshot(name, zoom?)` | saves + attaches a screenshot and returns its path (§8.1 pre-save screenshot)                               |
| `assert*` (19)                          | hard assertions — the test stops at the first failure (below)                                               |
| `softAssert*` (16)                      | soft assertions — record the failure, keep going, fail the test at its end (below)                          |
| `ZephyrReporter`                        | WDIO reporter: posts each test's result to Zephyr Scale during the run (below)                              |
| `configureSelfHealing(settings)`        | turns on self-healing locators for `UICommands` (off by default, below)                                     |
| `getPlatform()`                         | `"ios"` or `"android"` for the running session; page objects use it to pick platform-keyed locators         |
| `resetApp(id, opts)`                    | leaves the app freshly installed or with its data cleared, then launched (below)                            |
| `ScreenshotManager`                     | attaches base64 screenshots to the Allure report (`attachFailureScreenshot`, `attachSuccessScreenshot`)     |
| `configureScreenshots(settings)`        | global screenshot switch and the date-time strip (0.10.0, below); `screenshotsEnabled()`, `SCREENSHOTS_ENV` |
| `createWdioConfig(options)`             | the run config: device detection, splitting across devices, local Appium or BrowserStack (below)            |
| `createWebWdioConfig(options)`          | the web run config: local Chrome / Edge / Firefox, headed or headless, same reporting (0.11.0, below)       |
| `isWebSession()`                        | `true` in a desktop browser session (0.11.0); `getPlatform()` is for device sessions only                   |

## `createWdioConfig(options)`

Builds the app repo's WebdriverIO config. The app repo keeps a short `config/wdio.conf.ts` that
loads `.env` and states what is its own; the factory does the rest.

```ts
// config/wdio.conf.ts
import "dotenv/config";
import * as path from "node:path";
import { createWdioConfig } from "@igs/mobile-wdio";

export const config = createWdioConfig({
  rootDir: path.resolve(import.meta.dirname, ".."),
  specs: "apps/**/test/specs/**/*.spec.ts",
  testId: /\[TC\d+\]/, // the token in each it() title used to split one spec across devices
  capabilities: {
    android: (device) => ({ "appium:udid": device.udid /* app path, identity caps … */ }),
    ios: (device) => ({ "appium:udid": device.udid /* … */ }),
    cloud: [/* BrowserStack devices, each with platformName and appium:app */],
  },
  timeouts: { test: 360000, waitfor: 10000 },
  local: { appiumPort: 4723, freeStaleAppiumPort: true },
});
```

Every option is required (no defaults: each repo states its own). `import.meta.dirname` needs
Node 20.11 or later. The app repo installs what the config runs on: `@wdio/cli`,
`@wdio/local-runner`, `@wdio/mocha-framework`, `@wdio/spec-reporter`, `@wdio/allure-reporter`,
`@wdio/appium-service` and `appium` (with its drivers) for local runs, and
`@wdio/browserstack-service` for cloud runs.

| Env switch                                          | Effect                                                                                                            |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `EXECUTION_ENV`                                     | `local` (default, also when blank; Appium on `appiumPort`) or `cloud` (BrowserStack); anything else fails         |
| `PLATFORM`                                          | `android`, `ios` or `both`. Local default: what's connected (`adb`, `idevice_id`); cloud default: `both`          |
| `PARALLEL`                                          | `true`: one session per device at once                                                                            |
| `TC_SPEC` / `--spec <file>`                         | run one spec file (`TC_SPEC` relative to `rootDir`; `--spec` relative to the working directory, as WDIO reads it) |
| `TC_GREP`                                           | filter tests by title; `[` and `]` are literal, so `[TC001]\|[TC002]` works; combines with splitting              |
| `--mochaOpts.grep`                                  | applied by WDIO as typed (brackets are regex), over every device's grep — so it turns splitting off               |
| `ZEPHYR_ENABLED`                                    | `true` adds `ZephyrReporter`                                                                                      |
| `BROWSERSTACK_USERNAME` / `BROWSERSTACK_ACCESS_KEY` | required for `cloud`; the run fails early without them                                                            |

**Splitting work (local, `PARALLEL=true`, more than one device).** Several spec files: each
platform's devices share them round-robin (`wdio:specs`), so every file runs once per platform.
One spec file: each platform's devices share its tests evenly (sizes differ by at most one)
through mocha `grep` on each test's ID token. A device left with nothing to run is not started,
and each physical device runs one session at a time (`wdio:maxInstances: 1`), so a device with
two specs runs them one after the other. The launcher decides once and hands the plan to its
workers (env `IGS_WDIO_RUN_PLAN`), so workers never detect devices again.

- **BrowserStack is never split:** its devices are a coverage matrix, so with `PARALLEL=true`
  each one runs every spec at the same time.
- **Test titles:** splitting reads the string-literal titles of `it()` / `it.only()`. Give each
  test its own ID token and mention no other test's token in its title — mocha greps the full
  title, so `[TC002] needs [TC001]` also runs on `[TC001]`'s device. A test without a token is
  matched by its whole title (it still runs, once). `it.skip` and generated titles aren't read.

**Report.** Allure's Environment lists the execution mode, platform and every device; each test
gets `device` / `udid` / `os_version` labels, its console output (including `log.*`) as a
"Console Log" attachment, and a screenshot when it fails. `allure-results` is cleaned before
each run. WebdriverIO's own command steps are off (`disableWebdriverStepsReporting`, 0.8.0):
they attach each request's body, so a typed password was in the report (`elementSendKeys`)
whatever UICommands masked; UICommands' steps name every action instead.

**`freeStaleAppiumPort`.** Before a local run, stops the process **listening** on `appiumPort`
(`lsof -sTCP:LISTEN`, so connected clients such as Appium Inspector are never touched) and only
if its command line contains "appium" (macOS / Linux; skipped on Windows, logged at debug level
only). Anything else listening there is reported, not killed.

**One test by ID.** Pass the title's bracketed token to `TC_GREP`: `TC_GREP="[PROJ-12-TC01]"`;
several as `[PROJ-12-TC01]|[PROJ-12-TC03]`. The brackets make it exact: the bare ID, or two IDs
inside one pair (`[A|B]`), also match a longer ID such as `[PROJ-12-TC010]`. POSIX shells:
`TC_GREP="[PROJ-12-TC01]" npx wdio run …`; PowerShell:
`$env:TC_GREP="[PROJ-12-TC01]"; npx wdio run …`.

The pieces are exported too: `detectAndroidDevices`, `detectIosDevices`, `resolvePlatform`,
`findSpecFiles`, `extractTests`, `extractTestIds`, `splitEvenly`, `dealRoundRobin`, `userGrep`,
`createConsoleCapture`.

## Web apps (desktop browser, 0.11.0)

A web app repo uses the same layers, `UICommands`, assertions, screenshots and `ZephyrReporter`
as a mobile one; only the run config and a few commands differ. Its `config/wdio.conf.ts`:

```ts
import "dotenv/config";
import * as path from "node:path";
import { createWebWdioConfig } from "@igs/mobile-wdio";

export const config = createWebWdioConfig({
  rootDir: path.resolve(import.meta.dirname, ".."),
  specs: "apps/**/test/specs/**/*.spec.ts",
  baseUrl: process.env.BASE_URL ?? "", // required: an absolute http(s) URL
  timeouts: { test: 120000, waitfor: 10000, pageLoad: 30000 },
  window: { width: 1440, height: 900 },
  // capabilities: { chrome: { acceptInsecureCerts: true } }, // optional extras per browser
});
```

Every option except `capabilities` is required. WebdriverIO 9 finds an installed browser (or
downloads one) and starts its driver: no Appium, no driver service. Install `@wdio/cli`,
`@wdio/local-runner`, `@wdio/mocha-framework`, `@wdio/spec-reporter` and `@wdio/allure-reporter`.

| Env switch                  | Effect                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| `BROWSER`                   | `chrome` (default), `edge` or `firefox`; a comma list (`chrome,firefox`) runs every spec in each |
| `HEADLESS`                  | `true` / `false`; unset: headless only when `CI` is set                                          |
| `WORKERS`                   | spec files run at once per browser (default 1)                                                   |
| `TC_SPEC` / `--spec <file>` | one spec file, as for mobile                                                                     |
| `TC_GREP`                   | filter tests by title, `[` and `]` literal, as for mobile                                        |
| `ZEPHYR_ENABLED`            | `true` adds `ZephyrReporter`                                                                     |
| `EXECUTION_ENV`             | `local` only for now; `cloud` throws (a browser grid is not wired yet)                           |

**Report.** Allure's Environment lists the browsers, headless mode and base URL; each test gets
`browser` / `browser_version` labels, its console output and a failure screenshot, as on mobile.

**Commands.** Every `UICommands` command that works in a web view works in a desktop browser
(the "Web view" column below). Added for web pages:

| Command                                                                 | Does                                                                               |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `genericOpenUrl(url, d?)`                                               | `browser.url`: a path resolves against `baseUrl`; then wait for the page's element |
| `genericRefresh(d?)`                                                    | reload the page                                                                    |
| `genericGetUrl(d?)` / `genericGetTitle(d?)` → `string`                  | the current URL / title                                                            |
| `genericGetAttribute(el, name, d?)` → `string \| null`                  | an attribute; `null` when the element has none                                     |
| `genericSelectByVisibleText(el, text, d?)`                              | `<select>` option by its visible text                                              |
| `genericUploadFile(el, filePath, d?)`                                   | put a local file into a file `<input>`; a missing file throws first                |
| `genericDragAndDrop(source, target, d?)`                                | drag one element onto another                                                      |
| `genericSwitchToWindow({ title?, url?, timeout? }, d?)`                 | switch to the window / tab whose title or URL matches; waits for it to open        |
| `genericSwitchToFrame(frameEl, d?)` / `genericSwitchToMainDocument(d?)` | into an `<iframe>`; back to the top-level document                                 |

**Device-only commands** throw `… needs a mobile device session (Appium)` in a desktop browser:
`genericHideKeyboard`, `genericSwipe`, `genericLongPress`, `genericSetOrientation`,
`genericBackgroundApp`, `genericSwitchToWebView`, `genericSwitchToNative`. `resetApp` and the
device detection are mobile only. **Self-healing** heals native screens only, so it is a no-op in
a web run for now.

## UICommands

The commands and signatures are the ones the master prompt's §8 lists. Page objects call them
instead of raw element commands (rule R7), and the `description` argument is their only logging
(rule R10). Each command runs in an Allure step named `<Command> - <description> (<selector>)`,
attaches the selector as "Locator" before it acts and what it read as "Output", and on failure
attaches "Called from" (the Page Object, Business Function and test lines that called it, read
before the step starts: an error thrown inside an Allure step has lost them) and a screenshot,
then rethrows the original WebdriverIO error. `igs-analyze-run` reads these attachments to
name where a failure happened. Nothing returns a made-up success flag: actions return `void`,
reads return what the app showed.

**Masking.** A typed value shows as `******` in the step name when `{ sensitive: true }` is
passed, when the description or selector says password / passcode / secret / token / OTP / PIN /
API key, or when the field is a password field (Android `password="true"`, iOS
`XCUIElementTypeSecureTextField`, web view `type="password"`; checked for at most 1 s before the
step). An "Output" whose step name says so is masked the same way.

The selector in a step name is the `$()` result's `selector`, awaited: before 0.8.0 a `$()`
result that was not awaited yet showed as `[object Promise]` (in the step, and in what
self-healing was given).

| Command                                                                                | Does                                                                                     |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `genericClick(el, d?)` / `genericDoubleClick`                                          | tap / double-tap (see the context table)                                                 |
| `genericSetValue(el, value, d?, { sensitive? })`                                       | replace the value; shows `******` in the report when masked (see Masking)                |
| `genericClearValue(el, d?)`                                                            | clear the value                                                                          |
| `genericSelectByValue(el, value, d?)`                                                  | pick an option by value (see the context table)                                          |
| `genericSelectCustomDropdown(el, optionText, d?)`                                      | open, wait for the option with exactly that text, pick it                                |
| `genericSelectCheckbox` / `genericDeselectCheckbox` `(el, d?)`                         | click only if needed, then wait until the state reads right (or throw)                   |
| `genericMoveTo(el, d?)`                                                                | hover (web views only; touch screens have no hover)                                      |
| `genericKeyPress(key, d?)`                                                             | `browser.keys(key)`; a string or an array                                                |
| `genericWaitForDisplayed` / `genericWaitForHidden` `(el, timeout?, d?)`                | wait; `timeout` defaults to the runner's `waitforTimeout`                                |
| `genericGetText` / `genericGetValue` `(el, d?)` → `string`                             | the element's text / value, untrimmed                                                    |
| `genericIsDisplayed` / `genericIsEnabled` / `genericIsSelected` `(el, d?)` → `boolean` | the state right now, no wait (visibility gates)                                          |
| `genericScreenshot(d?)`                                                                | attach a screenshot (throws if it can't take one)                                        |
| `captureGenericScreenshot(name, zoomLevel = 1)` → `string`                             | save to `screenshots/<D_Mon_YYYY>/<name>_<YYYYMMDD_HHMMSS>.png`, attach, return the path |

**Added in 0.5.0** — gestures, keyboard, context, alerts and condition waits:

| Command                                                                                | Does                                                                                                         |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `genericTypeSequentially(el, text, d?, { sensitive? })`                                | one `addValue` per character (PIN / OTP boxes); appends                                                      |
| `genericHideKeyboard(d?)`                                                              | close the on-screen keyboard if it is showing                                                                |
| `genericScrollIntoView(el, d?, { direction?, maxScrolls?, scrollableElement? })`       | native: swipe until displayed (default down, 10 swipes), throws if it never shows; web view: browser scroll  |
| `genericSwipe(direction, d?, { percent?, duration?, scrollableElement? })`             | swipe the screen / an element; `direction` is the way the finger moves (`"up"` reveals content further down) |
| `genericLongPress(el, d?, durationMs = 1500)`                                          | press and hold                                                                                               |
| `genericSetOrientation("PORTRAIT" \| "LANDSCAPE", d?)`                                 | rotate, then wait until the device reports it                                                                |
| `genericBackgroundApp(seconds, d?)`                                                    | `mobile: backgroundApp` — send to background, bring back (resume / timeout checks)                           |
| `genericSwitchToWebView({ title?, url?, timeout? }, d?)` / `genericSwitchToNative(d?)` | into the matching web view (exact string or RegExp), or the first one; back to `NATIVE_APP`                  |
| `genericAcceptAlert` / `genericDismissAlert` `(timeout = 10000, d?)` → `string`        | wait for an alert, accept / dismiss it, **return its text**; throws if none opens                            |
| `genericIsDisplayedWithin(el, timeout, d?)` → `boolean`                                | displayed within `timeout` ms; `false` on timeout, any other error still throws                              |
| `genericWaitForLoaderGone(loader, timeout?, d?, { appearTimeout = 2000 })`             | a loader that never shows is fine; one **still showing** after `timeout` fails                               |
| `genericWaitForEnabled(el, timeout?, d?)`                                              | wait until enabled                                                                                           |
| `genericWaitForText(el, expected, timeout?, d?, { containing? })` → `string`           | wait until the trimmed text equals (or contains) `expected`; returns it; a timeout names the last text       |

`genericWaitForDisplayed` belongs once per state transition (screen load, modal open), not
before every action (§8.0); WebdriverIO's own commands already wait for the element to exist.

**No masked failures.** `genericIsDisplayedWithin` and `genericWaitForLoaderGone` turn only
their own timeout into an answer; a lost session or crashed driver still fails the step. Unlike
the web framework's `waitForSpinnerGone`, a loader that never goes away is a failure, not "done".
The gestures use WebdriverIO's built-in mobile commands (`scrollIntoView`, `swipe`, `longPress`,
`switchContext`), which need Appium 2 with the UiAutomator2 / XCUITest drivers.

**Native screens and web views.** A few commands pick their implementation by the session's
context (`browser.isNativeContext`):

| Command                       | Android native                            | iOS native                            | Web view                                |
| ----------------------------- | ----------------------------------------- | ------------------------------------- | --------------------------------------- |
| `genericDoubleClick`          | `mobile: doubleClickGesture`              | `mobile: doubleTap`                   | mouse double-click                      |
| `genericSelectByValue`        | throws: use `genericSelectCustomDropdown` | picker wheel `setValue`               | `<select>` option by `value`            |
| `genericSelectCustomDropdown` | `UiSelector().text("…")`                  | predicate `label == "…"`              | XPath exact `text()`                    |
| checkbox state                | `checked` attribute                       | switch `value` "1"/"0", else selected | selected                                |
| `captureGenericScreenshot`    | zoom ignored                              | zoom ignored                          | page zoomed for the shot, then restored |

In an app repo, the shim keeps the import path the master prompt uses:

```ts
// utilities/web/uiCommands.ts
export { UICommands, captureGenericScreenshot } from "@igs/mobile-wdio";
```

## Screenshots: date-time strip and global switch (0.10.0)

```ts
// config/wdio.conf.ts (runs in every worker), before tests run
import { configureScreenshots } from "@igs/mobile-wdio";

configureScreenshots({
  screenshots: true, // global switch, default true; env UI_SCREENSHOTS overrides it
  screenshotTimestamp: true, // date-time strip below every screenshot, default true
});
```

Every screenshot the package takes (UICommands, the assertions, `ScreenshotManager`, the config's
failure hook) goes through these settings; no change to specs or page objects.

- **`screenshotTimestamp`**: a dark strip is added **below** the screenshot (the image grows; the
  screen is not covered) reading e.g.
  `2026-11-30 16:22:41 ASIA/CALCUTTA (UTC+05:30) | 2026-11-30 10:52:41 UTC` (UTC only on a machine
  whose zone is UTC, as most CI runners are). The time is the test machine's, taken when the
  screenshot is attached; the device's own status-bar clock stays in the image as the device shows
  it. Drawn by `stampPng` from `@igs/mobile-core/screenshotStamp` (pure Node, no image library).
- **`screenshots`**: `false` skips every success screenshot (an assertion's `screenshot` argument,
  `genericScreenshot`, `captureGenericScreenshot` (returns `""`), `ScreenshotManager`'s success
  screenshots), even where the call asks for one. **Failure screenshots are always taken.**
  `UI_SCREENSHOTS=false` (or `0`/`off`) turns them off for one run or CI job; `true` back on.

There is no desktop capture on mobile: the device screenshot already shows the device's clock.

## Assertions

The names and signatures are the ones the master prompt's §9 lists. Each check runs inside an
Allure step, logs actual vs expected when it fails, and attaches a screenshot: always on failure,
on success when the last argument (`screenshot`) is `true`. A failure (hard or soft) also
attaches "Called from": the test or helper line that asserted, which `igs-analyze-run` follows
to the Business Function the value came from. Specs import them through the app
repo's `utilities/web/assertCommands.ts` shim, never `expect()` directly (raw `expect()` leaves no
Allure evidence).

| Hard assert (throws)                                               | Checks                                |
| ------------------------------------------------------------------ | ------------------------------------- |
| `assertVisible(el, description)` / `assertHidden(…)`               | element displayed / not displayed     |
| `assertTextEquals(el, expected, …)` / `assertTextContains`         | element text exact / contains         |
| `assertValueEquals(el, expected, …)`                               | input value exact                     |
| `assertSelected` / `assertEnabled` / `assertDisabled`              | element state                         |
| `assertUrlContains(expected, …)`                                   | current URL (web-view contexts only)  |
| `assertTextEqualsDirectly(actual, expected, …)`                    | captured string, exact (both trimmed) |
| `assertToBe(actual, expected, …)`                                  | any value, `===`                      |
| `assertToContain` / `assertToBeGreaterThan` / `assertToHaveLength` | substring / number / length           |
| `assertValueContains(el, expected, …)` _(0.5.0)_                   | input value contains                  |
| `assertValueIsNotEmpty(el, …)` _(0.5.0)_                           | input value not blank                 |
| `assertToMatch(actual, pattern, …)` _(0.5.0)_                      | regex; a string is a regex source     |
| `assertToBeTruthy(actual, …)` _(0.5.0)_                            | truthy                                |
| `assertAllValuesPresent(actual, values[], …)` _(0.5.0)_            | contains every value; names missing   |

| Soft assert (records, continues)                                                            | Checks                             |
| ------------------------------------------------------------------------------------------- | ---------------------------------- |
| `softAssertTextEquals(el, expected, description)`                                           | element text exact                 |
| `softAssertTextContains(actual, expected, …)`                                               | captured string contains (trimmed) |
| `softAssertToBe(actual, expected, …)`                                                       | any value, `===`                   |
| `softAssertVisible` / `Hidden` / `Enabled` / `Disabled` / `Selected` `(el, …)` _(0.5.0)_    | element state                      |
| `softAssertValueEquals` / `ValueContains` `(el, expected, …)` / `ValueIsNotEmpty` _(0.5.0)_ | input value                        |
| `softAssertToBeGreaterThan` / `ToHaveLength` / `ToMatch` / `ToBeTruthy` _(0.5.0)_           | as the hard assert                 |
| `softAssertAllValuesPresent(actual, values[], …)` _(0.5.0)_                                 | contains every value               |

**Element asserts wait** for their condition (expect-webdriverio's `wait`, default from the
runner's `waitforTimeout`) before they fail, so a page object needn't wait first. Value asserts
compare what the Business Function already returned.

**Soft asserts need one line in `wdio.conf.ts`.** They record failures with `expect.soft`;
expect-webdriverio's `SoftAssertionService` then marks the test failed at its end when any soft
assertion failed. Without the service, a failed soft assert is logged and attached but the test
still passes:

```ts
// config/wdio.conf.ts
import { SoftAssertionService } from "expect-webdriverio";

export const config = {
  // …
  services: ["appium", [SoftAssertionService, {}]], // keep the repo's other services
};
```

In an app repo, the shim keeps the import path the master prompt uses. It re-exports the
assertions **by name**: an `export *` would also hand specs `UICommands`, which the master
prompt's import map forbids in tests.

```ts
// utilities/web/assertCommands.ts
export {
  assertAllValuesPresent,
  assertDisabled,
  assertEnabled,
  assertHidden,
  assertSelected,
  assertTextContains,
  assertTextEquals,
  assertTextEqualsDirectly,
  assertToBe,
  assertToBeGreaterThan,
  assertToBeTruthy,
  assertToContain,
  assertToHaveLength,
  assertToMatch,
  assertUrlContains,
  assertValueContains,
  assertValueEquals,
  assertValueIsNotEmpty,
  assertVisible,
  softAssertAllValuesPresent,
  softAssertDisabled,
  softAssertEnabled,
  softAssertHidden,
  softAssertSelected,
  softAssertTextContains,
  softAssertTextEquals,
  softAssertToBe,
  softAssertToBeGreaterThan,
  softAssertToBeTruthy,
  softAssertToHaveLength,
  softAssertToMatch,
  softAssertValueContains,
  softAssertValueEquals,
  softAssertValueIsNotEmpty,
  softAssertVisible,
  type AssertElement,
} from "@igs/mobile-wdio";
```

## Self-healing locators (decision A13)

`UICommands` can recover from a locator that no longer finds its element. It is **off** until the
repo calls `configureSelfHealing` (settings, modes, the AI backend and what is sent are in
`@igs/mobile-core`'s README, "Self-healing locators"):

```ts
// utilities/web/uiCommands.ts (once, before tests run)
import { configureSelfHealing } from "@igs/mobile-wdio";
import { createAnthropicHealer } from "@igs/mobile-core/healing/anthropic";

configureSelfHealing({
  mode: "off",
  backend: createAnthropicHealer({ model: "claude-sonnet-5-5" }),
});
```

- **Which commands heal:** every action or read on a target element — `genericClick`,
  `genericDoubleClick`, `genericSetValue`, `genericClearValue`, `genericTypeSequentially`,
  `genericSelectByValue`, `genericSelectCustomDropdown` (its first tap), `genericMoveTo`,
  `genericSelectCheckbox`, `genericDeselectCheckbox`, `genericScrollIntoView`, `genericLongPress`,
  `genericGetText`, `genericGetValue`. **Never** a wait (`genericWaitFor*`, so the page object's
  gate wait still fails on a missing element), a state check (`genericIs*`) or an assertion.
- **When:** only for the error WebdriverIO raises when a locator finds nothing ("element wasn't
  found"). An element that is found but can't be used (not interactable, disabled) is not a
  locator problem and is never healed, and neither is anything in a web view: **native screens
  only**.
- **How:** it reads the screen's page source (`browser.getPageSource()`), keeps the visible
  elements with an identifier, text or tap target (typed text and passwords never), ranks them by
  the step's words (best 50), and asks the backend. The proposal is **verified** on the live
  screen: its selector must match exactly one element and that element must be displayed within
  5 s, else it is never used.
- **`suggest`:** the step still fails with its own error; the verified proposal is attached to
  the report ("[self-healing] suggestion"), tagged `self-healing-suggestion`, and logged.
- **`heal`:** the step retries once with the verified element, tagged `self-healed`, and the
  report says it is **not a clean pass**. Local runs only: in CI (`CI`, `CODEBUILD_BUILD_ID` or, on the AWS Device Farm test host, `DEVICEFARM_TEST_PACKAGE_PATH` is set) it runs as `suggest`.
- **Never written back.** A suggestion or heal is evidence; the fix is a page-object change made
  through `igs-heal-test-scripts`, then a PR. The audit gate blocks a committed `heal` mode (C1.6).
- **Off means off:** with healing off, `UICommands` behaves exactly as before and the page
  source is never read.

## `ZephyrReporter`

A WDIO reporter that posts each test's result to Zephyr Scale while the run goes, through
`ZephyrHelper` from `@igs/mobile-core/zephyr` (settings and title matching: that
package's README). Per worker, the first test event starts the cycle (or picks up
`ZEPHYR_CYCLE_KEY`); a test start adds its case as Not Executed → In Progress; pass / fail /
skip posts the final status.

WDIO doesn't await reporter hooks, so the posts run through one queue in event order, and the
reporter's `isSynchronised` stays false until the queue is empty: WDIO waits for the last posts
(up to `reporterSyncTimeout`) before the worker exits, so no result is lost at the end of a run.

Each WDIO worker has its own reporter, so each spec file gets its own cycle unless
`ZEPHYR_CYCLE_KEY` names one to share.

In an app repo, WDIO loads the reporter by path, so a one-line file gives it the default export:

```ts
// reporters/zephyrReporter.ts
export { ZephyrReporter as default } from "@igs/mobile-wdio";
```

## `resetApp(bundleId, { cloud, iosAppPath })`

| Platform / where | What it does                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Android (both)   | `mobile: clearApp`, then `activateApp`                                                   |
| iOS, cloud       | `terminateApp` (ignored if not running), then `activateApp`                              |
| iOS, local       | `mobile: removeApp`, reinstall `iosAppPath` with `ideviceinstaller`, `mobile: launchApp` |

Its short pauses are OS lifecycle waits (uninstall, install, launch settling) with no app UI to
wait on: the bounded hard-wait exception in AGENTS.md rule 5, each marked `audit-allow: C4.1`.

In an app repo, a small wrapper supplies the app's identity:

```ts
// utilities/utils/AppHelper.ts
import { getPlatform, resetApp } from "@igs/mobile-wdio";
import { ANDROID_APP, IOS_APP } from "../../config/app.config.js";

export async function resetAppUnderTest(): Promise<void> {
  const bundleId = getPlatform() === "ios" ? IOS_APP.bundleId : ANDROID_APP.appPackage;
  await resetApp(bundleId, {
    cloud: process.env.EXECUTION_ENV === "cloud",
    iosAppPath: IOS_APP.path,
  });
}
```

## Verification

`npm test -w @igs/mobile-wdio` builds, then runs the built helpers against a fake
browser set through `@wdio/globals`' `_setGlobal`, and once against a **real** WebdriverIO run:
`run-analysis.test.mjs` runs the fixture app in `test/fixtures/run-analysis/` (Page Object →
Business Function → spec, planted failures) under `@wdio/cli` + mocha + `@wdio/allure-reporter`
in headless Chrome (no device; it needs Chrome, and WebdriverIO fetches the matching
chromedriver), then `igs-analyze-run` over the results. It checks what fakes cannot: the
reporter's real output shape, "Locator" / "Called from", that a `$()` selector is named (never
`[object Promise]`), assertion tracing to the Business Function field, and that the typed
password appears in no file of `allure-results/`.

**On a real Android device (opt-in, not in `npm test` or CI):**
`npm run test:device -w @igs/mobile-wdio` runs `test/device/android-settings/`
against Android Settings through Appium + UiAutomator2 and checks the analyzer on that run: a
native accessibility-id element not found (Appium's message, Page Object, Business Function,
locator), an assertion on a value read from the native screen, `UiSelector` selectors named in
steps, and a PIN typed into the "set a screen lock" PIN field (`password="true"`) masked in the
step and in no file of `allure-results/` (nothing is confirmed, so no lock is set). Needs Appium
on `APPIUM_HOST:APPIUM_PORT` (default `127.0.0.1:4723`) started with `--relaxed-security` (the
PIN screen opens by intent through `mobile: shell`) and a booted device `ANDROID_UDID` (default
`emulator-5554`); without Appium it fails, never skips. Verified 2026-10-16 on a Pixel 7 API 34
emulator, Appium 2.4.1, UiAutomator2 2.42.0. iOS is not covered (needs macOS / BrowserStack). The healing tests (no device, no AI) cover the
page-source reader and what it leaves out, the ranking, every selector a proposal builds,
verification, and `UICommands` in each mode: `off` reads and sends nothing, `suggest` records and
still fails, `heal` retries with the verified element (and runs as `suggest` in CI), a found-but-
unusable element, a wait and a web view never heal, and a cached heal costs one AI call. The rest: the platform switch, every `resetApp` path
(including the local-iOS check that fails before touching the device), and a screenshot attach
with no reporter running. The assertion tests use the real expect-webdriverio with fake
elements: every hard assert passes on a match and throws on a mismatch, a failure attaches a
screenshot and a pass only when asked, element asserts wait for a late change and fail when it
never comes, and soft asserts record three failures without throwing until
`expect.assertSoftFailures()`. The UICommands tests record Allure steps with
`allure-js-commons`' message runtime and check every command's element call, step name and
"Output" attachment, the failure screenshot (and that a failing screenshot never hides the
command's error), value masking, each native / web-view branch, the checkbox "click didn't
change the state" error, and the saved screenshot file. For the 0.5.0 commands they also
check that `genericIsDisplayedWithin` returns `false` only on its own timeout (a lost session
still throws), that `genericWaitForLoaderGone` passes for a loader that never shows or goes and
fails for one still showing, that alerts return their text and throw when none opens, and that a
`genericWaitForText` timeout names the last text seen. The 0.5.0 assertions are checked to pass
on a match and to throw (hard) or record without throwing (soft, 13 failures) on a mismatch. The Zephyr reporter tests use a slow
fake helper: the cycle starts once, posts keep event order, `isSynchronised` stays false until
the last post is done, an error doesn't stop the queue, and a disabled helper is never called.
The `createWdioConfig` tests (`config.test.mjs`) use fake shell commands and a temporary spec
tree: device parsing (unauthorised / offline / CRLF), platform choice, required options, local
and BrowserStack configs, every splitting case (5 tests on 4 devices is 2/1/1/1 and each test
matches exactly one worker; 2 tests on 4 devices starts 2; 3 specs on 2 devices runs all 3,
one session per physical device), `TC_SPEC`, `TC_GREP` matched against whole titles, a test
without an ID running once, a CLI `--mochaOpts.grep` turning the split off, a CLI `--spec`
resolved from the working directory, a worker reusing the launcher's plan without any shell
call, BrowserStack never split, early cloud failures, the Allure environment, the Zephyr switch,
the port clean-up (only the Appium listener; never on Windows) and the console capture. A real
WDIO run — on a device or BrowserStack — happens in the app repo; `@wdio/cli` and the local
runner aren't installed here.

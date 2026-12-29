# @igs/mobile-healing

Self-healing locators (decision A13), **opt-in**: a step whose element doesn't appear can ask an AI
for a replacement locator, verified on the screen before use. Off by default; `heal` never runs in CI.

**Since 0.1.0 its own package** (IGS review CW-032). Until core 0.17.x the healer was
`@igs/mobile-core/healing` and the WebdriverIO half lived in `@igs/mobile-wdio`, so every
repo carried it (and its optional AI SDK) whether it used healing or not. Now the WebdriverIO
package only has a hook (`setElementRecovery` in `@igs/mobile-wdio`); importing `@igs/mobile-healing/wdio`
registers self-healing there. Without that import, a missing element fails the step exactly as
before.

| Entry                           | What                                                                     |
| ------------------------------- | ------------------------------------------------------------------------ |
| `@igs/mobile-healing`           | the runner-neutral healer: settings, sanitizing, prompt, cache, heal log |
| `@igs/mobile-healing/anthropic` | the Anthropic backend (needs `@anthropic-ai/sdk`, an optional peer)      |
| `@igs/mobile-healing/wdio`      | the WebdriverIO half; **importing it registers the hook** (ESM only)     |

## Turning it on in an app repo

1. Get client/security approval first: page snapshots go to an outside AI (STATUS.md A13).
2. Add this package (and `@anthropic-ai/sdk` for the Anthropic backend) to the repo.
3. Configure it once, where every worker loads it:

```ts
// the repo's WebdriverIO config or its UICommands wrapper (loaded in every worker), once
import { configureSelfHealing } from "@igs/mobile-healing/wdio";
import { createAnthropicHealer } from "@igs/mobile-healing/anthropic";

configureSelfHealing({
  mode: "suggest",
  backend: createAnthropicHealer({ model: "claude-opus-5" }), // each repo picks its model
});
```

Add `.igs-healing/` to `.gitignore`. `IGS_SELF_HEALING_MODE=off|suggest|heal` overrides the
mode for one run; CI sets it to `off` or runs `heal` as `suggest`.

## The healer (`@igs/mobile-healing`)

The runner-neutral half of self-healing on mobile. When a step's element can't be found, the runner
layer (`@igs/mobile-wdio`, which `UICommands` uses: see that package's README) reads the
screen's page source into evidence. This module then:

1. **Sanitizes** the evidence: secrets (Bearer tokens, JWTs, `password=…` pairs), emails and runs
   of 4+ digits are masked in every text field (the screen name, the step, the failed selector,
   each candidate's id, text and hint). Person and site names are **not** masked: a repo adds its
   own `redact` function for them. It runs first and the default masking runs on its result, so it
   can only mask more. The healer is grounded against the sanitized copy.
2. **Reuses a verified proposal** from the cache if one exists. The cache key is the platform, the
   screen, the failed selector and the step description; entries last 24 h by default.
3. **Asks the backend** for one replacement locator. The reply is constrained to a JSON schema,
   then parsed and validated. Every call goes to the usage tracker (`operation: "heal-locator"`,
   `phase: "self-healing"`), so it shows on the usage dashboard with its cost.
4. **Rejects** a reply that names no candidate, uses a value that isn't in the snapshot, or uses a
   strategy that doesn't exist on the platform (`isGrounded`). Nothing here throws for a healer
   problem: the caller always gets `{ ok: false, reason }` and then rethrows the step's original
   error.

The proposal is one of seven strategies, each a WebdriverIO selector (master prompt §6.3):
`accessibilityId` (`~id`), `resourceId` and `uiSelector` (Android), `predicate` and `classChain`
(iOS), `text` (an exact visible-text match, per platform) and `xpath`. The runner layer then checks
that the selector matches exactly one displayed element, and records the outcome in the heal log
(`<dir>/heal-log.jsonl`).

**What leaves the machine** is a structural snapshot: element types, resource ids, accessibility
ids, short visible text and hints, state and bounds. Text a person typed is never collected (an
Android `EditText`'s `text`, a password field, an iOS `value`).

**Modes** (decision A13):

| Mode      | On a missing element                                                                                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `off`     | Default, and the mode whenever `configureSelfHealing` is never called. The step fails as today, and the screen is not even read                                                                 |
| `suggest` | The step still **fails**; the verified proposal is attached as evidence for `igs-diagnose-failure`                                                                                              |
| `heal`    | The step continues with the verified proposal, and the test is flagged as healed. **Local only**: when `CI`, `CODEBUILD_BUILD_ID` or `DEVICEFARM_TEST_PACKAGE_PATH` is set it runs as `suggest` |

`IGS_SELF_HEALING_MODE=off|suggest|heal` overrides the mode for one run, so a repo that ships
`off` can be switched on per run.

```ts
// utilities/web/uiCommands shim (once, before tests run)
import { configureSelfHealing } from "@igs/mobile-wdio";
import { createAnthropicHealer } from "@igs/mobile-healing/anthropic";

configureSelfHealing({
  mode: "off", // "suggest" once the client has approved it
  backend: createAnthropicHealer({ model: "claude-sonnet-5-5" }), // each repo picks its model
});
```

The **Anthropic backend** lives on its own subpath and uses the official SDK, `@anthropic-ai/sdk`.
That SDK is an **optional peer dependency**: only a repo that imports `/healing/anthropic` installs
it, and `/healing` itself never loads it. The API key is read the SDK's usual way
(`ANTHROPIC_API_KEY`); without one a heal fails quietly and the step fails with its own error. A
refusal, a cut-off reply or an HTTP error counts as a failed heal. Another backend can be added
if the client requires one (`HealerBackend` has one method, `complete`).

**Before a repo turns this on:** sending a screen's page source to an outside AI needs
client/security approval, and a mobile screen can show study data. Add `.igs-healing/` to
`.gitignore`.

## The WebdriverIO half (`@igs/mobile-healing/wdio`)

`UICommands` can recover from a locator that no longer finds its element. It is **off** until the
repo calls `configureSelfHealing` (settings, modes, the AI backend and what is sent are in
`@igs/mobile-core`'s README, "Self-healing locators"):

```ts
// utilities/web/uiCommands.ts (once, before tests run)
import { configureSelfHealing } from "@igs/mobile-wdio";
import { createAnthropicHealer } from "@igs/mobile-healing/anthropic";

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

## Verification

- `test/healing.test.mjs` covers the healer on both builds with a fake backend (no AI, no key).
- `test/wdio.test.mjs`: the WebdriverIO half against a fake session (no device, no AI): the
  page-source reader and what it leaves out, the ranking, every selector a proposal builds,
  verification, and `UICommands` in each mode: `off` reads and sends nothing, `suggest` records and
  still fails, `heal` retries with the verified element (and runs as `suggest` in CI), a found-but-
  unusable element, a wait and a web view never heal, and a cached heal costs one AI call.

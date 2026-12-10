# apps/

Each application under test gets its own folder here: `apps/<App>/`.

```
apps/<App>/
├── pageObjects/          # Layer 3 — locators + raw WDIO actions only
├── businessFunction/     # Layer 2 — multi-step flows, return real UI values (no bare booleans)
├── data/                 # Environment/Reference/Generated/Expected test data
├── test/specs/           # Layer 1 — Mocha specs, no selectors, business-function calls only
├── test-artifacts/       # Per-story manual + automation artifacts (created per STORY-ID)
└── manifest.yaml         # Business Function reuse index — read this before writing a new one
```

No `prompts/` folder — this repo doesn't use the `PROMPT_GHERKIN_GAP.md`/`PROMPT_GHERKIN_REUSE.md`
convention some sibling frameworks do.

## Apps in this repo

| App         | What                                                                    | Tag          |
| ----------- | ----------------------------------------------------------------------- | ------------ |
| `SampleApp` | Sample app (placeholder) — replace with the product app (Android + iOS) | `@SampleApp` |

The app binary and platform identifiers (apk/ipa path, Android package/activity, iOS bundle ID)
are **not** hard-coded here — they live in `config/app.config.ts` and are overridden per build
via env vars (`ANDROID_APP_PATH`, `ANDROID_APP_PACKAGE`, `ANDROID_APP_ACTIVITY`, `IOS_APP_PATH`,
`IOS_BUNDLE_ID`).

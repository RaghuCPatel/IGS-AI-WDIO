# @igs/mobile-core

Runner-neutral utilities used by the mobile app repos. **Must not import `@wdio/*`, Appium or any
other test runner.** Ships CommonJS + ESM with types for both; every module is also a subpath
(`@igs/mobile-core/log`, …) for the app repos' re-export shims.

The same modules live in the web framework; the two
copies are maintained separately (AGENTS.md).

## Modules

| Module             | What                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------- |
| `log`              | leveled logger (`log.debug/info/warn/error`)                                              |
| `generateAndStore` | generate random test data and store it for later steps                                    |
| `dateUtils`        | date formatting helpers                                                                   |
| `timeUtils`        | time pattern helpers                                                                      |
| `timeouts`         | named wait tiers: `waitTimeout(tier)`, `configureWaitTimeouts` (0.19.0; below)            |
| `screenshotStamp`  | `stampPng(png, text?)`: date-time strip drawn below a PNG; `evidenceTimestamp()` (0.15.0) |
| `resolveTestData`  | test-data + credential resolver engine (`@references`, `{{RANDOM}}` tokens)               |
| (root) `BFOutput`  | the Business Function output type (below)                                                 |
| `zephyr`           | Zephyr Scale client (run reporting + test-case upsert) and run helper (below)             |

The **test-data resolver engine** (`resolveTestData`) is a trust boundary in every app repo's
`tech-stack.md` §3. It holds no catalog (which `@references` exist is each repo's reference data)
and takes three behaviours as **required** settings, so each repo states its own:

| Setting            | Values            | Meaning                                                                                                                                                                                  |
| ------------------ | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wholeValueRefs`   | `text` / `typed`  | `text`: a whole-value token (`"@a.b"`) is substituted as text. `typed`: it keeps its JSON type (object/number/boolean, escaped strings)                                                  |
| `blankCredentials` | `throw` / `allow` | `throw`: `getUserCredential`/`getUserPassword`/`getUserPin` fail loudly on an unset env var (a blank login can false-pass a negative test). `allow`: they return `""`                    |
| `unresolvedRefs`   | `throw` / `keep`  | `throw`: every resolving function fails on an `@reference` the catalog doesn't define, naming each one (a typo must not be typed into the app). `keep`: it stays as literal `@path` text |

In `throw` mode a failed lookup counts as a token when no word character precedes the `@` (the
`@` in `jane@example.com` is not one) and its path has a dot or is an own key of the catalog (a
bare `@handle` is not one), unless it starts with `emailDomain` (a bare `@example.com` in the
data is the domain). Right after another reference (`@a.b@c.d`), what precedes the `@` is the
end of that reference's resolved value. `resolveRef` throws on any failed lookup. A `.` straight
after a token is read as part of its path in both modes, so `See @users.admin.` does not resolve
— the error says it was the dot. The error names the catalog but not its file: an app repo that
wants the file in the message can catch and rethrow.

References resolve before placeholders are filled. So after a `{{NAME}}` placeholder, what
precedes the `@` is what the calling function fills in: `user{{RANDOM}}@domain.com` is an email
in `resolveTestData` (which fills `{{RANDOM}}`) but a token in `resolveRefs` (which leaves it as
text). An unknown placeholder, or any other `}}`, is a boundary like any other non-word
character.

| Function                    | Fills in (so an `@` right after it is part of an email)                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| `resolveTestData`           | `{{RANDOM}}`, `{{RANDOM_LETTERS}}`, `{{CURRENT_DAY}}`, `{{CURRENT_TIME_MINUS_<n>H}}`, `{{EMAIL_DOMAIN}}` |
| `resolveRefs`               | `{{EMAIL_DOMAIN}}`                                                                                       |
| `resolveRandomPlaceholders` | `{{RANDOM}}`                                                                                             |
| `resolveNamedPlaceholders`  | the names it is given (any case)                                                                         |

`{{EMAIL_DOMAIN}}` counts only when `emailDomain` ends in a word character, and a random or named
placeholder only when its length is above 0.

Two optional settings serve mobile logins (core 0.8.0): `userPins` maps a user key to the env
var holding that user's app PIN, read with `getUserPin(key)` like a password; `platform` is a
function returning `"android"` or `"ios"` (pass `getPlatform` from
`@igs/mobile-wdio` — core imports no runner), used by `getProfileUserKey(profile)`
when a profile's `userKey` is `{ android, ios }`. A plain string `userKey` needs no `platform`.

**Data folder:** a package can't resolve files next to its own module, so the app repo sets
`generateAndStore`'s folder once — see the shim below. Calls that pass `jsonFilePath` explicitly
are unaffected; a default-path call before the folder is set throws a clear error rather than
writing inside `node_modules`. The default file is `<dataDir>/generated/generate.json`.

## Using it in an app repo (re-export shims)

Keep the usual file paths so importers don't change (the mobile repos are ESM):

```ts
// utilities/utils/generateAndStore.ts
import path from "node:path";
import { setGeneratedDataDir } from "@igs/mobile-core/generateAndStore";
setGeneratedDataDir(path.join(import.meta.dirname, "..", "data"));
export * from "@igs/mobile-core/generateAndStore";
```

```ts
// utilities/utils/log.ts
export * from "@igs/mobile-core/log";
```

```ts
// utilities/config/resolveTestData.ts — the repo's catalog stays in the repo
import { createTestDataResolver } from "@igs/mobile-core/resolveTestData";
import { getPlatform } from "@igs/mobile-wdio";
import {
  TEST_PROFILES,
  TEST_USERS,
  TEST_USER_PASSWORDS,
  TEST_USER_PINS,
  EMAIL_DOMAIN,
} from "./testEnvironment.js";
export type { PlaceholderConfig } from "@igs/mobile-core/resolveTestData";

export const {
  resolveTestData,
  resolveRef,
  resolveRefs,
  getProfile,
  getProfileUserKey,
  getUserCredential,
  getUserPassword,
  getUserPin,
  resolveRandomPlaceholders,
  resolveNamedPlaceholders,
} = createTestDataResolver({
  catalog: {/* the repo's CATALOG object */},
  profiles: TEST_PROFILES,
  users: TEST_USERS,
  userPasswords: TEST_USER_PASSWORDS,
  userPins: TEST_USER_PINS,
  platform: getPlatform,
  emailDomain: EMAIL_DOMAIN,
  wholeValueRefs: "text",
  blankCredentials: "throw",
  unresolvedRefs: "throw",
});
```

## Business Function output type

`BFOutput<T>` is the No-False-Pass rule (audit C1.1) as a type: the actual UI values `T` plus a
required `message: string`, and a `success` field is a **compile error** whose text states the
rule — caught in the editor as it's typed, not only by the audit gate at commit time.

```ts
import type { BFOutput } from "@igs/mobile-core";

export type LoginOutput = BFOutput<{
  landingHeading: string; // actual heading after login
  validationMessage: string; // actual validation text ("" when none)
  isLoginScreenVisible: boolean; // actual element state via isDisplayed()
}>;

export type Bad = BFOutput<{ success: boolean }>;
// error TS2344: … 'success' … "No-False-Pass (C1.1): return the actual UI values the test
// asserts on, not a success flag"
```

Opt-in and forward-only: existing output types that don't use `BFOutput` are unaffected.
Type-only — nothing is emitted at runtime.

## Usage tracker and self-healing: their own packages (since core 0.18.0)

The usage tracker and the `igs-usage` command are `@igs/mobile-usage`; self-healing locators
are `@igs/mobile-healing` (IGS review CW-032). Core no longer has the `/usage`, `/healing` and
`/healing/anthropic` entries, the `igs-usage` command or the `@anthropic-ai/sdk` peer. See
[the usage README](../usage/README.md) and [the healing README](../healing/README.md).

## Wait tiers (`@igs/mobile-core/timeouts`, since 0.19.0)

The fixed wait defaults of `@igs/mobile-wdio` (0.15.0 and later) read a named tier instead
of a number of their own; an app repo names its own waits the same way. A timeout passed to a call
still wins.

| Tier       | Default | Used for                                                              |
| ---------- | ------- | --------------------------------------------------------------------- |
| `short`    | 5 s     | a quick re-check                                                      |
| `standard` | 10 s    | an element to appear, change or hide; the web view and alert commands |
| `extended` | 15 s    | a screen to load                                                      |
| `slow`     | 20 s    | a slow screen or list                                                 |
| `long`     | 30 s    | each `resetApp` step (uninstall, install, launch), a spinner to go    |

Change a tier once, for example for a slower device, in the repo's config:
`createWdioConfig({ /* … */ waitTimeouts: { long: 45000 } })`. Outside a WebdriverIO run:
`configureWaitTimeouts({ … })`; read one with `waitTimeout("standard")`. The defaults are the
values used before the tiers, so nothing changes unless a tier is set. Mirrored from web-common.

## Zephyr Scale (`@igs/mobile-core/zephyr`)

Runner-neutral: the WDIO reporter uses it during a run, and `igs-push-to-zephyr` uses it from a plain
Node script. The API token only goes into the Authorization header, never into an error or a log.

**`ZephyrClient(apiToken, projectKey, { baseUrl?, fetch?, timeoutMs?, retries? })`** — Zephyr Scale Cloud API v2. A
non-2xx answer throws `Zephyr API <METHOD> <path> → HTTP <status>: <body>`, the body cut to
500 characters. Each try times out after 30 s. A GET or PUT is tried again (2 retries, honouring
`Retry-After`) on 429, 502, 503, 504, a timeout or a network error; a POST only on 429, because
after any other failure it may already have created something.

| Method                                                                    | Call                                                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `createTestCycle` / `createTestExecution` / `updateTestExecution`         | run reporting (same payloads as the JavaScript client the app repos had)                                |
| `searchTestCases(query)`                                                  | GET `/testcases?text=…`, first 10                                                                       |
| `getTestCase(key)`                                                        | GET `/testcases/{key}`                                                                                  |
| `createTestCase({ name, objective?, precondition?, folderId?, …fields })` | POST `/testcases` → `{ id, key }`                                                                       |
| `updateTestCase(key, changes)`                                            | GET, then PUT with the case's nested fields kept; custom fields merged; `undefined` ignored             |
| `setTestSteps(key, steps)`                                                | POST `/testcases/{key}/teststeps`, mode OVERWRITE                                                       |
| `ensureFolder(name)`                                                      | the test-case folder's id (exact name, all pages), created if missing                                   |
| `upsertTestCase(input)`                                                   | igs-push-to-zephyr §3 (below) → `{ key, created, steps }`                                               |
| `idOf(kind, name)`                                                        | a test-case status's (`"statuses"`) or priority's (`"priorities"`) id by exact name; unknown → throws   |
| `missingCustomFields(names)`                                              | the names one existing case of the project lacks — igs-push-to-zephyr's field check                     |
| `getTestSteps(key)`                                                       | GET `/testcases/{key}/teststeps`, all pages; a call-to-test step reads `Call to test <KEY>` (read-only) |
| `listTestCasesInFolder(name)`                                             | the cases in the test-case folder named exactly `name`; a missing folder throws (read-only)             |
| `nameOf(kind, id)`                                                        | a status's, priority's or folder's (`"folders"`) name by id, `undefined` if none (read-only)            |

`upsertTestCase({ zephyrKey?, name, objective?, precondition?, steps?, folderName?, status?, priority?, fields? })`:

- **no `zephyrKey`** → create the case in `folderName` (found or created), then write its steps.
  `created: true` — write the returned `key` back into the artifact (igs-push-to-zephyr §4); that
  write-back is what makes the next run update instead of create.
- **`zephyrKey`** → update the case in place (it stays in its folder), then overwrite its steps.
- `steps` omitted → the case's steps are left alone.
- `status` / `priority` by name (`Approved`, `P1`): a create sends `statusName` / `priorityName`;
  an update looks up their ids and sets `status: { id }` / `priority: { id }`, because the v2 PUT
  ignores names. An unknown name throws before anything is written. A `Deprecated` case without
  a key throws: a deprecated case is only ever an update.
- `fields` go to Zephyr as they are (`labels`, `customFields`, …); on an update `customFields` are
  merged over the case's own, so a field the push doesn't send keeps its value.
  Read valid custom-field options from existing cases first: one invalid option fails the
  whole request with HTTP 400, and Zephyr has no DELETE for test cases.

```ts
import { ZephyrClient } from "@igs/mobile-core/zephyr";

const zephyr = new ZephyrClient(process.env.ZEPHYR_API_TOKEN!, process.env.ZEPHYR_PROJECT_KEY!);
const { key, created } = await zephyr.upsertTestCase({
  zephyrKey: artifact.zephyrKey, // undefined on the first push
  name: artifact.title,
  objective: gherkinHtml,
  precondition: preconditionsHtml,
  steps: artifact.steps, // [{ description, testData, expectedResult }]
  folderName: "SampleApp-Automation",
  status: "Approved",
  priority: artifact.priority, // P0–P3
  fields: { customFields }, // field names from the repo's Zephyr reference
});
```

Before a push, check the project has every field the repo's field map names:
`await zephyr.missingCustomFields(Object.keys(customFields))` — anything returned means stop and
ask the Zephyr admin to add it.

**`ZephyrHelper(options?)`** — run reporting: one cycle per run; per test an execution that goes
Not Executed → In Progress → Pass / Fail. A test is matched by the id in its title: the first
brackets when the title starts with them (`[T2113] [PROJ-12-TC04]: …`, the kit's title once the
case has a Zephyr key — a title starting with only the manual-case id, `[PROJ-12-TC04]: …`, sends
nothing), else the first `T2113: …`, `PROJ-T2113 …`, or a `TC123` looked up by search (never the
`TC` number of a manual-case id such as `PROJ-12-TC104`). API errors are logged, never thrown, so
reporting can't fail a test. Settings come from the options, else the environment:

| Variable             | Use                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `ZEPHYR_ENABLED`     | `true` to report (default off)                                                                       |
| `ZEPHYR_API_TOKEN`   | API token (required; never printed)                                                                  |
| `ZEPHYR_PROJECT_KEY` | Jira project key (required); a bare `T2113` becomes `<KEY>-T2113`                                    |
| `ZEPHYR_ACCOUNT_ID`  | executions are assigned to and executed by this Jira account                                         |
| `ZEPHYR_CYCLE_NAME`  | cycle name prefix (default `Automation Run`)                                                         |
| `ZEPHYR_CYCLE_KEY`   | report into this existing cycle instead of creating one — lets parallel WDIO workers share one cycle |

## API for test data (`@igs/mobile-core/api`)

Runner-neutral (plain `fetch`), for code that makes a test's data through the product's GraphQL
APIs — a setup script, a WDIO hook or a test (parity M18; plan: mobile common
`docs/api-test-data-plan.md`). Not an API test framework: no API asserts here.

**`GraphQLClient({ endpoint, token?, headers?, timeoutMs?, report?, fetch? })`** — `execute(document, variables?, operationName?)`
returns `{ operationName, statusCode, body, rawText, isJson, durationMs }`.

- A GraphQL `errors[]` or a non-2xx status is **returned**, never thrown (`graphQLErrorMessages`,
  `graphQLErrorCodes` read them); only a request that can't be sent throws.
- The token goes only into `Authorization: Bearer …`; every occurrence of it in a log, a report
  attachment, the raw text or an error becomes `[REDACTED]`.
- `headers` may hold getters (read on every call), e.g. a per-request id.
- `report` (`step(name, fn)`, `attach(name, text, type)`) puts each call in a report step with
  the variables and response attached; without it the client only logs.

**Okta token source** — a sign-in step (the repo's own, in a browser) reads the web app's
`localStorage.getItem("okta-token-storage")`, then `saveApiToken(file, readOktaTokens(value, origin))`
to a gitignored file. `createOktaTokenSource(file, { signInAgain?, fetch? })` returns the token
function for `GraphQLClient`: it refreshes with the refresh token when less than 5 minutes are
left, one process at a time (a `<file>.lock` folder), and writes Okta's rotated tokens back. Its
errors name the operator's next step (`signInAgain`) and class ENVIRONMENT, never the token.

**The token file is a secret.** It holds the refresh token. It is written readable by its owner
only (mode 0600; Windows ignores modes, so keep it in your own profile). Add its folder to
`.gitignore`. On CI keep it in the job's own workspace: never cache it and never upload it as a
build artifact.

```ts
import { GraphQLClient, createOktaTokenSource } from "@igs/mobile-core/api";

const api = new GraphQLClient({
  endpoint: TEST_ENV.api.graphqlUrl,
  token: createOktaTokenSource(".state/apiToken.json", { signInAgain: "Run npm run api:signin." }),
});
const { body } = await api.execute(CREATE_RECORD, { input });
```

## Logging (`@igs/mobile-core/log`)

`log.debug / info / warn / error(message, meta?)`, `log.step`, `log.success`. Each line:
`[<ISO time>] [LEVEL] [<context>] message {meta}`.

- **Level:** `LOG_LEVEL` (debug, info, warn, error; default info), read at every call
  (`currentLogLevel()`); an unknown value means info. `log.step` (the name between `==========`)
  and `log.success` (`✓ message`) are info lines: hidden at warn or error (`log.step` since 0.19.1).
- **Context:** whatever the test runner's package registers with `setLogContextProvider`. `createWdioConfig`
  (`@igs/mobile-wdio`) registers the worker and the running test's ID (`[w1-0 TC007]`);
  none is shown where no provider is set.
- **Masking:** values under password / passcode / secret / token / OTP / PIN / API key /
  authorization / cookie keys, and in any text Bearer tokens, JWTs and `password=…` pairs, are
  written as `••••••` (`maskSecrets`). A safety net: never log a secret.
- An `Error` as meta is written as `{"name","message"}`.
- What to log: diagnostics only (generated values, decisions, error context); the test's story is
  its `test.step` names (master prompt R22). Never in a Page Object.
- Removed in 0.17.0: the deprecated `logInfo`, `logWarn`, `logError`
  (use `log.info` / `log.warn` / `log.error`).

## Verification

- `npm test -w @igs/mobile-core` builds, then checks both builds against
  [`test/golden.json`](test/golden.json) — 72 recorded outputs (clock-independent inputs, seeded
  `Math.random`) — plus the data-folder contract.
- `test/resolver.test.mjs`: both resolver modes × both builds (64 checks).
- `test/businessFunction.types.ts` (run by `npm run typecheck`): real login-screen output shapes
  and the master prompt's correct example must compile; every `success` variant must fail.
- `test/zephyr.test.mjs` runs the client and helper against a fake Zephyr API: request headers and
  errors (the token never appears), the run-reporting payloads (unchanged from the JavaScript
  client), create / update / steps / folders and both upsert paths, and the helper's lifecycle,
  id matching, cycle reuse and error swallowing.

## Deliberately not here

| Candidate            | Why                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| Zephyr WDIO reporter | Needs `@wdio/reporter`: it is `ZephyrReporter` in `@igs/mobile-wdio`, over this package's `ZephyrHelper` |

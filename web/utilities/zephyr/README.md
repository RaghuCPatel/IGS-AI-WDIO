# Zephyr Scale — Sample Web App reference

The `push-to-zephyr` skill loads this file (`zephyrReference` in `framework.config.json`). It
states what this repo's Zephyr code can do. Zephyr sync is independent of the test runner.

## What exists

The code lives in the shared packages; this repo only wires it in.

| Where                                      | Does                                                                                                                        |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `@igs/mobile-core/zephyr` → `ZephyrClient` | REST client for `https://api.zephyrscale.smartbear.com/v2`: run reporting **and the test-case upsert** (below)              |
| `@igs/mobile-core/zephyr` → `ZephyrHelper` | Posts Not Executed → In Progress → Pass / Fail during a live run                                                            |
| `@igs/mobile-wdio` → `ZephyrReporter`      | The WDIO reporter over the helper; the shared config factory adds it when `ZEPHYR_ENABLED=true` (`npm run web:test:zephyr`) |

Full API: the core package's README (`node_modules/@igs/mobile-core/README.md`,
section "Zephyr Scale").

Environment (from `.env`; never read or print the values): `ZEPHYR_API_TOKEN`,
`ZEPHYR_PROJECT_KEY`; for run reporting also `ZEPHYR_ENABLED`, `ZEPHYR_ACCOUNT_ID`,
`ZEPHYR_CYCLE_NAME`, and optionally `ZEPHYR_CYCLE_KEY` (report into an existing cycle, so
parallel workers share one). The skill's generic `JIRA_*` names do not apply here.

## Test-case upsert (push-to-zephyr §3)

`ZephyrClient.upsertTestCase` does §3 in one call:

- **no `zephyrKey`** → creates the case in `folderName` (found by exact name, created if
  missing), then writes its steps; returns `created: true` and the new `key` — write it back
  into the artifact (§4).
- **`zephyrKey`** → GET, then PUT the case with its nested fields kept (custom fields merged),
  then OVERWRITE its steps; the case stays in its folder.
- **`status` / `priority`** (core 0.9.0) by name: a create sends the names; an update sets them
  by id, because Zephyr's PUT ignores names. A `Deprecated` case is never created.

Run it from the repo root as a short ESM script, with the token loaded by Node, not printed:

```js
// e.g. node --env-file=.env push.mjs   (a throwaway script; don't commit it)
import { ZephyrClient } from "@igs/mobile-core/zephyr";

const zephyr = new ZephyrClient(process.env.ZEPHYR_API_TOKEN, process.env.ZEPHYR_PROJECT_KEY);
const missing = await zephyr.missingCustomFields(Object.keys(customFields));
if (missing.length) throw new Error(`Ask the Zephyr admin to add: ${missing.join(", ")}`);
const { key, created, steps } = await zephyr.upsertTestCase({
  zephyrKey, // from the artifact; omit on the first push
  name, // the "Verify that …" title, without the MTC-ID
  objective, // the Scenario Outline as HTML, its Examples as an HTML <table>
  precondition, // the Preconditions section as HTML (never the Setup notes)
  steps, // [{ description, testData, expectedResult }]
  folderName: "SampleWebApp-Automation",
  status, // "Approved" (or "Deprecated", update only)
  priority, // "P0"–"P3"
  fields: { customFields }, // the field map below
});
```

## Field map (push-to-zephyr §2)

**Project: not set yet.** Set `ZEPHYR_PROJECT_KEY=<the product's Jira project key>` in `.env`.
**Before the first push, re-read the fields below (read-only) from this product's Zephyr
project:** they were taken from the project this framework was built for, and a custom field
or option this project lacks fails the POST. Never guess a field name
or an option: an invalid one fails the POST with 400, and Zephyr has no DELETE for test cases.

Field names and options below (from the earlier project; confirm them for this one):

| Artifact                         | Zephyr field (PROJ)      | Kind                 | Value sent                                          |
| -------------------------------- | ------------------------ | -------------------- | --------------------------------------------------- |
| Status `APPROVED` / `DEPRECATED` | `status`                 | built-in             | `Approved` / `Deprecated` (`Draft` is never pushed) |
| Priority `P0`–`P3`               | `priority`               | built-in             | `P0`, `P1`, `P2`, `P3`                              |
| Case Type                        | `Test Scenario Type`     | custom, multi-select | the Case Type as it is, e.g. `["Negative"]`         |
| Automation Candidate             | `Automation Feasibility` | custom, multi-select | `["Yes"]` / `["No"]`                                |
| a spec test carries `[<MTC-ID>]` | `Automated`              | custom, multi-select | `["Yes"]` / `["No"]`                                |
| the plan row's ACs' text         | `Acceptance Criteria`    | custom, rich text    | HTML, one paragraph per AC, prefixed `AC<n>:`       |
| the plan row's `AC<n>`           | `AC`                     | custom, multi-select | e.g. `["AC4"]`; `[]` when the row cites no AC       |
| —                                | `Test Category`          | custom, multi-select | `["Functional"]` for every case                     |

Not sent, so an update keeps whatever is there: `Test Type`, `Test Case Source`, `Reviewer` and
any other field. Options seen on 2026-11-19: `Test Scenario Type` = Data driven, Edge,
Navigation, Negative, Positive, UI Validation; `AC` = AC1–AC11; `Test Category` = Functional.

A failure throws `Zephyr API <METHOD> <path> → HTTP <status>: <body>` (the token is never in
it).

**Folder:** `upsertTestCase` finds `folderName` by exact name and creates it if missing, so pass
the leaf name (e.g. `SampleWebApp(Web)`) only after a read-only check that exactly one folder has that name.

## Payload notes

- **Custom fields:** discover valid options by reading existing cases (`getTestCase` or
  `searchTestCases`). Never guess — an invalid option fails the whole POST with 400. There is
  no DELETE for test cases, so never create throwaway cases to probe values.
- **Objective:** the Scenario Outline lines in one `<p>`, joined by `<br>`, leading spaces as
  `&nbsp;`, `<placeholders>` escaped; then `<p><strong>Examples:</strong></p>` and the Examples
  as a `<table>` (`<thead>` header row). Steps: description `<strong>Step title</strong><br>Action`,
  Test Data `—` sent as empty. Format used since the first push (2026-11-19).
- **TLS:** no corporate-TLS note is recorded for this repo. A TLS error is **ENVIRONMENT →
  human**, not something to work around in code.

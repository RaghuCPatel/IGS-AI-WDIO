# Test Data Strategy

**Status:** Design recommendation · **Audience:** Anyone authoring or curating test data (QA engineers, automation devs, reviewers) · **Scope:** Every mobile app (the examples below use illustrative placeholder studies, sites and users, not real reference data)

> This document defines **how test data should be curated going forward**. It explains the target model, the reasoning, and the conventions. It is a design guide, not a migration runbook — adopt it incrementally (see [Adoption Path](#15-adoption-path)).
>
> This data model — Environment / Reference / Generated / Expected, a shared catalog, a resolver — has nothing to do with which library drives the browser.
>
> **Shared standard — do not edit in an app repo.** This file is rendered into every IGS mobile app repo by the process kit (`@igs/mobile-kit`, `npx sync-kit`); `npx sync-kit --check` fails on a local edit. Change it in the kit (igs-test-automation-mobile). **What each repo has** — its catalog `utilities/config/testEnvironment.ts` (which environments, roles and profiles it fills in) and its `.env.example` — is the repo's own; its environment facts are in `apps/<App>/app-knowledge.md` §4. Every mobile repo configures the resolver engine `@igs/mobile-core/resolveTestData` in `utilities/config/resolveTestData.ts` over that catalog (selected by `TEST_ENV`; an unknown value fails). Credentials come from `.env` through `getUserCredential` / `getUserPassword` / `getUserPin`; a profile's user for the running platform through `getProfileUserKey` (core ≥ 0.8.0). The generators (§8) are in `@igs/mobile-core/generateAndStore`.

---

## 1. TL;DR — the five rules

1. **A value lives in exactly one place.** If `STUDY01` appears in two files, one of them is wrong waiting to happen.
2. **Scenarios reference data; they don't repeat it.** JSON holds `@studies.beta`, not `"STUDY01"`.
3. **Classify every value** into one of four layers — Environment, Reference, Generated, Expected — and store it where that layer belongs.
4. **Environment state is configuration, not scenario data.** Which study/site/user exists is a property of the _environment_, like `BASE_URL`.
5. **"In a JSON file" is not the same as "data-driven."** Data-driven means _single source of truth + reference_, not a literal copy-pasted into 200 files.

---

## 2. Why "data lives in JSON" alone isn't data-driven

The framework rule _"no hardcoding in `.ts`; data lives in JSON"_ is easy to satisfy on paper while the data itself is still **duplicated literals**, which only looks data-driven. The same reference value spelled multiple ways across many files (a study/site name with a typo variant, `{{RANDOM}}` resolved by hand in scattered `.replace()` calls instead of one central resolver) is a realistic failure mode for any suite, including a fresh WebdriverIO one — this section is a warning about a data-authoring habit, not evidence of a defect in any repo, so treat it as a standard to hold from day one rather than a problem to fix later.

**The fix is the same regardless of framework** — a central catalog + a resolver, generalizing the pattern your team likely already uses somewhere for environment URLs (one env-driven map + an accessor) and for any place a user is already referenced by an env-var key instead of an embedded credential.

---

## 3. The data taxonomy — four layers

Every value in a scenario file belongs to exactly one of these. Learn to recognize them; it drives every other decision.

| Layer           | Question it answers            | Examples                                     | Where it belongs                                        |
| --------------- | ------------------------------ | -------------------------------------------- | ------------------------------------------------------- |
| **Environment** | _Where_ do tests run?          | environment name, app build, device platform | Env config (`.env`, `TEST_ENV`, the catalog)            |
| **Reference**   | _What pre-exists_ in that env? | study, site, seeded user, role               | **Central catalog**, referenced by `@token`             |
| **Generated**   | What must be _unique per run_? | new user name/email, entity codes            | `{{RANDOM}}` / `{{EMAIL_DOMAIN}}` in JSON, the resolver |
| **Expected**    | What is the _correct outcome_? | message text, expected counts, flags         | Inline in the scenario                                  |

**Rule of thumb:** if a value would still be true after the test deletes everything it created, it's **Environment** or **Reference** (belongs in config/catalog). If the value is invented by the test, it's **Generated**. If it's what you assert, it's **Expected**.

---

## 4. Target architecture

```
 ┌──────────────────────────────────────────────┐
 │  Environment catalog (single source of truth) │   utilities/config/testEnvironment.ts
 │  roles · environments · seeded users (env-var  │   selected by TEST_ENV (qa | staging | …)
 │  names) · selection profiles                   │
 └───────────────────────┬──────────────────────┘
                          │  referenced by key, never repeated
                          ▼
 ┌──────────────────────────────────────────────┐
 │  Scenario JSON                                 │   apps/<App>/data/**/<feature>.json
 │  "role": "@exampleApp.roles.siteUser"       │   references (Reference/Environment)
 │  "email": "aut{{RANDOM}}{{EMAIL_DOMAIN}}"       │   generated
 │  "expected": { "alert": "..." }                │   expected
 └───────────────────────┬──────────────────────┘
                          │  await resolveTestData() → swaps @refs + placeholders
                          ▼
 ┌──────────────────────────────────────────────┐
 │  Business Function                             │   receives fully-resolved, typed values
 └──────────────────────────────────────────────┘
```

Two moving parts, both small:

- **The catalog** — one typed, env-selectable module.
- **The resolver** — one utility at the data-load boundary that swaps `@refs` and `{{RANDOM}}`. Business Functions and Page Objects are unchanged; they still receive plain strings.

---

## 5. Layer 1 — Environment configuration

The environment is chosen once, by an env var, and everything downstream follows.

```ts
// utilities/config/testEnvironment.ts   (illustrative)
const ENV = process.env.TEST_ENV ?? "qa";

const ENVIRONMENTS = {
  qa: {
    instanceUrl: "https://qa.example.com",
    studies: {/* see §6 */},
    users: {/* see §6 */},
    profiles: {/* see §6 */},
  },
  staging: {/* one entry ⇒ whole suite retargets */},
} as const;

if (!(ENV in ENVIRONMENTS)) throw new Error(`TEST_ENV "${ENV}" is not in the catalog`); // never a silent fallback
export const TEST_ENV = ENVIRONMENTS[ENV as keyof typeof ENVIRONMENTS];
```

**Best practices**

- Environment _names_ used in the UI (`QA`, `Testing`) are part of a **selection profile** (§6), not scattered strings.
- Secrets never enter the catalog — only **env-var keys** (`VALID_PASSWORD`, `CLINICAL_SITE_USER`). See §7.
- `TEST_ENV=staging npm run test:local …` must be the _only_ thing needed to retarget (once a `staging` entry exists).

---

## 6. Layer 2 — Reference data (the core fix)

This is the layer most worth getting right from day one. Reference data = entities that **pre-exist** in the environment: studies, sites, seeded users, roles, apps, builds.

### 6.1 The catalog

```ts
// inside ENVIRONMENTS.qa   (illustrative — same shape regardless of framework)
studies: {
  alpha: { name: "STUDY01",  sites: ["SITE01", "SITE02"] },
  beta:  { name: "STUDY02",  sites: ["SITE01 - SITE01"] },      // one spelling, forever
  gamma: { name: "Study 03", sites: ["City Hospital - SITE03"] },
},
users: {                                                          // keys → env-var names (no secrets)
  studyManager:  "STUDY_MANAGER_USER",
  clinicalSite:  "CLINICAL_SITE_USER",
},
apps:  { admin: "Admin", entry: "Data Entry" },
```

### 6.2 Reference tokens in scenario JSON

Scenarios reference catalog paths with an `@` prefix; the resolver replaces them at load time.

```jsonc
"userSelection":  { "users": ["@users.studyManager"] },
"siteValidation": { "sites": "@studies.alpha.sites" },
"studysiteselection": { "study": "@studies.gamma.name", "site": "@studies.gamma.sites.0" }
```

### 6.3 Selection profiles — kill the repeated `selection` block

The `selection` block (`environment` + `study` + `role` + `app`) repeats across nearly every file. Name it once:

```ts
profiles: {
  alphaSiteAdmin:    { environment: "QA",      study: "alpha", role: "Site Admin",    app: "admin" },
  gammaClinicalSite: { environment: "Testing", study: "gamma", role: "Clinical Site", app: "entry" },
},
```

```jsonc
// scenario JSON — before → after
"selection": { "environment": "QA", "study": "STUDY01",
               "role": "Site Admin", "app": "Admin" }
"selection": { "profile": "alphaSiteAdmin" }
```

### 6.4 Worked before/after — three modules (illustrative)

**Site management** — `apps/<App>/data/sites/site-management.json`

```jsonc
// BEFORE
"selection":      { "environment": "QA", "study": "STUDY01", "role": "Site Admin", "app": "Admin" },
"userSelection":  { "users": ["manager@example.com"] },
"siteValidation": { "sites": ["SITE01", "SITE02"] }
// AFTER
"selection":      { "profile": "alphaSiteAdmin" },
"userSelection":  { "users": ["@users.studyManager"] },
"siteValidation": { "sites": "@studies.alpha.sites" }
```

**Dashboard** — clinical-site dashboard data

```jsonc
// BEFORE
"studySelection": { "studyName": "STUDY02" },
"siteFilter": "SITEO1 - SITEO1"
// AFTER
"studySelection": { "studyName": "@studies.beta.name" },
"siteFilter": "@studies.beta.sites.0"
```

**Site selection** — login/site selection (already half-right via `envUserKey`)

```jsonc
// BEFORE
"envUserKey": "CLINICAL_SITE_USER",
"selection": { "environment": "Testing", "study": "Study 03", "role": "Clinical Site", "app": "Data Entry" },
"studysiteselection": { "study": "Study 03", "site": "City Hospitl - SITE03" }
// AFTER
"selection": { "profile": "gammaClinicalSite" },
"studysiteselection": { "study": "@studies.gamma.name", "site": "@studies.gamma.sites.0" }
```

> The `envUserKey` is the right instinct — a user referenced by key, not embedded. Generalize it: `@users.clinicalSite` resolves to the `CLINICAL_SITE_USER` env var.

---

## 7. Credentials & secrets

- **Never** put passwords, tokens, or raw credentials in JSON or the catalog.
- The catalog maps a **role → env-var name**; the resolver reads the value from `process.env` at runtime.
- Usernames that are _seeded accounts_ (not secrets) may live in the catalog, but prefer env-var keys so a new environment only changes `.env`.
- In code: `getUserCredential(key)` (the login), `getUserPassword(key)`, `getUserPin(key)` — each throws on a blank value, naming only the env var. In JSON, `@users.<key>` resolves to the env-var **name**, never the login itself: read the value with `getUserCredential(key)`.
- A user can differ by platform: a profile's `userKey` may be `{ android, ios }`; `getProfileUserKey("<profile>")` picks the running platform's.

```jsonc
"credentials": { "userKey": "clinicalSite" }   // → process.env[TEST_ENV.users.clinicalSite]
```

---

## 8. Layer 3 — Generated data

Unique-per-run values come from placeholders in the scenario JSON (`{{RANDOM}}`, `{{EMAIL_DOMAIN}}`, named placeholders), resolved by the resolver. When a value must be generated in code, the generators are in `@igs/mobile-core/generateAndStore` (names, emails, dates, IDs, cross-test persistence), reached through a `utilities/web/generateAndStore.ts` shim added when first needed (Master Prompt Appendix B). Two rules from day one:

**8.1 Centralize `{{RANDOM}}` resolution.** Don't let each spec call `.replace("{{RANDOM}}", suffix)` by hand (audit C6.4) — inconsistent and easy to miss. `resolveTestData()` resolves _every_ `{{RANDOM}}` (one suffix per scenario) and `@ref` in one place, at the data-load boundary of each test.

```ts
const data = await resolveTestData(rawScenario, "PROJ-12-TC01"); // @refs AND placeholders together (async)
```

**8.2 Prefer generated over reused for anything the test creates.** Creating a user/site/entity → generate a unique value (`aut{{RANDOM}}{{EMAIL_DOMAIN}}`). This keeps tests independent (per Master Prompt §12) and rerunnable.

**Rule:** if the test _creates_ it → Generated. If the test _depends on it already existing_ → Reference.

---

## 9. Layer 4 — Expected data

- Keep expected results **inline in the scenario**, close to what they verify.
- Assert on **stable substrings**, not brittle full strings, when the UI concatenates env-specific text (e.g. assert contains `"User Created and Assigned to Study"`).
- Record the real toast/alert text during exploratory validation; don't guess. Body text only (per Master Prompt §10).
- Never assert on a value that is itself Reference/Environment data unless that _is_ the thing under test.

---

## 10. Dynamic provisioning via API/GraphQL _(future — prerequisite: service auth)_

> **Status: aspirational.** If the platform exposes a GraphQL (or REST) API for provisioning, the API path still needs a service **auth token** before it can be used, and whether mobile uses the web framework's API work is an open owner decision (mobile common, web parity item M9). Until then, prerequisites are a `PRE-##` recipe or created in the test through the UI (Master Prompt §12.2).

The end-state for prerequisite _state_ (not just names) — a study with data entered, a participant with an open query — is **programmatic setup/teardown**, not UI clicking:

- **Setup BFs** create the needed state via the API in a `before` hook; teardown removes it after. 10–100× faster and more reliable than UI setup, and makes tests self-provisioning ⇒ independent.
- **Self-provisioning helpers** — a shared setup function (WDIO/Mocha has no fixture-system feature, so this is a plain imported helper called from `before`/`beforeEach`) hands a test a fresh entity in a known state, with auto-cleanup in `after`, so specs stop referencing fixed IDs entirely.
- **A seed script** (data-as-code) stands up a known baseline dataset in a fresh environment — onboarding a new env becomes "run the seeder."

This layer _reduces_ the Reference catalog to genuinely-shared, stable entities; everything volatile becomes provisioned-on-demand.

---

## 11. JSON vs CSV

Format is a secondary question — the fix is the **reference layer**, not the file type. Choose by shape:

| Use **JSON** when…                                               | Use **CSV** when…                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Data is nested/structured (selection, expected, nested entities) | Data is a flat table, one row per case                                          |
| Values are typed / heterogeneous                                 | You're **parameterizing one test across many rows** (e.g. 12 roles × same flow) |
| It's the per-scenario default (current convention)               | Non-developers maintain a large matrix of inputs                                |

CSV shines for **data-driven row expansion** (default-permission matrices — one row per role/app are a natural fit). When used, load the CSV, then feed each row through the same `resolveTestData()` so `@refs`/`{{RANDOM}}` still resolve.

---

## 12. Naming conventions

- **Catalog keys:** lowerCamelCase, entity-first: `studies.beta`, `users.clinicalSite`, `apps.admin`, `profiles.gammaClinicalSite`.
- **Reference tokens:** `@<layer>.<key>[.<subkey|index>]` — e.g. `@studies.gamma.sites.0`.
- **Generated placeholders:** `{{RANDOM}}` inside a template string (`aut{{RANDOM}}{{EMAIL_DOMAIN}}`); `{{EMAIL_DOMAIN}}` is the catalog's email domain.
- **Env-var keys:** UPPER_SNAKE_CASE, matching `.env` (`VALID_PASSWORD`, `CLINICAL_SITE_USER`; each repo's list: its `.env.example`).
- **One canonical spelling per entity** — the catalog is the authority; if the UI shows `STUDY01 - STUDY01`, that exact string lives once, in the catalog.

---

## 13. Do's and Don'ts

**Do**

- Classify each value into a layer before deciding where it goes.
- Add new environment entities to the catalog first, then reference them.
- Keep secrets in `.env`; reference by key.
- Generate anything the test creates.
- Assert on stable substrings.

**Don't**

- Paste a study/site/user literal into a scenario file.
- Duplicate the `selection` block — use a profile.
- Resolve `{{RANDOM}}` ad-hoc in the spec — use the shared resolver.
- Put credentials in JSON or the catalog.
- Introduce a second spelling of an existing entity.

---

## 14. Anti-patterns to watch for (fix on touch)

These are realistic failure modes worth naming so a fresh WDIO suite avoids them from day one:

| Anti-pattern                         | Example                                      | Fix                            |
| ------------------------------------ | -------------------------------------------- | ------------------------------ |
| Duplicated literal                   | `"STUDY01"` in many files                    | `@studies.beta.name`           |
| Multiple spellings of the same value | `STUDY01` / `STUDY-01` / `STUDY01 (primary)` | one catalog entry              |
| Typo baked into a repeated literal   | a site/study name misspelled and copy-pasted | canonical value in catalog     |
| Repeated selection block             | full `selection` in every file               | `profile` reference            |
| Scattered random resolution          | `.replace("{{RANDOM}}", …)` per spec         | `resolveTestData()`            |
| Env state treated as scenario data   | `"environment": "Testing"` inline            | selection profile + `TEST_ENV` |

---

## 15. Adoption path (incremental, reversible)

1. **Stand up the catalog** seeded from the values already in use (auto-extractable from existing JSON, if any exists yet).
2. **Add `resolveTestData()` as a no-op first** — catalog values equal today's literals ⇒ zero behavior change.
3. **Migrate file-by-file**, per app, starting with a pilot app. Migrated and un-migrated files coexist safely.
4. **Enforce going forward** — new scenarios use `@refs`/profiles from day one; reviewers reject new literals (`audit/CodeReviewSkill.md` C6).
5. **Layer in API provisioning** once service auth exists (§10), shrinking the catalog to stable entities.

---

## 16. Checklist — curating data for a new scenario

- [ ] Every study/site/user/role/app is an `@ref` or a `profile`, not a literal.
- [ ] The `selection` block is a `profile` reference.
- [ ] Credentials are an env-var key, not a value.
- [ ] Anything the test creates uses `{{RANDOM}}`.
- [ ] Expected values are inline, stable substrings.
- [ ] No new entity spelling introduced (checked against the catalog).
- [ ] Data resolves cleanly through `resolveTestData()` (compiles / lints).

---

## Appendix — quick reference

| Term                | Meaning                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Catalog**         | `utilities/config/testEnvironment.ts` (the repo's own; fill it as values are confirmed) — single source of truth for Environment + Reference data, selected by `TEST_ENV`. |
| **Reference token** | `@path.into.catalog` in JSON, resolved at load time.                                                                                                                           |
| **Profile**         | Named `selection` bundle (environment + study + role + app).                                                                                                                   |
| **Resolver**        | `await resolveTestData()` — swaps `@refs` and placeholders at the data-load boundary; fails on an unresolved token.                                                            |
| **Layer**           | Environment · Reference · Generated · Expected.                                                                                                                                |

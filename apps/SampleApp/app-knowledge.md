# SampleApp · App knowledge

<!-- WHAT THIS IS: the file the TESTERS edit for what holds across the WHOLE app — the setup
many stories need (recipes), the test environment, and (§5) what the shared master prompt
leaves to each app. Lives at `apps/SampleApp/app-knowledge.md`.
How the app behaves (screens, flows, roles, business rules, messages) is in the Product Owners'
file, `apps/SampleApp/app-behaviour.md` (from `templates/app-behaviour.md.template`); §3 here only
points to it. A file made before kit 0.25.0 may still hold its behaviour facts in §3: they are
still read, and move to app-behaviour.md when the Product Owners take them over.
A person creates it from this template (the planners say so when it is missing); people edit
it and skills read it.

WHAT DOES NOT GO HERE: anything about one story — an AC changed in a meeting but not in Jira,
the story's own screens, messages, defects, preconditions, test data, open questions. That goes
in the story's folder: `<TEST_ARTIFACTS_DIR>/story-notes.md` (people) → `clarifications.md`
(written by igs-plan-manual-tests). Keeping stories out is what keeps this file short.

WHO READS IT: igs-plan-manual-tests, author-/igs-review-manual-tests, igs-plan-automation-tests,
igs-detail-story, igs-diagnose-failure (before calling a failure a product bug), igs-review-test-scripts
(fails a review on a conflict with a confirmed fact). The impact map (`npx igs-impact-map`)
reads §2, §4 and app-behaviour.md too: it marks a test "not ready" while a recipe it needs is
still a question, and reports a conflict when a fact quotes app text that a test case's expected
data contradicts. When a story closes, igs-close-story SUGGESTS its app-wide facts for
app-behaviour.md in its close report; a person adds the ones they agree with.

RULES
- Only a **confirmed** entry — a named person, role, date AND a link or reference to where they
  said it (message link, Jira comment, meeting notes) — counts as agreed. Without the reference
  it counts as observed. An **observed** entry is planned as a CLARIFICATION scenario, never as
  a requirement.
- Skills never write here on their own. A skill adds an entry only when a person approved it in
  that session, marked "added by <name>, via <skill>".
- A recipe's **Needed by** is `all` (every test of the app needs it) or left blank. A story
  that needs a recipe cites its `PRE-##` in its own `story-notes.md` (or a manual case cites it
  in its Preconditions), and the impact map follows the citation — so a new story never has to
  edit this file. Exact IDs (`PROJ-123 TC01, TC03`) still work; free text is shown but counted
  for nothing (`--check-conventions` warns about it).
- A fact that quotes the app's text puts it in double quotes and cites the test case in its
  Source (`PROJ-123 TC02 live run`), so the impact map can compare it with that case's expected
  data.
- Never write a password, token or other secret here. Name the test account, not its login.
- Section numbers matter (2, 3, 4, 5): the skills, the impact map and the shared master prompt
  find sections by them. §1 stays as a pointer so the numbers don't move. §5 holds what the shared
  master prompt leaves to each app (app launch and login, messages, native components and
  platform differences, unconfirmed claims).
Delete this comment block and the examples once the file has real content. -->

_Last updated: <date> by <name>_

**Status words:** `confirmed` (agreed by a named person, with a link to where) · `observed` (seen in the app, not yet
agreed) · `question` (nobody knows yet). **IDs:** `PRE-##` shared setup recipes (§2).

---

## 1. Story notes

Story notes live in each story's folder: `test-artifacts/<JIRA-KEY>/story-notes.md`, not here.

---

## 2. Shared preconditions (setup recipes)

<!-- Setup that more than one story needs — especially setup done in ANOTHER app. A story's
notes or a manual test case cite the recipe ("set up by: manual pre-step in <other app> —
PRE-01") instead of repeating the steps. Order recipes so each one's "Needs first" points to
earlier ones (accounts → login → environment → setup in other apps → data). "Check it's in
place" and "Breaks when" are what igs-diagnose-failure checks first when several tests fail at
once.
Also the app's OPENING recipe: how a case gets from a fresh app launch into the app as a role
(launch the app, sign in or enter the PIN, choose study / site). igs-author-manual-tests writes it
as Step 1 of every case, in one step; only a story about the login, landing screen or app launch
itself splits it. -->

### PRE-01 — <short name, e.g. Role test accounts>

| Field                   | Value                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| **Set up in**           | <app › module, e.g. SampleApp › Admin>                                                                |
| **Needs first**         | <recipes that must be done before this one, e.g. PRE-02 — or —>                                       |
| **Needed by**           | <`all` when every test needs it; otherwise leave blank — stories cite this recipe in their own notes> |
| **Owner**               | <who does it, and how often — once per environment / per release / before each run>                   |
| **Steps**               | 1. <step, in tester terms> 2. <step>                                                                  |
| **Check it's in place** | <what you see when it's ready>                                                                        |
| **Breaks when**         | <what undoes it — a new release, a data refresh, someone editing it, repeated failed logins…>         |
| **Per environment**     | <qa: …, staging: … — names only, no secrets>                                                          |
| **Status**              | confirmed / observed · <confirmed by, date, link>                                                     |

---

## 3. How the app behaves (by screen or feature)

How the app behaves is in [app-behaviour.md](app-behaviour.md), owned by the Product Owners.

<!-- Keep this heading so §4 and §5 keep their numbers. Behaviour facts go in app-behaviour.md;
how a test must deal with that behaviour (locators, timings, network calls, test design) goes
in §5 below. -->

---

## 4. Test environment

| Fact                                                                         | Source        |
| ---------------------------------------------------------------------------- | ------------- |
| <e.g. MFA can't be turned off on qa; valid-login tests stop at the MFA step> | <issue / run> |

---

## 5. Automation notes (this app)

<!-- What the shared master prompt leaves to each app: its sections on locators, toast and
alert messages, and login point to the four headings below by number. Same Fact | Status |
Source rows as app-behaviour.md; only `confirmed` facts are relied on. Keep the four headings even
when empty ("_None yet._"). -->

### 5.1 App launch, login and session

| Fact                                                                   | Status   | Source             |
| ---------------------------------------------------------------------- | -------- | ------------------ |
| <e.g. sign-in is followed by a 4-digit PIN screen on both platforms>   | observed | <who, date, where> |
| <e.g. `resetAppUnderTest()` reinstalls on iOS, clears data on Android> | observed | <run / PR>         |

### 5.2 Messages, toasts and alerts

| Fact                                                                            | Status   | Source                   |
| ------------------------------------------------------------------------------- | -------- | ------------------------ |
| <e.g. a save shows an in-app banner, not a native toast; the text stands alone> | observed | <JIRA-KEY> TC03 live run |

### 5.3 Native components and Android / iOS differences

| Fact                                                                                  | Status   | Source     |
| ------------------------------------------------------------------------------------- | -------- | ---------- |
| <e.g. Android buttons have no resource-id: XPath on @text; iOS has accessibility ids> | observed | <run / PR> |

### 5.4 Not yet confirmed

<!-- Claims carried over from another project or seen once, that nobody has checked on this
app. Each row says what to check; move it to 5.1–5.3 once confirmed, or delete it if wrong. -->

| Claim                                                  | Where it came from                | How to check            |
| ------------------------------------------------------ | --------------------------------- | ----------------------- |
| <e.g. toast text is prefixed with "Success" / "Error"> | <the web app of the same product> | <capture a toast on qa> |

### 5.5 Named waits, budgets and repo checks

<!-- The code is the source: name the file, don't copy values. -->

| Fact                                                                                                                                                                                                         | Status    | Source                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ---------------------------- |
| Most waits: the shared tiers, `waitTimeout("<tier>")`                                                                                                                                                        | confirmed | `utilities/config/waits.ts`  |
| Longer waits: `APP_WAITS.<name>` (start screen, data download, sign-out, API sign-in, back-end sync)                                                                                                         | confirmed | `utilities/config/waits.ts`  |
| Short looks, mostly to prove something is absent: `PROBE.<name>`                                                                                                                                             | confirmed | `utilities/config/waits.ts`  |
| A Business Function waits for server state with `pollUntil(read, isReady, BACKEND_SYNC_POLL)`; it returns `ready` and the last value, never throws on a timeout, and the test asserts them                   | confirmed | `utilities/api/pollUntil.ts` |
| Every test has the same budget, set for the run (no per-test tiers)                                                                                                                                          | confirmed | `config/runTimeouts.ts`      |
| `npm run check:repo` fails on: a wait of 1 s or more given as a number, a field a test requires that its scenario data lacks, a priority that differs between the case, the title tag and `test-suites.json` | confirmed | `scripts/check-*.mjs`        |

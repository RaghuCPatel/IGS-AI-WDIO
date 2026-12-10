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
| `screenshotStamp`  | `stampPng(png, text?)`: date-time strip drawn below a PNG; `evidenceTimestamp()` (0.16.0) |
| `resolveTestData`  | test-data + credential resolver engine (`@references`, `{{RANDOM}}` tokens)               |
| (root) `BFOutput`  | the Business Function output type (below)                                                 |
| `usage`            | usage tracker for metered calls (below)                                                   |
| `healing`          | self-healing locators, the runner-neutral half, off by default (below)                    |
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

## Usage tracker (`@igs/mobile-core/usage`)

Tracks metered calls (AI/LLM requests, or any billable/countable operation) for any app repo,
CommonJS or ESM. It is on its own
subpath and is not re-exported from the package root, so importing the test utilities never loads
the server. It uses only Node built-ins (`fs`, `http`) and no test runner.

**1. Append-only log.** Each call appends one JSON line (JSON Lines, not a JSON array) to the log:

```json
{
  "ts": "2026-09-30T03:03:08.128Z",
  "operation": "plan",
  "model": "model-a",
  "phase": "p1",
  "input_units": 1000,
  "output_units": 500,
  "cost": 2,
  "cache_hit": false,
  "duration_ms": 840,
  "error": null
}
```

The recorder computes the cost when it writes the line, from a rate table:
`{ "<model>": { "input_rate_per_unit": x, "output_rate_per_unit": y } }`. A model with no rate
gets `cost: null`, never a guess. A record may also carry prompt-cache units
(`cache_read_units`, `cache_write_units`, `cache_write_long_units`), a `run_id`, a `branch` and
`sources` (what an imported record sums, below); these fields
are written only when given, so existing callers' records keep the shape above. Cache units are
priced with the optional `cache_read_rate_per_unit`, `cache_write_rate_per_unit` and
`cache_write_long_rate_per_unit`; a record with cache units whose rate is missing also gets
`cost: null`. If a file exists but is malformed, loading it throws, so a typo
can't silently turn every cost into 0. If the log ends part-way through a line (a crash during an
earlier write), the recorder writes a newline first, so the new record doesn't merge into the
broken one.

```ts
import { createUsageRecorder } from "@igs/mobile-core/usage";

const usage = createUsageRecorder(); // log + rates from the defaults below
const reply = await usage.track(
  { operation: "summarize-story", model: "model-a", phase: "plan" },
  () => client.complete(prompt), // any sync or async call
  (r) => ({ input_units: r.usage.input, output_units: r.usage.output }),
);
// usage.record({...}) appends one entry directly when you already have the numbers.
```

`track` records failures too: it saves the error message, then rethrows the error. If the record
itself can't be written, `track` logs a warning and leaves the call's result or error unchanged.

**2. Aggregation.** `summarizeUsage(logFile, options)` re-reads the whole log on every call, with
no cache. It skips lines it can't parse and counts them in `skipped_lines`. It returns:

- `totals`: `calls` (records), `requests` (the metered requests behind them: an imported record's
  `sources` count, else 1), input and output units, the three cache units, cost,
  `unknown_cost_calls`, cache hits and cache-hit rate, and errors. Unknown costs are left out of
  `cost` and counted in `unknown_cost_calls`.
- `by_operation`, `by_model`, `by_phase` and `by_run`: the same fields for each key. Records
  without a phase or run id go under `(none)`. One function, `accumulateUsage(bucket, key, record)`,
  is applied four times per line to build these.
- `runs`: one row per `run_id` (for imported sessions, one skill in one session), most recent
  first: its operations, models, branches, first and last record time, and the same stats.
  `runs_total` counts them all; `runsLimit` (default 200) caps the list.
- `recent`: the last `limit` records (default 50), most recent first.

Filters (options, and the same names on the CLI): `story` (one story's branches: `story/<KEY>`
or `story/<KEY>-<slug>`, and from core 0.13.0 `<prefix>/<KEY>…` for any one-segment prefix such
as `myapp/` when the key is upper-case; the key escaped; `storyBranchPattern(key)` gives the
pattern) or `branch` (any pattern; CLI and code only), and `since` / `until`. In code only:
`excludeBranch` (leave out a branch pattern) and `sessions` (only these Claude Code session ids,
matched on `run_id`). A date bound is either a real calendar day (`2026-10-05`: a UTC day, `until`
inclusive) or an ISO date-time with a zone (`2026-10-05T10:00:00Z`, `…+05:30`), taken exactly;
anything else (`1`, `10/05/2026`, `2026-02-31`, a date-time without a zone) is rejected, not
guessed. With a date filter set, records without a valid time are left out.
`resolveSummaryFilters(options)` checks the filters without reading the log.

**3. Endpoint and dashboard.** `startUsageServer()` serves `GET /usage/summary` (JSON; query
`limit`, `runs`, `story` (at most 100 characters), `branch_name` (one exact branch, at most 200
characters, escaped), `since`, `until`; a bad filter is a 400 with the reason) and a dashboard at
`/`. The endpoint does not accept a raw `branch` pattern: any web page can send this server a
request, and a hostile pattern could stall it. An empty query value counts as not given.

The summary also groups the work: `work` has one row per **story** (every `story/<KEY>…` and
`<prefix>/<KEY>…` branch together — `myapp/PROJ-12-x` is story `PROJ-12`; under a prefix
other than `story/` the key must be upper-case, so `fix/issue-42` is a branch, not a story;
`storyKeyOf(branch)` gives the key), per **other branch**, and one for records with
**no branch**, each with its branches, people, operations, number of runs, start, last activity,
active time and stats, most recent first. `by_user` breaks the stats down by person (`(unknown)`
for records without one), and each run lists its `users`, `started_at` (its first record's time
minus that record's duration) and `active_ms`. Active time is a record's `active_ms`, or its
`duration_ms` when it has none. The dashboard shows:

- a filter bar (story, branch, from and to dates in the viewer's own time zone; Apply, Refresh and
  Clear keep them in the page URL, so a filtered view can be bookmarked; To before From, and a
  story together with a branch, are refused);
- a meta line naming the log, the story or branch and the dates in view;
- tiles: requests (and records), total cost (`≥ …` when some records are unpriced, the count on
  the line below), tokens (in,
  out, cache read and written), and the prompt-cache share of input tokens (or, for logs without
  cache units, the cache-hit rate), and active time with the number of named people;
- **Stories & branches** (when the view isn't one story or branch): one row per story or branch
  with its people, skill runs, start, last activity, active time, tokens and cost. A story or
  branch name opens it;
- **Skill runs**: date, skill, model, person, branch, requests, tokens and cost per run, most
  recent first (shown when records carry a run id). For one story or branch it becomes a
  **Timeline**: start, end, skill (`(no skill)` is work outside a skill), model, person, active
  time, requests, tokens and cost, oldest first;
- by-skill/operation, by-person and by-model tables (requests, tokens, cost; a cache-hits column only when
  some record reported a cache hit), drawn by the same function;
- a note when some costs are unknown, and a Refresh button. When a request fails (a bad filter,
  the server down) the figures are cleared and the reason shown, so an error never looks like a
  filtered result.

It uses no external scripts, writes every log value as text (never as HTML), supports light and
dark themes, and fits a phone without sideways scrolling (tables scroll inside their panel). The
server listens on
`127.0.0.1` only unless `host` is set, because the log can contain error messages.

**CLI**, for scripts and repos that don't call it from code:

```bash
npx igs-usage record --operation plan --model model-a --phase p1 --input 1000 --output 500
npx igs-usage summary --limit 20        # the JSON the endpoint returns
npx igs-usage serve --port 4319         # dashboard at http://127.0.0.1:4319/
npx igs-usage import-claude-code        # this repo's Claude Code sessions (below)
npx igs-usage reprice --unpriced        # price records written without a cost (below)
```

Each command accepts only its own options; any other option is an error (exit 2), never
silently ignored.

**Defaults:** the log is `$IGS_USAGE_LOG` or `.igs-usage/usage.jsonl`, and the rate table is
`$IGS_USAGE_RATES` or `.igs-usage/rates.json`. Both paths are relative to the current
directory, and every API and CLI command also takes explicit paths. Only the rate table belongs
in git. It holds the repo's own model names and prices; this package ships none. Everything else
in the folder is local run data (the log, re-price backups, a lock file while a command runs),
so add this to `.gitignore`:

```gitignore
.igs-usage/*
!.igs-usage/rates.json
```

The kit's audit gate warns (C11.4) when anything else under `.igs-usage/` is tracked or about
to be committed. **The log holds personal data:** since core 0.5.0 every imported record names the
person who ran the session (their git email). Keep it git-ignored and don't share it; only
`rates.json` is committed.

**Prices are fixed when a record is written.** A record's `cost` uses the rate in force when it
was written, so a later price change never changes what past runs cost. The exception is a
record written **unpriced** (`cost: null`, because its model or a cache rate it needed was missing
from the table). Once the price is added, `npx igs-usage reprice --unpriced`
(`repriceUnpricedUsage()`) prices those records from the current table and leaves every priced
record, and every line it can't read, exactly as it was. Each re-priced record gets a `priced_at`
time. The log is first copied to `usage.<time>.bak.jsonl`; `--dry-run` only counts. If another
writer appends while it runs, it stops without writing and asks you to run it again. A writer
that doesn't take the lock (your own code calling the recorder) could still lose a record appended in the
instant before the final rename, so don't re-price during a test run. A **wrong** price is fixed
differently: correct `rates.json`, delete the log, then import again. Everything is then priced
at the current table, and other records in that log (e.g. calls recorded from code) are lost, so do it
deliberately.

**4. Skill-run cost from Claude Code sessions.** Agent sessions don't call the recorder, but
Claude Code saves each one as a transcript with the API's exact token counts. Run from the app
repo's root:

```bash
npx igs-usage import-claude-code             # import new messages from this repo's sessions
npx igs-usage import-claude-code --dry-run   # show what would be recorded; write nothing
npx igs-usage serve                          # by operation = by skill; "By run" = each skill run
npx igs-usage summary --limit 0 --story PROJ-12                  # one story's totals
npx igs-usage summary --limit 0 --branch-name chore/x            # one exact branch
```

- **Where it reads:** `<config dir>/projects/<project slug>/*.jsonl` and each session's
  `subagents/*.jsonl` (config dir: `$CLAUDE_CONFIG_DIR`, else `~/.claude`; the slug is the repo
  path with every non-alphanumeric character turned into `-`). Sessions started in a folder
  inside the repo (a subfolder, or a worktree under `.claude/worktrees/`) are included. Slugs
  are lossy (a sibling `repo-old` starts like `repo`; `my.repo` and `my-repo` share one), so a
  folder is included only when its transcripts' working directory is inside the repo.
  `--transcripts <dir>` (repeatable) reads other folders instead, and `--project <dir>` imports
  another repo. `--worktrees` (core 0.15.0) also reads the folders of the repo's other working
  trees: its main checkout and every linked worktree (`git worktree list`), wherever it lives. A
  folder named after another spelling of a tree's path (a Windows short `~1` name) is matched by
  the working directory its transcripts record. Off by default.
- **Which skill:** a session is split where a skill starts, either a `/skill-name` command or a
  `Skill` tool call. Only the repo's own skills count (the folders with a `SKILL.md` under
  `.claude/skills` and `.github/skills`, or `--skill <name>`, repeatable), so `/model` or `/clear`
  never start a run. A plugin-qualified name (`plugin:igs-close-story`) counts as the repo's skill of
  the same name. Messages before the first skill are recorded as `(no skill)`; pass
  `--skills-only` to leave them out. **A skill run lasts until the next skill starts**: Claude
  Code records no end, so a long chat after a skill finished is counted to that skill. A
  subagent's messages go to the skill running when they were sent.
- **What is written:** one record per (session, skill, model, git branch): `operation` is the
  skill, `phase` is `claude-code`, `run_id` is `<session id>/<skill>`, `branch` is the branch the
  transcript recorded (left out for a detached `HEAD`), and the units are the summed
  `input_tokens`, `output_tokens`, cache-read and cache-write tokens (5-minute writes as
  `cache_write_units`, 1-hour writes as `cache_write_long_units`). `ts` is the last message's time
  and `duration_ms` the span from first to last message, including any time waiting for a person.
  The command prints the counts; `--verbose` adds the records.
- **Who:** each record also gets `user`: `--user <name>`, else the repo's `git config
user.email`, else the OS user name (a transcript lives in that person's own Claude Code folder,
  so whoever imports it is whoever ran it). Two people sharing one machine account look like one
  person. A record keeps the person it was imported with: to relabel, delete the log and import
  again with `--user` (other records in that log, e.g. calls recorded from code, are lost).
- **How long:** `active_ms` is worked out over each session's timeline (per branch), continuing
  from the session's last message already in the log. Every gap between two consecutive messages
  of at most 15 minutes (`ACTIVE_GAP_MS`) counts once, credited to the record holding the later
  message; a longer gap is idle and left out. So importing after every session gives the same
  total as one import at the end, and a subagent working while the main model waits is not
  counted twice. A story's or branch's active time adds its sessions up: two sessions open at the
  same time both count. It is an estimate, not a timesheet.
- **Older records:** records imported before core 0.5.0 keep their shape and show as
  `(unknown)`. Their time is `duration_ms`, the whole span, idle time included, so the dashboard
  marks any total that includes them with `≤` and says how many there are. The log stays local
  to each machine; to share a story's cost across people, use snapshots (below).
- **Premium modes:** a message sent in fast mode, or on a service tier other than standard, is
  recorded under its own model key (`claude-opus-5-5:fast`, `<model>:priority`). Such a key has no
  price until you add one, so its cost is unknown, never priced at standard rates.
- **One story's cost:** `summary --story <STORY-ID>` (or the dashboard's Story box) covers only
  that story's `story/<STORY-ID>-<slug>` branches; it is shorthand for
  `--branch "^story/<STORY-ID>(-|$)"`, whose `(-|$)` keeps `PROJ-1` from matching `PROJ-10`.
  It counts everything run while that branch was checked out,
  including unrelated work, which shows up as `(no skill)` or as an unexpected skill.
  `igs-close-story` reports it in the story's `## CLOSED` section.
- **No double counting — the log is the only record:** every imported record lists the messages
  it sums in `sources`, each as `[id, input, output, cache read, cache write, long cache write]`
  running totals. A re-run reads those back and imports only what is new: new messages, so a
  session that continued later is topped up, and the growth of a message imported while still
  being written. Each line stands alone, so a crash part-way through an import leaves nothing to
  reconcile (a torn last line is skipped and its messages imported again), and deleting the log
  re-imports everything. A message repeated over several transcript lines (one per content block)
  counts once, with the largest value seen for each field. When there is no message id, the
  request id or entry id is used, prefixed (`req:`, `uuid:`) so it can't equal a real id.
- **One run at a time:** `<log>.lock` stops two imports, or an import and a re-price, from running
  at once. A lock left by a run that died (Ctrl+C, a kill, a power cut) is taken over
  automatically once its process is gone or it is over an hour old.
- **Not covered:** small background calls Claude Code makes outside the transcript (e.g. session
  titles), server-side tool fees such as web search, any long-context surcharge, and Copilot,
  which exposes no per-session token counts. Sessions in a git worktree **outside** the repo
  folder are found only with `--worktrees`; project paths so long that Claude Code shortens the
  folder name, and sessions started in another repo, are not found: pass `--transcripts` for
  those. A transcript that records cache writes without the
  5-minute/1-hour split is priced as 5-minute writes, which is low if they were 1-hour writes. A
  resumed or forked session that copies earlier messages counts each message once, but the copy
  imported first owns it (its `run_id`), so the totals are right and the run it is listed under
  may not be.

**5. Sharing a story's cost across people (snapshots).** The log is local to one machine, so each
person's dashboard shows only their own sessions. A **snapshot** is the part of one person's log
that belongs to one story, written into the story's folder so it can be committed:

```bash
npx igs-usage snapshot --story PROJ-12 --import      # import, then write <story folder>/usage/<your email>.json
npx igs-usage snapshot --from-branch --import --quiet --stage   # story from the current branch; git add the file
npx igs-usage snapshot --story PROJ-12 --import --worktrees   # also the sessions of the repo's other worktrees
npx igs-usage story-total --story PROJ-12            # sum of everyone's snapshots
npx igs-usage story-total --all --format table   # every story, one row each, and a grand total
npx igs-usage install-hook                           # add the pre-commit step (--remove takes it out)
# Work outside the story's branches (e.g. sessions run from another folder), as its own slice:
npx igs-usage snapshot --story PROJ-12 --part other-folder \n  --transcripts ~/.claude/projects/<that folder's slug> --since 2026-11-17 --until 2026-11-18 --dry-run
```

- **What a snapshot holds:** totals only — tokens, cost, requests, active time, by skill and by
  model, first and last record time, the branches. No prompts and no per-request data. It names
  the person (their git email) in the file name and inside, so it is **personal data about cost and
  working time in a shared repo**: agree with the team that it may be visible before turning it on.
- **Where:** `apps/<App>/test-artifacts/<KEY>/usage/<email>.json` (found automatically; `--dir`
  names the story folder, and a story folder in two apps is an error). The name is lower-cased and
  limited to `a-z 0-9 . _ @ + -`, so a name can't escape the folder.
- **One file per person, rewritten each time:** a re-run replaces the person's own file with fresh
  totals, never adds to it, and leaves the file alone when only its timestamp would change, so git
  shows no change. Two people never overwrite each other.
- **`story-total`** reads every `usage/*.json` of the story and sums them: `totals`, `by_operation`,
  `by_model`, `by_user`, `active_ms_by_user` and `snapshot_at_by_user` (when each was written, to
  spot a stale one). A file that is not a schema-1 snapshot of that story, or a second file for
  the same person, is listed in `skipped` and counted nowhere. It reads files only, never the log.
- **All stories (for a report):** `story-total --all` scans every `apps/*/test-artifacts/<story>/usage/`
  and prints one row per story (people, who, cost, active time, first and last date) plus a
  grand total and each person's cost across stories. `--format table` or `--format csv` makes it
  ready to paste into a report; the default is JSON. A cost with unpriced records reads `≥`.
  Reads files only, so it gives the same answer on any machine that has the repo pulled.
- **Automatic:** `install-hook` adds a step to `.husky/pre-commit` (else `.git/hooks/pre-commit`)
  that runs `snapshot --from-branch --import --quiet --stage` — on a story branch (`story/<KEY>-…`,
  or from core 0.13.0 `<prefix>/<KEY>-…` such as `myapp/PROJ-12-x`) it
  refreshes and stages the person's snapshot with every commit, and on any other branch it does
  nothing. It never blocks a commit (`|| true`), is silent when nothing changed, and is skipped
  when `IGS_USAGE_SNAPSHOT=off`. Safe to run twice. The kit's skills run the same command at
  each task, checkpoint and close, so the hook is a safety net, not the only way.
- **Worktrees (core 0.15.0):** a story worked in a linked worktree (`git worktree add`, often
  outside the repo folder) leaves its sessions under that worktree's own Claude Code folder, so a
  snapshot taken from the main checkout, or from another worktree, did not see them.
  `snapshot --import --worktrees` imports the folders of every working tree of the repo; the
  snapshot still keeps only the story's branches, so other worktrees' work is imported into the
  local log but not counted. `--worktrees` needs `--import` and is refused with `--transcripts`.
  The pre-commit hook keeps its old command.
- **Work outside the story's branches (slices, core 0.13.0):** a session run from another folder
  (e.g. a coordinating session in a shared repo that drives the app repo) records that folder's
  branch, so the branch snapshot never sees it. Attribute it deliberately with `--part <name>`,
  which writes `usage/<email>~<name>.json` beside the branch snapshot (neither overwrites the
  other; `story-total` adds the slice to the same person). Choose the work with `--transcripts
  <dir>` (imports that Claude Code transcript folder and keeps only its sessions, on any branch;
  the window below also limits which of its messages are imported), `--branch <regex>` /
  `--branch-name <name>`, and `--since` / `--until` (as in `summary`; with only a window, the slice
  takes every branch in it except the story's own); `--transcripts` needs a
  window or a branch so a long-running folder isn't swept in whole. A slice never counts a record
  on the story's own branches, so it cannot double-count the branch snapshot. **One person's
  slices must be disjoint:** only slice-versus-story-branches is de-duplicated, so two slices whose
  windows, sessions or branches overlap count the shared records twice. The choosing flags are refused without `--part`
  (exit 2), so the hook's branch snapshot is never narrowed by accident. `--dry-run` imports into a
  temporary copy of the log and prints the snapshot (and the file it would write) without writing
  anything — use it first to check the numbers. A slice holds the same totals as any snapshot;
  its `branches` list names the other folder's branches.
- **Limits:** a snapshot is as old as its last run, so someone who works without the hook or a
  skill is missing their latest work until the next one; `story-total` counts only people who have
  committed a snapshot. Records imported before core 0.5.0 have no person or branch and are in no
  snapshot.
  A rate table for Claude models, in dollars per token. **Check the prices before committing it** —
  these are Anthropic's first-party API prices as of 2026-10-07, with cache writes at 1.25× input
  (5 minutes) and 2× input (1 hour). Model names must match the transcripts exactly (e.g.
  `claude-haiku-4-5-20251001`):

```json
{
  "claude-opus-5-5": {
    "input_rate_per_unit": 0.000004,
    "output_rate_per_unit": 0.00002,
    "cache_read_rate_per_unit": 0.0000002,
    "cache_write_rate_per_unit": 0.000005,
    "cache_write_long_rate_per_unit": 0.000008
  },
  "claude-sonnet-5-5": {
    "input_rate_per_unit": 0.000002,
    "output_rate_per_unit": 0.00001,
    "cache_read_rate_per_unit": 0.0000002,
    "cache_write_rate_per_unit": 0.0000025,
    "cache_write_long_rate_per_unit": 0.000004
  },
  "claude-sonnet-5": {
    "input_rate_per_unit": 0.000002,
    "output_rate_per_unit": 0.00001,
    "cache_read_rate_per_unit": 0.0000002,
    "cache_write_rate_per_unit": 0.0000025,
    "cache_write_long_rate_per_unit": 0.000004
  },
  "claude-haiku-4-5-20251001": {
    "input_rate_per_unit": 0.000001,
    "output_rate_per_unit": 0.000005,
    "cache_read_rate_per_unit": 0.0000001,
    "cache_write_rate_per_unit": 0.00000125,
    "cache_write_long_rate_per_unit": 0.000002
  }
}
```

If you use fast mode, add a `claude-opus-5-5:fast` entry with fast-mode prices from Anthropic's
pricing page; until then those records are unpriced. On a subscription plan these figures are
what the same tokens would cost on the API, not what is billed. They are still the right numbers for comparing skills, models and tiers.

**What it does not see:** only code that calls the recorder, plus Claude Code sessions you
import, is logged. Copilot sessions are
not metered.

## Self-healing locators (`@igs/mobile-core/healing`)

The runner-neutral half of self-healing on mobile. When a step's element can't be found, the runner
layer (`@igs/mobile-wdio`, which `UICommands` uses: see that package's README) reads the
screen's page source into evidence. This module then:

1. **Sanitizes** the evidence: emails and runs of 4+ digits are masked in every text field (the
   screen name, the step, the failed selector, each candidate's id, text and hint). A repo can add
   its own `redact` function. The healer is grounded against the sanitized copy.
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
import { createAnthropicHealer } from "@igs/mobile-core/healing/anthropic";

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
client/security approval, and a mobile screen can show personal or confidential data. Add `.igs-healing/` to
`.gitignore`.

## Zephyr Scale (`@igs/mobile-core/zephyr`)

Runner-neutral: the WDIO reporter uses it during a run, and `igs-push-to-zephyr` uses it from a plain
Node script. The API token only goes into the Authorization header, never into an error or a log.

**`ZephyrClient(apiToken, projectKey, { baseUrl?, fetch? })`** — Zephyr Scale Cloud API v2. A
non-2xx answer throws `Zephyr API <METHOD> <path> → HTTP <status>: <body>`.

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

```ts
import { GraphQLClient, createOktaTokenSource } from "@igs/mobile-core/api";

const api = new GraphQLClient({
  endpoint: TEST_ENV.api.graphqlUrl,
  token: createOktaTokenSource(".state/apiToken.json", { signInAgain: "Run npm run api:signin." }),
});
const { body } = await api.execute(CREATE_RECORD, { input });
```

## Verification

- `npm test -w @igs/mobile-core` builds, then checks both builds against
  [`test/golden.json`](test/golden.json) — 72 recorded outputs (clock-independent inputs, seeded
  `Math.random`) — plus the data-folder contract.
- `test/resolver.test.mjs`: both resolver modes × both builds (64 checks).
- `test/businessFunction.types.ts` (run by `npm run typecheck`): real login-screen output shapes
  and the master prompt's correct example must compile; every `success` variant must fail.
- `test/usage.test.mjs` covers the recorder, aggregator, accumulator, server, CLI and dashboard on
  both builds.
- `test/zephyr.test.mjs` runs the client and helper against a fake Zephyr API: request headers and
  errors (the token never appears), the run-reporting payloads (unchanged from the JavaScript
  client), create / update / steps / folders and both upsert paths, and the helper's lifecycle,
  id matching, cycle reuse and error swallowing.

## Deliberately not here

| Candidate            | Why                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| Zephyr WDIO reporter | Needs `@wdio/reporter`: it is `ZephyrReporter` in `@igs/mobile-wdio`, over this package's `ZephyrHelper` |

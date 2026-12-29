# @igs/mobile-usage

The usage tracker for metered calls (AI/LLM requests or any billable operation) and the
`igs-usage` command. Runner-neutral; Node built-ins only.

**Since 0.1.0 its own package** (IGS review CW-032). Until core 0.17.x it was
`@igs/mobile-core/usage`, and core shipped the `igs-usage` command. The code, the
command, its options and the `.igs-usage/` folder are unchanged; an app repo adds this package
next to core so `igs-usage` (its `usage:*` scripts and the pre-commit snapshot hook) keeps
working.

## The tracker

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
import { createUsageRecorder } from "@igs/mobile-usage";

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
  another repo. `--worktrees` (core 0.14.0) also reads the folders of the repo's other working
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
- **Worktrees (core 0.14.0):** a story worked in a linked worktree (`git worktree add`, often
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

## Verification

- `test/usage.test.mjs` covers the recorder, aggregator, accumulator, server, CLI and dashboard on
  both builds.

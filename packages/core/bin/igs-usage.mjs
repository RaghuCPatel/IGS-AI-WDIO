#!/usr/bin/env node
/**
 * Usage tracker CLI — the same recorder, aggregator and dashboard as
 * `@igs/mobile-core/usage`, for scripts and repos that don't call it from code.
 *
 * Usage:
 *   npx igs-usage serve   [--port 4319] [--host 127.0.0.1] [--log <file>]
 *   npx igs-usage summary [--limit 50] [--runs 200]
 *                           [--story <KEY> | --branch-name <name> | --branch <regex>]
 *                           [--since <date>] [--until <date>] [--log <file>]
 *   npx igs-usage record  --operation <name> --model <name> [--phase <label>]
 *                           [--input <units>] [--output <units>] [--cache-hit]
 *                           [--duration-ms <ms>] [--error <message>]
 *                           [--log <file>] [--rates <file>]
 *   npx igs-usage import-claude-code [--project <dir>] [--transcripts <dir>]... [--worktrees]
 *                           [--skill <name>]... [--skills-only] [--dry-run] [--verbose]
 *                           [--user <name>] [--log <file>] [--rates <file>]
 *   npx igs-usage reprice --unpriced [--dry-run] [--log <file>] [--rates <file>]
 *   npx igs-usage snapshot (--story <KEY> | --from-branch) [--import [--worktrees]] [--stage] [--quiet]
 *                           [--dir <story folder>] [--user <name>] [--project <dir>]
 *                           [--log <file>] [--rates <file>] [--dry-run]
 *                           [--part <name> [--transcripts <dir>]... [--branch <regex> |
 *                            --branch-name <name>] [--since <date>] [--until <date>]]
 *   npx igs-usage story-total (--story <KEY> [--dir <story folder>] | --all) [--format json|table|csv]
 *   npx igs-usage install-hook [--remove]
 *
 * `import-claude-code` reads this repo's Claude Code session transcripts and records their exact
 * token usage, one record per (session, skill, model, branch), skipping what was imported
 * before, and names the person on every record (`--user`, else `git config user.email`, else the
 * OS user name). `--worktrees` also reads the transcripts of the repo's other working trees (its
 * main checkout and every `git worktree` of it), whose sessions live under their own project
 * folders. It prints the counts; `--verbose` adds the records. `summary --story PROJ-12` covers
 * only that story's branches (`story/PROJ-12-…`, or `<prefix>/PROJ-12-…` for any one-segment
 * prefix such as `myapp/`); `--branch-name` one exact branch; `--branch`
 * takes any pattern instead;
 * `--since` / `--until` take a calendar date (UTC day, `--until` inclusive) or an ISO date-time
 * with a zone (`…Z` or `…+05:30`); anything else exits 2.
 * `reprice --unpriced` prices records written with `cost: null` from the current rate table;
 * records that already have a cost are never changed.
 * `snapshot` writes the person's usage on one story to `<story folder>/usage/<email>.json` (the
 * folder is `apps/<App>/test-artifacts/<KEY>` unless `--dir` says otherwise), so it can be
 * committed and shared; `--import` imports the latest Claude Code sessions first, `--from-branch`
 * takes the story from the current story branch — `story/<KEY>-…` or `<prefix>/<KEY>-…` with an
 * upper-case key, e.g. `myapp/PROJ-607-automation` (and does nothing on any other branch),
 * `--stage` runs `git add` on a file that changed, `--quiet` prints nothing when there is nothing
 * to do, `--dry-run` imports into a temporary copy of the log and prints the snapshot it would
 * write, writing nothing. A file whose totals did not change is left alone. `--import --worktrees`
 * also imports the sessions of the repo's other working trees (main checkout and linked
 * worktrees); only their records on the story's branches reach the snapshot.
 * Work that is not on the story's branches (a session run from another folder, another branch) is
 * recorded deliberately as a named slice: `--part <name>` writes `<email>~<name>.json` beside the
 * branch snapshot, chosen by `--transcripts <dir>` (imports those transcript folders and keeps
 * only their sessions, on any branch), `--branch <regex>` / `--branch-name <name>` and/or
 * `--since` / `--until` (as in `summary`); a slice never counts records on the story's own
 * branches. These choosing flags need `--part` (or `--dry-run`), and `--transcripts` needs
 * `--since`, `--until`, `--branch` or `--branch-name` too. `story-total` sums every person's
 * snapshot of the story; `--all` instead lists every story that has snapshots (one row each, and a
 * grand total) and `--format table|csv` prints that list as a table or CSV for a report. `install-hook` adds a pre-commit step that runs
 * `snapshot --from-branch --import --quiet --stage` (set `IGS_USAGE_SNAPSHOT=off` to skip it);
 * the hook never blocks a commit.
 * Defaults: log `$IGS_USAGE_LOG` or `.igs-usage/usage.jsonl`; rates `$IGS_USAGE_RATES` or
 * `.igs-usage/rates.json` (both relative to the current directory).
 * Exit: 0 ok · 1 the command failed · 2 bad arguments.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import {
  createUsageRecorder,
  buildUsageSnapshot,
  claudeCodeSessionIds,
  DEFAULT_USAGE_PORT,
  defaultUsageLogFile,
  defaultUsageUser,
  findStoryDir,
  importClaudeCodeUsage,
  repriceUnpricedUsage,
  startUsageServer,
  resolveSummaryFilters,
  storyKeyOf,
  summarizeUsage,
  totalAllStoriesUsage,
  totalStoryUsage,
  usageSnapshotPath,
  writeUsageSnapshot,
} from "../dist/usage/index.mjs";

const USAGE = `Usage: igs-usage <serve|summary|record|import-claude-code|reprice|snapshot|story-total|install-hook> [options]
  serve    --port <n> --host <addr> --log <file>
  summary  --limit <n> --runs <n> [--story <KEY> | --branch-name <name> | --branch <regex>]
           --since <date> --until <date> --log <file>
  record   --operation <name> --model <name> [--phase <label>] [--input <n>] [--output <n>]
           [--cache-hit] [--duration-ms <n>] [--error <message>] [--log <file>] [--rates <file>]
  import-claude-code [--project <dir>] [--transcripts <dir>]... [--worktrees] [--skill <name>]...
           [--skills-only] [--dry-run] [--verbose] [--user <name>] [--log <file>] [--rates <file>]
  reprice  --unpriced [--dry-run] [--log <file>] [--rates <file>]
  snapshot (--story <KEY> | --from-branch) [--import [--worktrees]] [--stage] [--quiet] [--dir <folder>]
           [--user <name>] [--project <dir>] [--log <file>] [--rates <file>] [--dry-run]
           [--part <name> [--transcripts <dir>]... [--branch <regex> | --branch-name <name>]
            [--since <date>] [--until <date>]]
  story-total (--story <KEY> [--dir <folder>] | --all) [--format json|table|csv]
  install-hook [--remove]`;

/** The options each command accepts; anything else is a usage error (exit 2), never ignored. */
const COMMANDS = {
  serve: ["log", "port", "host"],
  summary: ["log", "limit", "runs", "branch", "branch-name", "story", "since", "until"],
  record: [
    "log",
    "rates",
    "operation",
    "model",
    "phase",
    "input",
    "output",
    "cache-hit",
    "duration-ms",
    "error",
  ],
  "import-claude-code": [
    "log",
    "rates",
    "project",
    "transcripts",
    "worktrees",
    "skill",
    "skills-only",
    "dry-run",
    "verbose",
    "user",
  ],
  reprice: ["log", "rates", "unpriced", "dry-run"],
  snapshot: [
    "log",
    "rates",
    "project",
    "user",
    "story",
    "from-branch",
    "dir",
    "import",
    "stage",
    "quiet",
    "dry-run",
    "part",
    "transcripts",
    "worktrees",
    "branch",
    "branch-name",
    "since",
    "until",
  ],
  "story-total": ["story", "dir", "all", "format"],
  "install-hook": ["remove"],
};

const OPTIONS = {
  log: { type: "string" },
  rates: { type: "string" },
  port: { type: "string" },
  host: { type: "string" },
  limit: { type: "string" },
  operation: { type: "string" },
  model: { type: "string" },
  phase: { type: "string" },
  input: { type: "string" },
  output: { type: "string" },
  "cache-hit": { type: "boolean" },
  "duration-ms": { type: "string" },
  error: { type: "string" },
  project: { type: "string" },
  transcripts: { type: "string", multiple: true },
  worktrees: { type: "boolean" },
  skill: { type: "string", multiple: true },
  "skills-only": { type: "boolean" },
  "dry-run": { type: "boolean" },
  verbose: { type: "boolean" },
  branch: { type: "string" },
  "branch-name": { type: "string" },
  user: { type: "string" },
  story: { type: "string" },
  since: { type: "string" },
  until: { type: "string" },
  runs: { type: "string" },
  unpriced: { type: "boolean" },
  "from-branch": { type: "boolean" },
  dir: { type: "string" },
  part: { type: "string" },
  import: { type: "boolean" },
  stage: { type: "boolean" },
  quiet: { type: "boolean" },
  all: { type: "boolean" },
  format: { type: "string" },
  remove: { type: "boolean" },
};

const [command, ...rest] = process.argv.slice(2);

if (!Object.hasOwn(COMMANDS, command ?? "")) {
  console.error(USAGE);
  process.exit(2);
}

let values;
try {
  ({ values } = parseArgs({
    args: rest,
    options: Object.fromEntries(COMMANDS[command].map((name) => [name, OPTIONS[name]])),
  }));
} catch (e) {
  console.error(`${command}: ${e.message}\n\n${USAGE}`);
  process.exit(2);
}

/** Parses an optional numeric option; exits 2 on anything that isn't a number. */
function num(name) {
  const raw = values[name];
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) {
    console.error(`--${name} must be a number, got "${raw}"`);
    process.exit(2);
  }
  return n;
}

try {
  if (command === "serve") {
    const { url } = await startUsageServer({
      logFile: values.log,
      port: num("port") ?? DEFAULT_USAGE_PORT,
      host: values.host,
    });
    console.log(`Usage dashboard: ${url}  (Ctrl+C to stop)`);
  } else if (command === "summary") {
    const options = {
      limit: num("limit"),
      runsLimit: num("runs"),
      branch: values.branch,
      branchName: values["branch-name"],
      story: values.story,
      since: values.since,
      until: values.until,
    };
    try {
      resolveSummaryFilters(options);
    } catch (e) {
      console.error(`summary: ${e.message}`);
      process.exit(2);
    }
    console.log(JSON.stringify(summarizeUsage(values.log, options), null, 2));
  } else if (command === "record") {
    if (!values.operation || !values.model) {
      console.error(`record needs --operation and --model\n\n${USAGE}`);
      process.exit(2);
    }
    const recorder = createUsageRecorder({ logFile: values.log, ratesFile: values.rates });
    const record = recorder.record({
      operation: values.operation,
      model: values.model,
      phase: values.phase,
      input_units: num("input"),
      output_units: num("output"),
      cache_hit: values["cache-hit"] === true,
      duration_ms: num("duration-ms"),
      error: values.error,
    });
    console.log(JSON.stringify(record));
  } else if (command === "import-claude-code") {
    const result = importClaudeCodeUsage({
      projectDir: values.project,
      transcriptDirs: values.transcripts,
      worktrees: values.worktrees === true,
      skillNames: values.skill,
      skillsOnly: values["skills-only"] === true,
      dryRun: values["dry-run"] === true,
      user: values.user,
      logFile: values.log,
      ratesFile: values.rates,
    });
    for (const w of result.warnings) console.error(`warning: ${w}`);
    const shown = values.verbose ? result : { ...result, records: result.records.length };
    console.log(JSON.stringify(shown, null, 2));
  } else if (command === "reprice") {
    if (values.unpriced !== true) {
      console.error(
        "reprice needs --unpriced: only records written without a cost are priced; " +
          `records that have a cost are never changed\n\n${USAGE}`,
      );
      process.exit(2);
    }
    const result = repriceUnpricedUsage({
      logFile: values.log,
      ratesFile: values.rates,
      dryRun: values["dry-run"] === true,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (command === "snapshot") {
    runSnapshot();
  } else if (command === "story-total") {
    runStoryTotal();
  } else if (command === "install-hook") {
    installHook(values.remove === true);
  }
} catch (e) {
  console.error(`igs-usage ${command}: ${e.message}`);
  process.exit(1);
}

/** The branch checked out in the current directory, or undefined (detached head, not a repo). */
function currentBranch() {
  try {
    const b = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return b === "" || b === "HEAD" ? undefined : b;
  } catch {
    return undefined;
  }
}

/** `snapshot`: import (optional), then write this person's snapshot of the story. */
function runSnapshot() {
  const quiet = values.quiet === true;
  const say = (message) => {
    if (!quiet) console.log(message);
  };
  const bad = (message) => {
    console.error(`snapshot: ${message}\n\n${USAGE}`);
    process.exit(2);
  };
  if ((values.story === undefined) === (values["from-branch"] !== true)) {
    bad("needs --story <KEY> or --from-branch, not both");
  }
  const dryRun = values["dry-run"] === true;
  const transcripts = values.transcripts;
  const choosing = ["transcripts", "branch", "branch-name", "since", "until"].filter(
    (name) => values[name] !== undefined,
  );
  const part = values.part === undefined ? undefined : values.part.trim();
  if (part === "") bad("--part needs a name");
  if (part !== undefined && choosing.length === 0) {
    bad(
      "--part needs --transcripts, --branch, --branch-name, --since or --until to choose its work",
    );
  }
  if (part === undefined && choosing.length > 0 && !dryRun) {
    bad(
      `--${choosing[0]} chooses work outside the story's branches: give --part <name> so it is ` +
        "written beside the branch snapshot, or --dry-run to only look",
    );
  }
  if (
    transcripts !== undefined &&
    !["since", "until", "branch", "branch-name"].some((name) => values[name] !== undefined)
  ) {
    bad("--transcripts needs --since, --until, --branch or --branch-name to narrow its sessions");
  }
  if (values.worktrees === true && (values.import !== true || transcripts !== undefined)) {
    bad(
      "--worktrees goes with --import (and not with --transcripts, which names the folders itself)",
    );
  }
  const filters = {
    branch: values.branch,
    branchName: values["branch-name"],
    since: values.since,
    until: values.until,
  };
  try {
    resolveSummaryFilters(filters);
  } catch (e) {
    bad(e.message);
  }

  const story = values.story?.trim() || (storyKeyOf(currentBranch() ?? "") ?? undefined);
  if (!story) {
    say("snapshot: not on a story branch (story/<KEY>… or <prefix>/<KEY>…), nothing to do");
    return;
  }
  const user = values.user?.trim() || defaultUsageUser(process.cwd());
  if (!user) {
    console.error("snapshot: no person known — set `git config user.email` or give --user");
    process.exit(1);
  }
  // A dry run reads and imports into a temporary copy of the log, so nothing real is written.
  const realLog = path.resolve(values.log ?? defaultUsageLogFile());
  let logFile = realLog;
  let tmp;
  if (dryRun) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "igs-usage-dry-"));
    logFile = path.join(tmp, "usage.jsonl");
    if (fs.existsSync(realLog)) fs.copyFileSync(realLog, logFile);
  }
  try {
    if (values.import === true || transcripts !== undefined) {
      const result = importClaudeCodeUsage({
        projectDir: values.project,
        transcriptDirs: transcripts,
        worktrees: values.worktrees === true,
        // Another folder's sessions may run for days: only the window's messages are taken.
        ...(transcripts === undefined ? {} : { since: values.since, until: values.until }),
        user,
        logFile,
        ratesFile: values.rates,
      });
      if (!quiet) for (const w of result.warnings) console.error(`warning: ${w}`);
    }
    const sessions = transcripts === undefined ? undefined : claudeCodeSessionIds(transcripts);
    const snapshot = buildUsageSnapshot({ story, user, logFile, part, sessions, ...filters });
    const dir = values.dir ?? findStoryDir(process.cwd(), story);
    if (dryRun) {
      console.log(
        JSON.stringify(
          {
            dry_run: true,
            story,
            user,
            // A choice without --part would be refused for real, so it names no file.
            file:
              snapshot && dir && (part !== undefined || choosing.length === 0)
                ? usageSnapshotPath(dir, snapshot)
                : null,
            ...(sessions === undefined ? {} : { sessions_in_transcripts: sessions.length }),
            snapshot,
          },
          null,
          2,
        ),
      );
      return;
    }
    if (!dir) {
      // On a branch whose story folder doesn't exist yet there is nothing to write into.
      if (quiet) return;
      console.error(`snapshot: no folder for ${story} under apps/*/test-artifacts (give --dir)`);
      process.exit(1);
    }
    if (!snapshot) {
      say(`snapshot: no usage recorded for ${story} by ${user}${part ? ` (part ${part})` : ""}`);
      return;
    }
    writeAndReport(dir, snapshot, story, user, quiet);
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Writes the snapshot, stages it with `--stage`, and prints what happened. */
function writeAndReport(dir, snapshot, story, user, quiet) {
  const result = writeUsageSnapshot(dir, snapshot);
  if (values.stage === true && result.status !== "unchanged") {
    execFileSync("git", ["-C", path.dirname(result.file), "add", "--", result.file], {
      stdio: ["ignore", "ignore", "inherit"],
    });
  }
  if (quiet && result.status === "unchanged") return;
  console.log(
    JSON.stringify({
      file: result.file,
      status: result.status,
      story,
      user,
      ...(snapshot.part === undefined ? {} : { part: snapshot.part }),
      cost: snapshot.totals.cost,
      unknown_cost_calls: snapshot.totals.unknown_cost_calls,
      active_ms: snapshot.active_ms,
    }),
  );
}

/** `install-hook`: adds (or with `--remove`, takes out) the pre-commit step; safe to repeat. */
function installHook(remove) {
  const HOOK_START = "# >>> igs-usage snapshot (managed by igs-usage install-hook) >>>";
  const HOOK_END = "# <<< igs-usage snapshot <<<";
  const HOOK_BLOCK = [
    HOOK_START,
    'if [ "$IGS_USAGE_SNAPSHOT" != "off" ]; then',
    "  npx --no-install igs-usage snapshot --from-branch --import --quiet --stage || true",
    "fi",
    HOOK_END,
  ].join("\n");
  const husky = path.resolve(".husky");
  let file;
  if (fs.existsSync(husky) && fs.statSync(husky).isDirectory()) {
    file = path.join(husky, "pre-commit");
  } else {
    try {
      file = path.resolve(
        execFileSync("git", ["rev-parse", "--git-path", "hooks/pre-commit"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim(),
      );
    } catch {
      console.error("install-hook: not in a git repository");
      process.exit(1);
    }
  }
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
  const start = existing.indexOf(HOOK_START);
  const end = existing.indexOf(HOOK_END);
  const has = start !== -1 && end > start;
  const without = has
    ? (existing.slice(0, start) + existing.slice(end + HOOK_END.length)).replace(/\n{3,}/g, "\n\n")
    : existing;
  let next;
  if (remove) {
    if (!has) {
      console.log(`install-hook: no igs-usage step in ${file}`);
      return;
    }
    next = without.replace(/\n+$/, "\n");
  } else {
    const base =
      without === "" && !file.includes(`${path.sep}.husky${path.sep}`) ? "#!/bin/sh\n" : without;
    // Kept where it was when it already exists, otherwise added at the end (after lint-staged).
    next = has
      ? existing.slice(0, start) + HOOK_BLOCK + existing.slice(end + HOOK_END.length)
      : `${base.replace(/\n*$/, base === "" ? "" : "\n")}${HOOK_BLOCK}\n`;
  }
  if (next === existing) {
    console.log(`install-hook: ${file} is already up to date`);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  try {
    fs.chmodSync(file, 0o755);
  } catch {
    // Not every file system has an execute bit (Windows); git records it from the index there.
  }
  console.log(`install-hook: ${remove ? "removed the step from" : "wrote the step to"} ${file}`);
}

/** `story-total`: one story's total, or with `--all` every story's row and the grand total. */
function runStoryTotal() {
  const FORMATS = ["json", "table", "csv"];
  const format = values.format ?? "json";
  if (!FORMATS.includes(format)) {
    console.error(`story-total: --format must be one of ${FORMATS.join(", ")}, got "${format}"`);
    process.exit(2);
  }
  if (values.all === true) {
    if (values.story !== undefined || values.dir !== undefined) {
      console.error(`story-total: --all can't be combined with --story or --dir\n\n${USAGE}`);
      process.exit(2);
    }
    const all = totalAllStoriesUsage(process.cwd());
    if (format === "json") console.log(JSON.stringify(all, null, 2));
    else console.log(formatAllStories(all, format));
    return;
  }
  const story = values.story?.trim();
  if (!story) {
    console.error(`story-total needs --story or --all\n\n${USAGE}`);
    process.exit(2);
  }
  if (format !== "json") {
    console.error("story-total: --format table|csv is for --all; one story prints JSON");
    process.exit(2);
  }
  const dir = values.dir ?? findStoryDir(process.cwd(), story);
  if (!dir) {
    console.error(`story-total: no folder for ${story} under apps/*/test-artifacts (give --dir)`);
    process.exit(1);
  }
  console.log(JSON.stringify(totalStoryUsage(dir, story), null, 2));
}

function hours(ms) {
  return `${(ms / 3600000).toFixed(1)} h`;
}
function dollars(n) {
  return `$${n.toFixed(2)}`;
}
function day(ts) {
  return ts ? ts.slice(0, 10) : "";
}

/** The all-stories list as a fixed-width table or CSV; a cost with unpriced records reads `≥`. */
function formatAllStories(all, format) {
  const rows = all.stories.map((s) => [
    s.story,
    s.app,
    String(s.people),
    s.users.join("; "),
    (s.unknown_cost_calls > 0 ? "≥" : "") + dollars(s.cost),
    hours(s.active_ms),
    day(s.first_ts),
    day(s.last_ts),
  ]);
  rows.push([
    "TOTAL",
    "",
    String(all.people),
    "",
    (all.totals.unknown_cost_calls > 0 ? "≥" : "") + dollars(all.totals.cost),
    hours(all.active_ms),
    "",
    "",
  ]);
  const head = ["Story", "App", "People", "Who", "Cost", "Active time", "From", "To"];
  if (format === "csv") {
    const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  }
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) =>
    r
      .map((v, i) => v.padEnd(widths[i]))
      .join("  ")
      .trimEnd();
  return [line(head), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

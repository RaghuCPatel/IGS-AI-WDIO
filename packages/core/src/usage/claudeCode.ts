/**
 * Claude Code session import — feeds agent sessions into the usage log.
 *
 * Claude Code saves every session as a JSON Lines transcript under
 * `<config dir>/projects/<project slug>/<session id>.jsonl` (subagents under
 * `<session id>/subagents/*.jsonl`). Each assistant message carries the API's exact token usage.
 * This module reads those transcripts, works out which skill each message belongs to, and writes
 * one usage record per (session, skill, model, git branch) through the normal recorder — so the
 * existing summary, CLI and dashboard show cost by skill, by model, by run and by branch.
 *
 * - **Skill attribution.** A session is split where a known skill starts: a `/skill-name` command
 *   or a `Skill` tool call. Messages before the first skill go under {@link NO_SKILL}. A skill run
 *   lasts until the next skill starts — Claude Code records no end. Subagent messages go to the
 *   skill that was running when they were sent. Only names in `skillNames` count, so built-in
 *   commands (`/model`, `/clear`) and other tools' skills never start a run.
 * - **Exact numbers only.** Tokens come from the transcript's `usage`; nothing is estimated. A
 *   message repeated across lines (one line per content block) is counted once, by message id,
 *   with the largest value seen for each field. Fast mode or a non-standard service tier is
 *   recorded under its own model key (`<model>:fast`), so it is never priced at standard rates.
 * - **Idempotent, with the log as the only record.** Every record lists the messages it sums in
 *   `sources`, each with its running token totals. A re-run reads those back and imports only
 *   what is new: a new message, or the growth of one imported while still being written. Each
 *   line is self-contained, so a crash part-way through leaves nothing to reconcile, and deleting
 *   the log re-imports everything. A lock file stops two imports running at once.
 *
 * - **Who and how long.** Every record carries `user` — `--user`, else the repo's
 *   `git config user.email`, else the OS user name — since a transcript lives in that person's own
 *   Claude Code folder. `active_ms` is worked out over the whole session's timeline, continuing from
 *   the session's last message already in the log: each gap between two consecutive messages, if
 *   it is at most {@link ACTIVE_GAP_MS}, is credited once, to the record holding the later message
 *   (so models working at the same time, or a later import, never count a gap twice or lose it).
 *   Both are estimates of who and how long, not exact.
 *
 * Not covered: background calls Claude Code makes outside the transcript (e.g. session titles),
 * server-side tool fees (web search), and other agents (Copilot has no per-session token data).
 *
 * @module @igs/mobile-core/usage
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { withFileLock } from "../internal/lock";
import {
  buildUsageRecord,
  createUsageRecorder,
  defaultUsageLogFile,
  defaultUsageRatesFile,
  loadUsageRates,
  type UsageEntry,
  type UsageRates,
  type UsageRecord,
  type UsageSource,
} from "./record";
import { resolveSummaryFilters } from "./summary";

/** Operation name for session messages sent before any known skill started. */
export const NO_SKILL = "(no skill)";

/** A gap between two messages longer than this is idle time, left out of `active_ms` (15 min). */
export const ACTIVE_GAP_MS = 15 * 60 * 1000;

/** Phase written on every imported record. */
export const CLAUDE_CODE_PHASE = "claude-code";

/** The token fields of a message, in the order they are summed and compared. */
const UNIT_KEYS = [
  "input_units",
  "output_units",
  "cache_read_units",
  "cache_write_units",
  "cache_write_long_units",
] as const;
type UnitKey = (typeof UNIT_KEYS)[number];
type Units = Record<UnitKey, number>;

/** One assistant message's usage, attributed to a skill. */
export interface ClaudeCodeMessage extends Units {
  /**
   * The de-duplication key: the API message id, else `req:<request id>`, else `uuid:<entry uuid>`
   * (prefixed so a fallback can never equal a real message id).
   */
  id: string;
  /** The skill running when the message was sent, or {@link NO_SKILL}. */
  skill: string;
  /** The model, plus `:<speed>` / `:<service tier>` when not standard (e.g. `claude-opus-5-5:fast`). */
  model: string;
  /** ISO-8601 timestamp of the transcript entry. */
  ts: string;
  /** The git branch the transcript recorded for the message, when it recorded one. */
  branch?: string;
}

/** Options for {@link importClaudeCodeUsage}. Every field is optional. */
export interface ClaudeCodeImportOptions {
  /** The repo whose sessions to import. Default: the current directory. */
  projectDir?: string;
  /** Transcript folders to read instead of looking them up from `projectDir`. */
  transcriptDirs?: string[];
  /**
   * Also read the transcript folders of the repo's other working trees — its main checkout and
   * every linked worktree ({@link findClaudeCodeWorktreeTranscriptDirs}). Default `false`: only
   * `projectDir`'s own folders, as before. Ignored when `transcriptDirs` is given.
   */
  worktrees?: boolean;
  /** Claude Code's config folder. Default: `$CLAUDE_CONFIG_DIR`, else `~/.claude`. */
  claudeConfigDir?: string;
  /**
   * Names that count as skills. Default: the folders holding a `SKILL.md` under
   * `<projectDir>/.claude/skills` and `<projectDir>/.github/skills`.
   */
  skillNames?: string[];
  /** Skip messages sent outside any known skill. Default `false` (they import as {@link NO_SKILL}). */
  skillsOnly?: boolean;
  /** Report what would be imported without writing anything. */
  dryRun?: boolean;
  /**
   * Import only messages sent at or after this time: a date (`YYYY-MM-DD`, start of that UTC
   * day) or an ISO date-time with a zone, as the summary's `since`. Messages outside the window
   * are not imported now and are picked up by a later import without one. Throws on a bad date.
   */
  since?: string;
  /** Import only messages sent before the end of this UTC day (a date) or this instant. */
  until?: string;
  /**
   * Who the imported sessions belong to. Default: `git config user.email` in `projectDir`, else
   * the OS user name.
   */
  user?: string;
  /** Usage log. Default: {@link defaultUsageLogFile}. */
  logFile?: string;
  rates?: UsageRates;
  ratesFile?: string;
}

/** What an import did. */
export interface ClaudeCodeImportResult {
  log_file: string;
  /** The `user` written on this run's records (none when it could not be worked out). */
  user?: string;
  transcript_dirs: string[];
  skill_names: number;
  sessions_scanned: number;
  /** Messages (or growth of earlier-imported messages) recorded by this run. */
  messages_imported: number;
  messages_already_imported: number;
  /** The records written (or, on a dry run, that would be written). */
  records: UsageRecord[];
  warnings: string[];
}

/** Claude Code's projects folder: `<config dir>/projects`. */
export function claudeCodeProjectsDir(configDir?: string): string {
  const base = configDir ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude");
  return path.join(base, "projects");
}

/** The folder name Claude Code uses for a project: every non-alphanumeric character becomes `-`. */
export function claudeCodeProjectSlug(projectDir: string): string {
  return path.resolve(projectDir).replace(/[^A-Za-z0-9]/g, "-");
}

/**
 * The transcript folders of `projectDir`: its own, plus those of sessions started in a folder
 * inside it (a subfolder, or a worktree under `.claude/worktrees/`). Slugs are lossy — a sibling
 * `repo-old` starts like `repo`, and `my.repo` has the same slug as `my-repo` — so a folder is
 * kept only when its transcripts' working directory is inside `projectDir`; an exact-slug folder
 * whose transcripts record no working directory is kept. On Windows the name match ignores case,
 * because the same folder can be recorded as `c:\…` by one client and `C:\…` by another.
 */
export function findClaudeCodeTranscriptDirs(projectDir: string, configDir?: string): string[] {
  const root = claudeCodeProjectsDir(configDir);
  if (!fs.existsSync(root)) return [];
  const project = path.resolve(projectDir);
  const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
  const slug = fold(claudeCodeProjectSlug(project));
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => {
      if (!d.isDirectory()) return false;
      const name = fold(d.name);
      const exact = name === slug;
      if (!exact && !name.startsWith(`${slug}-`)) return false;
      const cwd = transcriptCwd(path.join(root, d.name));
      return cwd === null ? exact : isInside(project, cwd);
    })
    .map((d) => path.join(root, d.name))
    .sort();
}

/**
 * Every working tree of the git repo holding `dir`: its main checkout first, then each linked
 * worktree (`git worktree add`), as `git worktree list --porcelain` names them. A bare entry is
 * left out. Returns `[]` when `dir` is not in a git repo or git is not installed; never throws.
 */
export function gitWorktreeDirs(dir: string): string[] {
  let out: string;
  try {
    out = execFileSync("git", ["worktree", "list", "--porcelain"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    });
  } catch {
    return [];
  }
  const dirs: string[] = [];
  for (const block of out.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const head = lines.find((l) => l.startsWith("worktree "));
    if (head && !lines.includes("bare")) dirs.push(path.resolve(head.slice("worktree ".length)));
  }
  return dirs;
}

/**
 * The transcript folders of `projectDir` and of every other working tree of the same repo (its
 * main checkout and linked worktrees, from {@link gitWorktreeDirs} unless `worktreeDirs` is
 * given). A story worked in a linked worktree leaves its sessions under that worktree's own
 * project folder, which the repo-root lookup alone ({@link findClaudeCodeTranscriptDirs}) never
 * reads. Each tree's folders are found by slug as there; a folder whose transcripts' working
 * directory is inside a tree is also kept when its name differs (Windows records a short
 * `C:\Users\ABCDEF~1\…` path for some folders, which slugs differently from the long path git
 * prints). Only the repo's own trees are read, never an unrelated folder; which records count is
 * left to the caller's filters (a snapshot keeps only the story's branches).
 */
export function findClaudeCodeWorktreeTranscriptDirs(
  projectDir: string,
  configDir?: string,
  worktreeDirs: readonly string[] = gitWorktreeDirs(projectDir),
): string[] {
  const trees = [
    ...new Set([path.resolve(projectDir), ...worktreeDirs.map((d) => path.resolve(d))]),
  ];
  const found = new Set(trees.flatMap((t) => findClaudeCodeTranscriptDirs(t, configDir)));
  const root = claudeCodeProjectsDir(configDir);
  if (fs.existsSync(root)) {
    const realTrees = trees.map(longPath);
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      const dir = path.join(root, d.name);
      if (!d.isDirectory() || found.has(dir)) continue;
      const cwd = transcriptCwd(dir);
      if (cwd === null) continue;
      const realCwd = longPath(cwd);
      if (realTrees.some((t) => isInside(t, realCwd))) found.add(dir);
    }
  }
  return [...found].sort();
}

/**
 * `p` resolved, with Windows short (8.3) names expanded and links followed in the part of it that
 * exists (its nearest existing folder); the rest is kept as written.
 */
function longPath(p: string): string {
  let head = path.resolve(p);
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(head), ...tail);
    } catch {
      const up = path.dirname(head);
      if (up === head) return path.resolve(p);
      tail.unshift(path.basename(head));
      head = up;
    }
  }
}

/**
 * The session ids in transcript folders: the `<session id>.jsonl` files directly in each folder
 * (the same files {@link importClaudeCodeUsage} reads). A folder that does not exist adds none.
 * Imported records name their session in `run_id` (`<session id>/<skill>`), so this list can
 * narrow a summary or snapshot to the sessions of chosen folders (`sessions` option).
 */
export function claudeCodeSessionIds(transcriptDirs: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const dir of transcriptDirs) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".jsonl")) ids.add(f.slice(0, -".jsonl".length));
    }
  }
  return [...ids].sort();
}

/** Skill names found as `<dir>/<name>/SKILL.md` under `.claude/skills` and `.github/skills`. */
export function readProjectSkillNames(projectDir: string): string[] {
  const names = new Set<string>();
  for (const sub of [".claude/skills", ".github/skills"]) {
    const dir = path.join(projectDir, sub);
    if (!fs.existsSync(dir)) continue;
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.isDirectory() && fs.existsSync(path.join(dir, d.name, "SKILL.md"))) names.add(d.name);
    }
  }
  return [...names].sort();
}

/**
 * Reads one session: its main transcript plus any subagent transcripts. Returns one entry per
 * distinct assistant message with non-zero usage, attributed to the skill running at the time.
 * Unparseable lines are skipped.
 */
export function readClaudeCodeSession(
  mainText: string,
  subagentTexts: readonly string[],
  skillNames: Iterable<string>,
): ClaudeCodeMessage[] {
  const skills = new Set(skillNames);
  const known = (name: unknown): string | null => {
    if (typeof name !== "string") return null;
    const bare = name.replace(/^\/+/, "").trim();
    if (skills.has(bare)) return bare;
    // A plugin-qualified name (`plugin:skill`) counts as the repo's skill of the same name.
    const tail = bare.slice(bare.lastIndexOf(":") + 1);
    return skills.has(tail) ? tail : null;
  };

  // Skill runs in the main transcript, in order: [start time, skill].
  const starts: Array<[number, string]> = [];
  const messages = new Map<string, ClaudeCodeMessage>();
  const keep = (msg: ClaudeCodeMessage) => {
    const prev = messages.get(msg.id);
    if (!prev) {
      messages.set(msg.id, msg);
      return;
    }
    for (const k of UNIT_KEYS) prev[k] = Math.max(prev[k], msg[k]);
    // A later line of the same message may be the one that starts a skill (its Skill tool call):
    // the message belongs to that skill.
    prev.skill = msg.skill;
    if (msg.branch) prev.branch = msg.branch;
  };
  let current = NO_SKILL;

  for (const entry of parseLines(mainText)) {
    const started = skillStartedBy(entry, known);
    if (started) {
      current = started;
      starts.push([timeOf(entry), started]);
    }
    const msg = toMessage(entry, current);
    if (msg) keep(msg);
  }

  // Subagent messages belong to the skill running when they were sent.
  const skillAt = (t: number): string => {
    let skill = NO_SKILL;
    for (const [start, name] of starts) {
      if (start <= t) skill = name;
      else break;
    }
    return skill;
  };
  for (const text of subagentTexts) {
    for (const entry of parseLines(text)) {
      const msg = toMessage(entry, skillAt(timeOf(entry)));
      if (msg) keep(msg);
    }
  }
  return [...messages.values()];
}

/**
 * Sums messages into one usage entry per (skill, model, branch), with `run_id`
 * `<session id>/<skill>` and the git branch when the transcript recorded one. `active_ms` comes
 * from {@link sessionActiveCredits}, continuing from `previousLast` (the session's last message
 * time already in the log, per branch; see {@link sessionTimeKey}).
 *
 * `sources` lists each message with its running totals — `totals.get(id)` when given (a message
 * imported before and now topped up), else the message's own units. `ts` is the last message's
 * time and `duration_ms` the span from first to last message.
 */
export function aggregateClaudeCodeMessages(
  sessionId: string,
  messages: readonly ClaudeCodeMessage[],
  totals?: ReadonlyMap<string, Units>,
  previousLast?: ReadonlyMap<string, number>,
): UsageEntry[] {
  const credits = sessionActiveCredits(sessionId, messages, previousLast);
  const groups = new Map<string, ClaudeCodeMessage[]>();
  for (const m of messages) {
    const key = `${m.skill}\u0000${m.model}\u0000${m.branch ?? ""}`;
    const group = groups.get(key);
    if (group) group.push(m);
    else groups.set(key, [m]);
  }
  const entries: UsageEntry[] = [];
  for (const group of groups.values()) {
    const times = group.map((m) => Date.parse(m.ts)).filter(Number.isFinite);
    const first = times.length ? Math.min(...times) : NaN;
    const last = times.length ? Math.max(...times) : NaN;
    const sum = (k: UnitKey) => group.reduce((n, m) => n + m[k], 0);
    const active = group.reduce((n, m) => n + (credits.get(m) ?? 0), 0);
    const sources = group.map((m): UsageSource => {
      const t = totals?.get(m.id) ?? m;
      return [
        m.id,
        t.input_units,
        t.output_units,
        t.cache_read_units,
        t.cache_write_units,
        t.cache_write_long_units,
      ];
    });
    entries.push({
      operation: group[0].skill,
      model: group[0].model,
      phase: CLAUDE_CODE_PHASE,
      run_id: `${sessionId}/${group[0].skill}`,
      input_units: sum("input_units"),
      output_units: sum("output_units"),
      cache_read_units: sum("cache_read_units"),
      cache_write_units: sum("cache_write_units"),
      cache_write_long_units: sum("cache_write_long_units"),
      duration_ms: Number.isFinite(first) ? last - first : 0,
      active_ms: active,
      ts: Number.isFinite(last) ? new Date(last).toISOString() : undefined,
      ...(group[0].branch ? { branch: group[0].branch } : {}),
      sources,
    });
  }
  return entries.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
}

/**
 * Working time across message times (epoch ms, any order): the sum of the gaps between
 * consecutive messages, leaving out each gap longer than {@link ACTIVE_GAP_MS}. One message → 0.
 */
export function activeMs(times: readonly number[]): number {
  const sorted = [...times].filter(Number.isFinite).sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap <= ACTIVE_GAP_MS) total += gap;
  }
  return total;
}

/** The key of one session's timeline on one branch, as used for `previousLast`. */
export function sessionTimeKey(sessionId: string, branch: string | undefined): string {
  return `${sessionId}\u0000${branch ?? ""}`;
}

/**
 * Active-time credit per message, over each (session, branch) timeline: messages in time order,
 * starting from `previousLast` for that timeline when given; a gap of at most
 * {@link ACTIVE_GAP_MS} is credited to the later message. A message at or before the previous
 * one (a top-up of an already-imported message, or a parallel subagent's) gets nothing for it.
 */
export function sessionActiveCredits(
  sessionId: string,
  messages: readonly ClaudeCodeMessage[],
  previousLast?: ReadonlyMap<string, number>,
): Map<ClaudeCodeMessage, number> {
  const credits = new Map<ClaudeCodeMessage, number>();
  const timelines = new Map<string, Array<[number, ClaudeCodeMessage]>>();
  for (const m of messages) {
    const t = Date.parse(m.ts);
    if (!Number.isFinite(t)) continue;
    const key = sessionTimeKey(sessionId, m.branch);
    const list = timelines.get(key);
    if (list) list.push([t, m]);
    else timelines.set(key, [[t, m]]);
  }
  for (const [key, list] of timelines) {
    list.sort((a, b) => a[0] - b[0]);
    let prev = previousLast?.get(key) ?? NaN;
    for (const [t, m] of list) {
      const gap = t - prev;
      if (gap > 0 && gap <= ACTIVE_GAP_MS) credits.set(m, gap);
      if (!(t <= prev)) prev = t;
    }
  }
  return credits;
}

/**
 * Who is importing: `git config user.email` in `dir`, else the OS user name, else undefined.
 * Never throws (no git, not a repo, no email set).
 */
export function defaultUsageUser(dir: string): string | undefined {
  try {
    const email = execFileSync("git", ["config", "user.email"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    }).trim();
    if (email !== "") return email;
  } catch {
    // No git, not a repo, or no email configured: fall through.
  }
  try {
    const name = os.userInfo().username.trim();
    return name === "" ? undefined : name;
  } catch {
    return undefined;
  }
}

/**
 * Imports the project's Claude Code sessions into the usage log. What was imported before is
 * read back from the log's `sources`, and only what is new is recorded. Holds `<log>.lock` while
 * it writes, and throws if another live import or re-price holds it.
 *
 * @example
 * ```typescript
 * import { importClaudeCodeUsage } from '@igs/mobile-core/usage';
 *
 * const result = importClaudeCodeUsage(); // this repo's sessions → .igs-usage/usage.jsonl
 * console.log(result.messages_imported, result.records.length);
 * ```
 */
export function importClaudeCodeUsage(
  options: ClaudeCodeImportOptions = {},
): ClaudeCodeImportResult {
  const logFile = path.resolve(options.logFile ?? defaultUsageLogFile());
  return options.dryRun
    ? runImport(options, logFile)
    : withFileLock(logFile, () => runImport(options, logFile));
}

function runImport(options: ClaudeCodeImportOptions, logFile: string): ClaudeCodeImportResult {
  const projectDir = path.resolve(options.projectDir ?? process.cwd());
  const dirs = (
    options.transcriptDirs ??
    (options.worktrees === true
      ? findClaudeCodeWorktreeTranscriptDirs(projectDir, options.claudeConfigDir)
      : findClaudeCodeTranscriptDirs(projectDir, options.claudeConfigDir))
  ).map((d) => path.resolve(d));
  const skillNames = options.skillNames ?? readProjectSkillNames(projectDir);
  const user = options.user?.trim() || defaultUsageUser(projectDir);
  const { since, until } = resolveSummaryFilters({ since: options.since, until: options.until });
  const inWindow = (ts: string): boolean => {
    if (since === null && until === null) return true;
    const t = Date.parse(ts);
    return Number.isFinite(t) && (since === null || t >= since) && (until === null || t < until);
  };
  const warnings: string[] = [];
  if (dirs.length === 0) {
    warnings.push(
      `No Claude Code transcripts found for ${projectDir}${options.worktrees === true && !options.transcriptDirs ? " or the repo's other worktrees" : ""} under ${claudeCodeProjectsDir(options.claudeConfigDir)}`,
    );
  }
  if (skillNames.length === 0) {
    warnings.push(
      `No skills found under ${projectDir} (.claude/skills, .github/skills); every message imports as "${NO_SKILL}"`,
    );
  }

  const seen = readImportedSources(logFile);
  const lastSeen = readSessionLastTimes(logFile);
  const rates = options.rates ?? loadUsageRates(options.ratesFile ?? defaultUsageRatesFile());
  const recorder = options.dryRun ? null : createUsageRecorder({ logFile, rates });
  const records: UsageRecord[] = [];
  let sessions = 0;
  let imported = 0;
  let already = 0;

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      warnings.push(`Transcript folder not found: ${dir}`);
      continue;
    }
    for (const file of fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".jsonl"))
      .sort()) {
      const sessionId = file.slice(0, -".jsonl".length);
      const subDir = path.join(dir, sessionId, "subagents");
      const subTexts = fs.existsSync(subDir)
        ? fs
            .readdirSync(subDir)
            .filter((f) => f.endsWith(".jsonl"))
            .sort()
            .map((f) => fs.readFileSync(path.join(subDir, f), "utf8"))
        : [];
      sessions += 1;
      const all = readClaudeCodeSession(
        fs.readFileSync(path.join(dir, file), "utf8"),
        subTexts,
        skillNames,
      );

      // New messages, plus the growth of any imported while still being written.
      const fresh: ClaudeCodeMessage[] = [];
      for (const m of all) {
        if (options.skillsOnly && m.skill === NO_SKILL) continue;
        if (!inWindow(m.ts)) continue;
        const prev = seen.get(m.id);
        if (!prev) {
          fresh.push(m);
          continue;
        }
        const growth = { ...m };
        for (const k of UNIT_KEYS) growth[k] = Math.max(0, m[k] - prev[k]);
        if (UNIT_KEYS.some((k) => growth[k] > 0)) fresh.push(growth);
        else already += 1;
      }
      if (fresh.length === 0) continue;

      // Running totals after this import: what the log already holds plus the growth.
      const totals = new Map<string, Units>();
      for (const m of fresh) {
        const prev = seen.get(m.id);
        totals.set(
          m.id,
          Object.fromEntries(UNIT_KEYS.map((k) => [k, (prev?.[k] ?? 0) + m[k]])) as Units,
        );
      }
      // Each record carries its own sources, so a crash between two records leaves the log
      // consistent: the next run sees exactly which messages made it in.
      for (const agg of aggregateClaudeCodeMessages(sessionId, fresh, totals, lastSeen)) {
        const e = user === undefined ? agg : { ...agg, user };
        records.push(recorder ? recorder.record(e) : buildUsageRecord(e, rates));
      }
      for (const m of fresh) {
        const t = Date.parse(m.ts);
        const key = sessionTimeKey(sessionId, m.branch);
        if (Number.isFinite(t) && !(t <= (lastSeen.get(key) ?? -Infinity))) lastSeen.set(key, t);
      }
      for (const [id, t] of totals) seen.set(id, t);
      imported += fresh.length;
    }
  }

  return {
    log_file: logFile,
    ...(user === undefined ? {} : { user }),
    transcript_dirs: dirs,
    skill_names: skillNames.length,
    sessions_scanned: sessions,
    messages_imported: imported,
    messages_already_imported: already,
    records,
    warnings,
  };
}

// ---------------------------------------------------------------------------------------------

type Entry = Record<string, unknown>;

function* parseLines(text: string): Generator<Entry> {
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    try {
      const v: unknown = JSON.parse(line);
      if (typeof v === "object" && v !== null && !Array.isArray(v)) yield v as Entry;
    } catch {
      // A torn or foreign line: skip it.
    }
  }
}

function timeOf(entry: Entry): number {
  const t = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
}

/**
 * The working directory recorded near the start of the first transcript in `dir` that has one,
 * else null. Reads at most the first 256 KB of each file, not whole transcripts.
 */
function transcriptCwd(dir: string): string | null {
  const HEAD_BYTES = 256 * 1024;
  for (const f of fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".jsonl"))
    .sort()) {
    const fd = fs.openSync(path.join(dir, f), "r");
    let head: string;
    try {
      const buf = Buffer.alloc(HEAD_BYTES);
      head = buf.subarray(0, fs.readSync(fd, buf, 0, HEAD_BYTES, 0)).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
    // The last line may be cut off; parseLines skips it.
    for (const entry of parseLines(head)) {
      if (typeof entry.cwd === "string" && entry.cwd !== "") return entry.cwd;
    }
  }
  return null;
}

/** Whether `child` is `parent` or a folder inside it (case-insensitive on Windows). */
function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The skill a transcript entry starts — a `/name` command or a `Skill` tool call — or null. */
function skillStartedBy(entry: Entry, known: (name: unknown) => string | null): string | null {
  const message = entry.message as Entry | undefined;
  if (!message) return null;
  const content = message.content;
  if (entry.type === "user") {
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("")
          : "";
    const m = /<command-name>([^<]+)<\/command-name>/.exec(text);
    return m ? known(m[1]) : null;
  }
  if (entry.type === "assistant" && Array.isArray(content)) {
    for (const c of content) {
      if (c?.type === "tool_use" && c.name === "Skill") {
        const skill = known(c.input?.skill);
        if (skill) return skill;
      }
    }
  }
  return null;
}

function toMessage(entry: Entry, skill: string): ClaudeCodeMessage | null {
  if (entry.type !== "assistant") return null;
  const message = entry.message as Entry | undefined;
  const usage = message?.usage as Entry | undefined;
  const model = message?.model;
  if (!usage || typeof model !== "string" || model === "" || model.startsWith("<")) return null;
  const str = (v: unknown): v is string => typeof v === "string" && v !== "";
  const id = str(message?.id)
    ? message.id
    : str(entry.requestId)
      ? `req:${entry.requestId}`
      : str(entry.uuid)
        ? `uuid:${entry.uuid}`
        : null;
  if (id === null) return null;

  const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const creation = usage.cache_creation as Entry | undefined;
  const split =
    creation &&
    (creation.ephemeral_5m_input_tokens !== undefined ||
      creation.ephemeral_1h_input_tokens !== undefined);
  // Premium modes get their own rate-table key, so they are never priced at standard rates.
  const premium = [usage.speed, usage.service_tier].filter(
    (v): v is string => str(v) && v !== "standard",
  );
  const msg: ClaudeCodeMessage = {
    id,
    skill,
    model: [model, ...premium].join(":"),
    ts: typeof entry.timestamp === "string" ? entry.timestamp : "",
    input_units: n(usage.input_tokens),
    output_units: n(usage.output_tokens),
    cache_read_units: n(usage.cache_read_input_tokens),
    // Without the 5-minute / 1-hour split, every cache write counts as a 5-minute write.
    cache_write_units: split
      ? n(creation.ephemeral_5m_input_tokens)
      : n(usage.cache_creation_input_tokens),
    cache_write_long_units: split ? n(creation.ephemeral_1h_input_tokens) : 0,
  };
  // "HEAD" is a detached checkout, not a branch.
  if (str(entry.gitBranch) && entry.gitBranch !== "HEAD") msg.branch = entry.gitBranch;
  return UNIT_KEYS.some((k) => msg[k] > 0) ? msg : null;
}

/**
 * The last message time the log already holds per (session, branch) timeline: the latest `ts` of
 * the imported records (`phase` `claude-code`) whose `run_id` is `<session id>/<skill>`.
 */
function readSessionLastTimes(logFile: string): Map<string, number> {
  const last = new Map<string, number>();
  if (!fs.existsSync(logFile)) return last;
  for (const entry of parseLines(fs.readFileSync(logFile, "utf8"))) {
    if (entry.phase !== CLAUDE_CODE_PHASE || typeof entry.run_id !== "string") continue;
    const cut = entry.run_id.lastIndexOf("/");
    if (cut <= 0) continue;
    const t = typeof entry.ts === "string" ? Date.parse(entry.ts) : NaN;
    if (!Number.isFinite(t)) continue;
    const branch =
      typeof entry.branch === "string" && entry.branch !== "" ? entry.branch : undefined;
    const key = sessionTimeKey(entry.run_id.slice(0, cut), branch);
    if (!(t <= (last.get(key) ?? -Infinity))) last.set(key, t);
  }
  return last;
}

/**
 * What the log already holds, per message id: the running totals from every record's `sources`
 * (the largest value per field when a message was topped up). A torn line contributes nothing,
 * so its messages are imported again.
 */
function readImportedSources(logFile: string): Map<string, Units> {
  const units = new Map<string, Units>();
  if (!fs.existsSync(logFile)) return units;
  for (const entry of parseLines(fs.readFileSync(logFile, "utf8"))) {
    if (!Array.isArray(entry.sources)) continue;
    for (const s of entry.sources as unknown[]) {
      if (!Array.isArray(s) || typeof s[0] !== "string") continue;
      const prev = units.get(s[0]);
      units.set(
        s[0],
        Object.fromEntries(
          UNIT_KEYS.map((k, i) => {
            const v = s[i + 1];
            return [
              k,
              Math.max(prev?.[k] ?? 0, typeof v === "number" && Number.isFinite(v) ? v : 0),
            ];
          }),
        ) as Units,
      );
    }
  }
  return units;
}

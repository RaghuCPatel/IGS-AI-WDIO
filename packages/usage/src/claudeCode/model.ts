/**
 * Claude Code import: the constants and the shapes of a message, the options and the result.
 * Part of `@igs/mobile-usage` (split out of claudeCode.ts for CW-020; import from there).
 */
import type { UsageRates, UsageRecord } from "../record";
import type { Units } from "./internal";

/** Operation name for session messages sent before any known skill started. */
export const NO_SKILL = "(no skill)";

/** A gap between two messages longer than this is idle time, left out of `active_ms` (15 min). */
export const ACTIVE_GAP_MS = 15 * 60 * 1000;

/** Phase written on every imported record. */
export const CLAUDE_CODE_PHASE = "claude-code";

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

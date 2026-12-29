/**
 * Claude Code import: importClaudeCodeUsage — reads what the log already holds and records only
 * what is new. Part of `@igs/mobile-usage` (split out of claudeCode.ts for CW-020; import from there).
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
  type UsageRecord,
} from "../record";
import { resolveSummaryFilters } from "../summary";
import { parseLines, UNIT_KEYS, type Units } from "./internal";
import {
  claudeCodeProjectsDir,
  findClaudeCodeTranscriptDirs,
  findClaudeCodeWorktreeTranscriptDirs,
  readProjectSkillNames,
} from "./locate";
import {
  CLAUDE_CODE_PHASE,
  type ClaudeCodeImportOptions,
  type ClaudeCodeImportResult,
  type ClaudeCodeMessage,
  NO_SKILL,
} from "./model";
import { aggregateClaudeCodeMessages, readClaudeCodeSession, sessionTimeKey } from "./session";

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
 * import { importClaudeCodeUsage } from '@igs/mobile-usage';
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

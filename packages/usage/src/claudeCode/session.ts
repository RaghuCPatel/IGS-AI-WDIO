/**
 * Claude Code import: reading one session's transcripts into messages, attributing them to
 * skills, and summing them into usage entries with active time. Part of `@igs/mobile-usage` (split out of claudeCode.ts for CW-020; import from there).
 */
import type { UsageEntry, UsageSource } from "../record";
import { type Entry, parseLines, timeOf, UNIT_KEYS, type UnitKey, type Units } from "./internal";
import { ACTIVE_GAP_MS, CLAUDE_CODE_PHASE, type ClaudeCodeMessage, NO_SKILL } from "./model";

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

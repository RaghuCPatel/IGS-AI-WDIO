/**
 * Usage snapshots — one person's usage on one story, written as a small JSON file inside the
 * story's folder so it can be committed and shared. The usage log itself is local to one machine
 * and git-ignored; a snapshot is the part of it that belongs to the story, and
 * {@link totalStoryUsage} sums every person's snapshot into the story's cost.
 *
 * A snapshot holds only totals (no prompts, no per-request data), is named after the person, and
 * is rewritten with fresh totals each time, so two people never overwrite each other and re-running
 * never duplicates anything. It is left untouched when nothing but its timestamp would change.
 *
 * A person's snapshot takes their records on the story's branches. Work done elsewhere (a session
 * run from another folder, a branch not named after the story) can be added as a separate,
 * named slice (`part`), chosen by session, branch and date; a slice never counts a record on the
 * story's own branches, so it adds to the branch snapshot without counting anything twice.
 *
 * @module @igs/mobile-core/usage
 */
import fs from "node:fs";
import path from "node:path";

import { defaultUsageLogFile } from "./record";
import {
  emptyUsageStats,
  newBreakdown,
  storyBranchPattern,
  summarizeUsage,
  type UsageBreakdown,
  type UsageStats,
} from "./summary";

/** The snapshot file format version. */
export const USAGE_SNAPSHOT_SCHEMA = 1;

/** The folder inside a story's folder that holds the snapshots. */
export const USAGE_SNAPSHOT_DIR = "usage";

/** One person's usage on one story. */
export interface UsageSnapshot {
  schema: typeof USAGE_SNAPSHOT_SCHEMA;
  story: string;
  /** Who: the importer's git email (or `--user`). */
  user: string;
  /**
   * Set only on an attributed slice (since core 0.13.0): work chosen by session, branch or date
   * rather than by the story's own branches, kept in its own file (`<person>~<part>.json`) beside
   * the person's branch snapshot so neither overwrites the other. See {@link BuildUsageSnapshotOptions.part}.
   */
  part?: string;
  /** When this file was written. Ignored when deciding whether anything changed. */
  generated_at: string;
  /** Earliest and latest record time. */
  first_ts: string;
  last_ts: string;
  /** The branches the records ran on. */
  branches: string[];
  /** Working time, summed over the records (sessions open at once both count). */
  active_ms: number;
  /** Records timed by their whole span because they predate `active_ms`. */
  span_only_records: number;
  totals: UsageStats;
  /** By skill (`(no skill)` is work outside a skill). */
  by_operation: UsageBreakdown;
  by_model: UsageBreakdown;
}

/** What {@link totalStoryUsage} returns: every person's snapshot of a story, summed. */
export interface StoryUsageTotal {
  story: string;
  generated_at: string;
  /** The folder the snapshots were read from. */
  dir: string;
  people: number;
  first_ts: string;
  last_ts: string;
  active_ms: number;
  span_only_records: number;
  totals: UsageStats;
  by_operation: UsageBreakdown;
  by_model: UsageBreakdown;
  /** Each person's totals (their branch snapshot plus any slices), keyed by the person. */
  by_user: UsageBreakdown;
  /** Each person's working time, keyed like `by_user`. */
  active_ms_by_user: Record<string, number>;
  /** When each person's snapshot was written, keyed like `by_user` — shows a stale one. */
  snapshot_at_by_user: Record<string, string>;
  /** Files that were not a usable snapshot of this story, with the reason; they add nothing. */
  skipped: { file: string; reason: string }[];
}

/**
 * The file name for a person: lower-case, only `a-z 0-9 . _ @ + -`, never a leading dot. With a
 * `part` (an attributed slice), `<person>~<part>.json`, the part cleaned the same way. A cleaned
 * name never holds `~`, so a part's file can never be another person's file.
 */
export function snapshotFileName(user: string, part?: string): string {
  const name = cleanFileName(user);
  if (name === "" || name === "_") throw new Error("A snapshot needs a person (the user is empty)");
  if (part === undefined) return `${name}.json`;
  const slice = cleanFileName(part);
  if (slice === "" || slice === "_") throw new Error("A snapshot part needs a name (it is empty)");
  return `${name}~${slice}.json`;
}

function cleanFileName(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._@+-]/g, "_")
    .replace(/^\.+/, "_");
}

/**
 * The story's folder under an app's test artifacts: the one `apps/<App>/test-artifacts/<story>`
 * below `root`, or `null` when there is none. Throws when more than one app has the story, so a
 * snapshot is never written to the wrong place.
 */
export function findStoryDir(root: string, story: string): string | null {
  const appsDir = path.join(root, "apps");
  if (!fs.existsSync(appsDir)) return null;
  const found: string[] = [];
  for (const app of fs.readdirSync(appsDir, { withFileTypes: true })) {
    if (!app.isDirectory()) continue;
    const dir = path.join(appsDir, app.name, "test-artifacts", story);
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) found.push(dir);
  }
  if (found.length > 1) {
    throw new Error(
      `Story ${story} has a folder in more than one app (${found.join(", ")}); give --dir`,
    );
  }
  return found[0] ?? null;
}

/** Options for {@link buildUsageSnapshot}. */
export interface BuildUsageSnapshotOptions {
  story: string;
  /** Whose records to take (exact match on the record's `user`). */
  user: string;
  logFile?: string;
  /**
   * Take the records on branches matching this regular expression instead of the story's own
   * branches — for work done on a branch not named after the story. Not with `branchName`.
   */
  branch?: string;
  /** Take the records on exactly this branch instead of the story's own branches. */
  branchName?: string;
  /**
   * Take only the records of these Claude Code sessions (see `claudeCodeSessionIds`), e.g. a
   * session run from another folder that worked on this story. Without `branch` / `branchName`,
   * every branch of these sessions counts (narrow it with `since` / `until`).
   */
  sessions?: readonly string[];
  /** Only records at or after this date / date-time (as the summary's `since`). */
  since?: string;
  /** Only records up to the end of this date, or before this date-time (as the summary's `until`). */
  until?: string;
  /**
   * Makes this an attributed slice, written to its own file (`<person>~<part>.json`) beside the
   * person's branch snapshot. Records on the story's own branches are always left out of a
   * slice — the branch snapshot counts those — so the two never count a record twice.
   */
  part?: string;
}

/**
 * The person's snapshot of a story from the local log, or `null` when the log holds no matching
 * record of theirs (a story with nothing to report writes no file).
 *
 * By default it takes the records on the story's own branches ({@link storyBranchPattern}).
 * `branch`, `branchName` and `sessions` choose records some other way, and `since` / `until`
 * narrow either; a snapshot built that way should be given a `part`. A `part` never applies the
 * story filter: with only `since` / `until` it takes every branch in the window except the
 * story's own.
 */
export function buildUsageSnapshot(options: BuildUsageSnapshotOptions): UsageSnapshot | null {
  const part = options.part?.trim() || undefined;
  // A part never takes the story filter (it always leaves the story's own branches out), so a
  // part chosen by date alone takes every other branch in the window.
  const chosen =
    part !== undefined ||
    options.branch !== undefined ||
    options.branchName !== undefined ||
    options.sessions !== undefined;
  const summary = summarizeUsage(options.logFile ?? defaultUsageLogFile(), {
    ...(chosen ? {} : { story: options.story }),
    branch: options.branch,
    branchName: options.branchName,
    sessions: options.sessions,
    since: options.since,
    until: options.until,
    ...(part === undefined ? {} : { excludeBranch: storyBranchPattern(options.story) }),
    user: options.user,
    limit: 0,
    runsLimit: 0,
  });
  if (summary.totals.calls === 0 || summary.work.length === 0) return null;
  // Every matching record belongs to this snapshot, whichever branch it ran on.
  let first = "";
  let last = "";
  let activeMs = 0;
  let spanOnly = 0;
  const branches = new Set<string>();
  for (const w of summary.work) {
    first = earlierIso(first, w.started_at);
    last = laterIso(last, w.last_ts);
    activeMs += w.active_ms;
    spanOnly += w.span_only_records;
    for (const b of w.branches) branches.add(b);
  }
  return {
    schema: USAGE_SNAPSHOT_SCHEMA,
    story: options.story,
    user: options.user,
    ...(part === undefined ? {} : { part }),
    generated_at: new Date().toISOString(),
    first_ts: first,
    last_ts: last,
    branches: [...branches].sort(),
    active_ms: activeMs,
    span_only_records: spanOnly,
    totals: summary.totals,
    by_operation: summary.by_operation,
    by_model: summary.by_model,
  };
}

/** Where {@link writeUsageSnapshot} writes `snapshot` under `storyDir` (nothing is written here). */
export function usageSnapshotPath(storyDir: string, snapshot: UsageSnapshot): string {
  return path.join(storyDir, USAGE_SNAPSHOT_DIR, snapshotFileName(snapshot.user, snapshot.part));
}

/** What {@link writeUsageSnapshot} did. */
export interface WriteUsageSnapshotResult {
  file: string;
  /** `created`, `updated`, or `unchanged` (the file already held these totals). */
  status: "created" | "updated" | "unchanged";
  snapshot: UsageSnapshot;
}

/**
 * Writes `snapshot` to `<storyDir>/usage/<person>.json` (`<person>~<part>.json` for a slice). An
 * existing file with the same content (apart from `generated_at`) is left alone, so a re-run
 * produces no change in git.
 */
export function writeUsageSnapshot(
  storyDir: string,
  snapshot: UsageSnapshot,
): WriteUsageSnapshotResult {
  const file = usageSnapshotPath(storyDir, snapshot);
  const dir = path.dirname(file);
  let status: WriteUsageSnapshotResult["status"] = "created";
  if (fs.existsSync(file)) {
    status = "updated";
    const before = readSnapshotFile(file);
    if (before && sameContent(before, snapshot))
      return { file, status: "unchanged", snapshot: before };
  }
  fs.mkdirSync(dir, { recursive: true });
  // Written to a temporary name and renamed, so an interrupted write never leaves half a file.
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2) + "\n");
  fs.renameSync(tmp, file);
  return { file, status, snapshot };
}

/**
 * Sums every snapshot in `<storyDir>/usage/` into the story's total. A file that is not valid
 * JSON, not schema 1 or for another story is skipped and listed, never counted.
 */
export function totalStoryUsage(storyDir: string, story: string): StoryUsageTotal {
  const dir = path.join(storyDir, USAGE_SNAPSHOT_DIR);
  const total: StoryUsageTotal = {
    story,
    generated_at: new Date().toISOString(),
    dir,
    people: 0,
    first_ts: "",
    last_ts: "",
    active_ms: 0,
    span_only_records: 0,
    totals: emptyUsageStats(),
    by_operation: newBreakdown(),
    by_model: newBreakdown(),
    by_user: newBreakdown(),
    active_ms_by_user: Object.create(null) as Record<string, number>,
    snapshot_at_by_user: Object.create(null) as Record<string, string>,
    skipped: [],
  };
  if (!fs.existsSync(dir)) return total;
  const seen = new Set<string>();
  const names = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort();
  for (const name of names) {
    const file = path.join(dir, name);
    const snap = readSnapshotFile(file);
    if (!snap) {
      total.skipped.push({ file: name, reason: "not a usage snapshot (schema 1)" });
      continue;
    }
    if (snap.story !== story) {
      total.skipped.push({ file: name, reason: `is for story ${snap.story}, not ${story}` });
      continue;
    }
    // One branch snapshot per person, plus any number of differently named slices.
    const id = `${snap.user}\u0000${snap.part ?? ""}`;
    if (seen.has(id)) {
      const what = snap.part === undefined ? "" : ` (part ${snap.part})`;
      total.skipped.push({ file: name, reason: `a second snapshot for ${snap.user}${what}` });
      continue;
    }
    seen.add(id);
    if (!total.by_user[snap.user]) total.people += 1;
    total.active_ms += snap.active_ms;
    total.span_only_records += snap.span_only_records;
    total.first_ts = earlierIso(total.first_ts, snap.first_ts);
    total.last_ts = laterIso(total.last_ts, snap.last_ts);
    addStats(total.totals, snap.totals);
    mergeBreakdown(total.by_operation, snap.by_operation);
    mergeBreakdown(total.by_model, snap.by_model);
    addStats((total.by_user[snap.user] ??= emptyUsageStats()), snap.totals);
    total.active_ms_by_user[snap.user] = (total.active_ms_by_user[snap.user] ?? 0) + snap.active_ms;
    total.snapshot_at_by_user[snap.user] = laterIso(
      total.snapshot_at_by_user[snap.user] ?? "",
      snap.generated_at,
    );
  }
  return total;
}

/** One story's line in {@link AllStoriesUsage}. */
export interface StoryUsageRow {
  story: string;
  /** The app folder under `apps/` the story lives in. */
  app: string;
  people: number;
  users: string[];
  first_ts: string;
  last_ts: string;
  active_ms: number;
  cost: number;
  unknown_cost_calls: number;
  requests: number;
  /** Files in its `usage/` folder that were not counted. */
  skipped: number;
}

/** What {@link totalAllStoriesUsage} returns: every story that has snapshots, and the grand total. */
export interface AllStoriesUsage {
  generated_at: string;
  root: string;
  /** Most recent activity first. */
  stories: StoryUsageRow[];
  /** All stories added together. */
  totals: UsageStats;
  active_ms: number;
  /** Distinct people across all stories. */
  people: number;
  /** Each person's cost across all stories, keyed by the person. */
  by_user: UsageBreakdown;
  active_ms_by_user: Record<string, number>;
}

/**
 * Sums the snapshots of every story under `root` (`apps/<App>/test-artifacts/<story>/usage/`):
 * one row per story, and the grand total. A story folder with no `usage/` folder is not listed.
 * Reads files only, never the usage log.
 */
export function totalAllStoriesUsage(root: string): AllStoriesUsage {
  const all: AllStoriesUsage = {
    generated_at: new Date().toISOString(),
    root,
    stories: [],
    totals: emptyUsageStats(),
    active_ms: 0,
    people: 0,
    by_user: newBreakdown(),
    active_ms_by_user: Object.create(null) as Record<string, number>,
  };
  const appsDir = path.join(root, "apps");
  if (!fs.existsSync(appsDir)) return all;
  for (const app of fs.readdirSync(appsDir, { withFileTypes: true })) {
    if (!app.isDirectory()) continue;
    const artifacts = path.join(appsDir, app.name, "test-artifacts");
    if (!fs.existsSync(artifacts)) continue;
    for (const story of fs.readdirSync(artifacts, { withFileTypes: true })) {
      if (!story.isDirectory()) continue;
      const dir = path.join(artifacts, story.name);
      if (!fs.existsSync(path.join(dir, USAGE_SNAPSHOT_DIR))) continue;
      const total = totalStoryUsage(dir, story.name);
      if (total.people === 0 && total.skipped.length === 0) continue;
      all.stories.push({
        story: story.name,
        app: app.name,
        people: total.people,
        users: Object.keys(total.by_user).sort(),
        first_ts: total.first_ts,
        last_ts: total.last_ts,
        active_ms: total.active_ms,
        cost: total.totals.cost,
        unknown_cost_calls: total.totals.unknown_cost_calls,
        requests: total.totals.requests,
        skipped: total.skipped.length,
      });
      addStats(all.totals, total.totals);
      all.active_ms += total.active_ms;
      for (const [user, stats] of Object.entries(total.by_user)) {
        addStats((all.by_user[user] ??= emptyUsageStats()), stats);
        all.active_ms_by_user[user] =
          (all.active_ms_by_user[user] ?? 0) + total.active_ms_by_user[user];
      }
    }
  }
  all.people = Object.keys(all.by_user).length;
  all.stories.sort((a, b) => laterFirst(a.last_ts, b.last_ts) || a.story.localeCompare(b.story));
  return all;
}

/** Orders by time, latest first; a story with no time goes last. */
function laterFirst(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return (Number.isFinite(tb) ? tb : -Infinity) - (Number.isFinite(ta) ? ta : -Infinity) || 0;
}
/** Adds `b` to `a` in place. */
function addStats(a: UsageStats, b: UsageStats): void {
  a.calls += b.calls;
  a.requests += b.requests;
  a.input_units += b.input_units;
  a.output_units += b.output_units;
  a.cache_read_units += b.cache_read_units;
  a.cache_write_units += b.cache_write_units;
  a.cache_write_long_units += b.cache_write_long_units;
  a.cost += b.cost;
  a.unknown_cost_calls += b.unknown_cost_calls;
  a.cache_hits += b.cache_hits;
  a.errors += b.errors;
  a.cache_hit_rate = a.calls === 0 ? 0 : a.cache_hits / a.calls;
}

function mergeBreakdown(into: UsageBreakdown, from: UsageBreakdown): void {
  for (const [key, stats] of Object.entries(from)) {
    addStats((into[key] ??= emptyUsageStats()), stats);
  }
}

/** Reads a snapshot file, or `null` when it is missing, not JSON or not a schema-1 snapshot. */
function readSnapshotFile(file: string): UsageSnapshot | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Partial<UsageSnapshot>;
  if (
    r.schema !== USAGE_SNAPSHOT_SCHEMA ||
    typeof r.story !== "string" ||
    typeof r.user !== "string" ||
    r.user.trim() === "" ||
    typeof r.totals !== "object" ||
    r.totals === null ||
    (r.part !== undefined && (typeof r.part !== "string" || r.part.trim() === ""))
  ) {
    return null;
  }
  // Fields a hand edit or an older writer may have left out read as empty, never as NaN.
  return {
    ...r,
    generated_at: typeof r.generated_at === "string" ? r.generated_at : "",
    first_ts: typeof r.first_ts === "string" ? r.first_ts : "",
    last_ts: typeof r.last_ts === "string" ? r.last_ts : "",
    branches: Array.isArray(r.branches) ? r.branches : [],
    active_ms: finite(r.active_ms),
    span_only_records: finite(r.span_only_records),
    totals: { ...emptyUsageStats(), ...r.totals },
    by_operation: cleanBreakdown(r.by_operation),
    by_model: cleanBreakdown(r.by_model),
  } as UsageSnapshot;
}

function cleanBreakdown(b: unknown): UsageBreakdown {
  const out = newBreakdown();
  if (typeof b !== "object" || b === null) return out;
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === "object" && v !== null)
      out[k] = { ...emptyUsageStats(), ...(v as UsageStats) };
  }
  return out;
}

function sameContent(a: UsageSnapshot, b: UsageSnapshot): boolean {
  const strip = ({ generated_at: _generated, ...rest }: UsageSnapshot) => JSON.stringify(rest);
  return strip(a) === strip(b);
}

function finite(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
}

function earlierIso(a: string, b: string): string {
  if (a === "") return b;
  if (b === "") return a;
  return Date.parse(b) < Date.parse(a) ? b : a;
}

function laterIso(a: string, b: string): string {
  if (a === "") return b;
  if (b === "") return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

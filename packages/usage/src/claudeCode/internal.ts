/**
 * Internal helpers of the Claude Code import: token fields, transcript lines, paths.
 * Not part of the public API (claudeCode.ts does not re-export this file).
 */
import fs from "node:fs";
import path from "node:path";

/** The token fields of a message, in the order they are summed and compared. */
export const UNIT_KEYS = [
  "input_units",
  "output_units",
  "cache_read_units",
  "cache_write_units",
  "cache_write_long_units",
] as const;
export type UnitKey = (typeof UNIT_KEYS)[number];
export type Units = Record<UnitKey, number>;

export type Entry = Record<string, unknown>;

export function* parseLines(text: string): Generator<Entry> {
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

export function timeOf(entry: Entry): number {
  const t = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
}

/**
 * The working directory recorded near the start of the first transcript in `dir` that has one,
 * else null. Reads at most the first 256 KB of each file, not whole transcripts.
 */
export function transcriptCwd(dir: string): string | null {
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
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * `p` resolved, with Windows short (8.3) names expanded and links followed in the part of it that
 * exists (its nearest existing folder); the rest is kept as written.
 */
export function longPath(p: string): string {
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

// --changed <ref>: the lines a branch changed, from git — compared with the merge base of <ref>
// and HEAD, working tree included (uncommitted edits and untracked files count), so the same
// command answers "what does my branch affect" locally and on a PR's merge commit in CI.
// The file list comes from `--name-status -z` (every changed file, binary and mode-only ones
// included); the line numbers from `-U0` hunks, with the path prefixes pinned so the user's
// diff settings (noprefix, mnemonicPrefix) can't change them.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (dir, args) =>
  execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

/**
 * @typedef {{ file: string, lines: number[], added: Set<number>, isNew: boolean,
 *   removedAfter: number[], removedBlocks: string[][], removedText: string[], noText: boolean,
 *   structure: Set<number> }} FileChange
 *   lines: added or changed lines, new numbering; removedAfter: a removal sits after that
 *   line; removedBlocks: the lines of each such removal, in removedAfter's order (mobile: so a
 *   removed platform entry can be credited to its locator key); removedText: the removed lines; noText: no line-level diff (binary, empty, mode only);
 *   structure: a new file's structure-only lines (see structureLines), empty for other files
 */

/**
 * The changes in one app repo since the merge base of `ref` and HEAD.
 * Renames are read as a removed file and an added one: a moved file's items have new IDs.
 * @param {string} dir the app repo
 * @param {string} ref a branch, tag or commit (e.g. origin/master)
 * @returns {{ mergeBase: string, changes: FileChange[], deleted: FileChange[] }} absolute paths
 * @throws {Error} when dir is not a git repo or ref is not a commit
 */
export function gitChanges(dir, ref) {
  if (!ref || ref.startsWith("-")) throw new Error(`--changed: "${ref}" is not a git ref`);
  let top;
  let mergeBase;
  try {
    // The root spelled from `dir`, not git's own spelling (--show-toplevel): git resolves 8.3
    // short names, symlinks/junctions and drive-letter case, so its paths would never equal the
    // scanner's paths for the same files and every change would silently match nothing.
    top = path.resolve(dir, git(dir, ["rev-parse", "--show-cdup"]).trim());
  } catch {
    throw new Error(`--changed: ${dir} is not a git repository`);
  }
  try {
    mergeBase = git(dir, ["merge-base", ref, "HEAD"]).trim();
  } catch {
    throw new Error(
      `--changed: no merge base of "${ref}" and HEAD in ${dir} — is "${ref}" fetched (git fetch origin)? ` +
        "A shallow CI clone needs the history too (actions/checkout: fetch-depth: 0)",
    );
  }
  const base = ["diff", "--no-color", "--no-ext-diff", "--no-renames"];
  const names = git(dir, [...base, "--name-status", "-z", mergeBase, "--", "."]).split("\0");
  const hunks = new Map(
    parseDiff(
      git(dir, [...base, "--src-prefix=a/", "--dst-prefix=b/", "-U0", mergeBase, "--", "."]),
      top,
    ).map((h) => [h.file, h]),
  );
  const changes = [];
  const deleted = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const status = names[i];
    const file = path.resolve(top, names[i + 1]);
    const h = hunks.get(file);
    const c = {
      file,
      lines: h?.lines ?? [],
      added: h?.added ?? new Set(),
      isNew: status === "A",
      removedAfter: h?.removedAfter ?? [],
      removedBlocks: h?.removedBlocks ?? [],
      removedText: h?.removedText ?? [],
      noText: !h || (!h.lines.length && !h.removedAfter.length),
      structure: status === "A" ? structureLines(file) : new Set(),
    };
    (status === "D" ? deleted : changes).push(c);
  }
  for (const f of git(dir, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."])
    .split("\0")
    .filter(Boolean)) {
    const file = path.resolve(dir, f);
    const n = lineCount(file);
    const lines = Array.from({ length: n }, (_, i) => i + 1);
    changes.push({
      file,
      lines,
      added: new Set(lines),
      isNew: true,
      removedAfter: [],
      removedBlocks: [],
      removedText: [],
      noText: !n,
      structure: structureLines(file),
    });
  }
  return { mergeBase, changes, deleted };
}

/**
 * The structure-only lines of a new TypeScript file: imports and re-exports, blank lines,
 * comments, a class header, field declarations without a value, the constructor header,
 * `this.x = x;` and `super(…)`, closing brackets. In a new file they can't affect a test on
 * their own — whatever uses them is an item (a locator, a method, a test, top-level code) — so
 * they are not listed as code the map does not track. Any other line still is.
 * @param {string} file absolute path
 * @returns {Set<number>} 1-based line numbers (empty for a file that isn't .ts or can't be read)
 */
export function structureLines(file) {
  const out = new Set();
  if (!file.endsWith(".ts")) return out;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return out;
  }
  const STRUCTURE = [
    /^\s*$/,
    // a comment line: `//`, a `/* … */` with nothing after it, an unclosed `/*`, or `*`
    /^\s*(\/\/|\/\*.*\*\/\s*$|\/\*(?!.*\*\/)|\*)/,
    /^\s*export\s*(\*|\{[^}]*\}\s*from\b|type\s*\{)/,
    /^\s*(export\s+)?(default\s+)?(abstract\s+)?class\s+\w+[^{]*\{\s*$/,
    /^\s*(?!(default|case)\b)((private|protected|public|readonly|static|declare|override)\s+)*\w+[?!]?\s*:\s*[^=;]+;\s*$/,
    // a constructor signature that ends the line (`{` or `{}`), never one with a body on it
    /^\s*constructor\s*\([^)]*\)\s*(\{\s*\}|\{)?\s*$/,
    /^\s*this\.\w+\s*=\s*\w+\s*;\s*$/,
    /^\s*super\s*\([^;]*\)\s*;\s*$/,
    /^\s*[}\])]+\s*[;,)]*\s*$/,
  ];
  let inImport = false;
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    // A static import (`import x`, `import {`, `import *`, `import "…"`) — not `import(…)` or
    // `import.meta`, which run code.
    if (inImport || /^\s*import\s*[\w{*"'`]/.test(line)) {
      out.add(i + 1);
      // A multi-line import ends at its `from "…"` (or a bare `import "…";`).
      inImport = !/\bfrom\s*["'`]|^\s*import\s*["'`]|;\s*$/.test(line);
      continue;
    }
    if (STRUCTURE.some((r) => r.test(line))) out.add(i + 1);
  }
  return out;
}

/** Lines of a text file (0 for an empty file or one that can't be read). */
function lineCount(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    return text ? text.split("\n").length - (text.endsWith("\n") ? 1 : 0) : 0;
  } catch {
    return 0;
  }
}

/** A path from a `---`/`+++` line: git ends one with a space in it with a tab, and C-quotes
 * one with a quote, backslash or control character (`"a/x\ty.ts"`, octal bytes). */
function diffPath(raw, prefix) {
  let p = raw.replace(/\t$/, "");
  if (p.startsWith('"') && p.endsWith('"')) p = unquoteC(p.slice(1, -1));
  return p.startsWith(prefix) ? p.slice(prefix.length) : p;
}

const ESCAPES = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, '"': 34, "\\": 92 };
/** Decode git's C-style quoting; octal escapes are UTF-8 bytes. */
export function unquoteC(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== "\\") {
      bytes.push(...Buffer.from(s[i]));
      continue;
    }
    const next = s[++i];
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(s.slice(i, i + 3), 8));
      i += 2;
    } else bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
  }
  return Buffer.from(bytes).toString("utf8");
}

/**
 * Parse `git diff -U0 --src-prefix=a/ --dst-prefix=b/` output.
 * @param {string} text the diff
 * @param {string} top the repo root the diff's paths are relative to
 */
export function parseDiff(text, top) {
  const out = [];
  let cur = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      cur = {
        file: "",
        lines: [],
        added: new Set(),
        isNew: false,
        removedAfter: [],
        removedBlocks: [],
        removedText: [],
        deleted: false,
        inHunks: false,
      };
      out.push(cur);
    } else if (!cur) {
      continue;
    } else if (cur.inHunks) {
      // Inside the hunks a "--- x" line is a removed line "-- x", never a header.
      if (line.startsWith("-")) {
        cur.removedText.push(line.slice(1));
        cur.block?.push(line.slice(1));
      } else hunk(line);
    } else if (line.startsWith("--- ")) {
      const p = line.slice(4);
      if (p === "/dev/null") cur.isNew = true;
      else if (!cur.file) cur.file = path.resolve(top, diffPath(p, "a/"));
    } else if (line.startsWith("+++ ")) {
      const p = line.slice(4);
      if (p === "/dev/null") cur.deleted = true;
      else cur.file = path.resolve(top, diffPath(p, "b/"));
    } else {
      hunk(line);
    }
  }
  return out.filter((c) => c.file).map(({ inHunks: _, block: _b, ...c }) => c);

  /** An `@@ -a,b +c,d @@` header: lines c..c+d-1 changed (added when b is 0). */
  function hunk(line) {
    const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!m) return;
    cur.inHunks = true;
    const removed = m[1] === undefined ? 1 : Number(m[1]);
    const start = Number(m[2]);
    const count = m[3] === undefined ? 1 : Number(m[3]);
    cur.block = null;
    if (!count) {
      cur.removedAfter.push(start);
      cur.block = [];
      cur.removedBlocks.push(cur.block);
    }
    for (let l = start; l < start + count; l++) {
      cur.lines.push(l);
      if (!removed) cur.added.add(l);
    }
  }
}

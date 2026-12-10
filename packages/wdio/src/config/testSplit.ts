/**
 * Spec discovery and splitting work across devices: whole spec files across devices, or the
 * test cases of one spec across devices (by a test-ID token in each `it()` title, run through
 * mocha `grep`). Pure functions, so they're tested without WebdriverIO.
 */
import * as fs from "node:fs";
import * as path from "node:path";

/** `text` with every regex metacharacter escaped. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A repo-relative glob (`**` = any folders, `*` = any characters but "/") as an anchored regex
 * over "/"-separated relative paths. Only the two wildcards the spec globs use are supported.
 */
export function globToRegExp(glob: string): RegExp {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith("**/", i)) {
      source += "(?:.*/)?";
      i += 2;
    } else if (glob.startsWith("**", i)) {
      source += ".*";
      i += 1;
    } else if (glob[i] === "*") {
      source += "[^/]*";
    } else {
      source += escapeRegExp(glob[i]);
    }
  }
  return new RegExp(`^${source}$`);
}

/**
 * Every file under `rootDir` matching `glob` (repo-relative), as absolute paths in a stable
 * (sorted) order. The walk starts at the glob's fixed prefix, so `apps/**` never reads `node_modules`.
 */
export function findSpecFiles(rootDir: string, glob: string): string[] {
  const normalized = glob.replace(/\\/g, "/");
  const matcher = globToRegExp(normalized);
  const fixed = normalized.split("/");
  const firstWild = fixed.findIndex((part) => part.includes("*"));
  const start = path.join(rootDir, ...(firstWild < 0 ? fixed : fixed.slice(0, firstWild)));
  const found: string[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (matcher.test(path.relative(rootDir, full).split(path.sep).join("/"))) {
        found.push(full);
      }
    }
  };
  if (firstWild < 0) {
    if (fs.existsSync(start)) found.push(start);
  } else {
    walk(start);
  }
  return found.sort();
}

/** One test found in a spec's source. */
export type SpecTest = {
  /** The `it()` title as written. */
  title: string;
  /** What a mocha grep names it by: its test-ID token, or the whole title when it has none. */
  key: string;
  /** True when the title holds a test-ID token. */
  tagged: boolean;
};

/**
 * The tests in a spec's `it()` / `it.only()` titles (string literals only; `it.skip` and
 * generated titles are not seen), in declaration order, one per key. `testId` is matched against
 * each title and the matched text is the key (e.g. `/\[TC\d+\]/` gives "[TC001]"); a title with
 * no match keys by its full text. Mocha greps the full title, so a title that also mentions
 * another test's token (e.g. "[TC002] needs [TC001]") is matched by both keys.
 */
export function extractTests(specSource: string, testId: RegExp): SpecTest[] {
  const titles = /\bit(?:\.only)?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
  const single = new RegExp(testId.source, testId.flags.replace("g", ""));
  const tests: SpecTest[] = [];
  for (const [, , title] of specSource.matchAll(titles)) {
    const token = single.exec(title)?.[0];
    const key = token ?? title;
    if (!tests.some((t) => t.key === key)) tests.push({ title, key, tagged: token !== undefined });
  }
  return tests;
}

/** The test-ID tokens in a spec's `it()` titles (see {@link extractTests}); untagged titles skipped. */
export function extractTestIds(specSource: string, testId: RegExp): string[] {
  return extractTests(specSource, testId)
    .filter((t) => t.tagged)
    .map((t) => t.key);
}

/**
 * `items` in `buckets` contiguous groups whose sizes differ by at most one (declaration order
 * kept). Always returns exactly `buckets` groups; with fewer items than buckets the last groups
 * are empty — the caller decides what an empty group means, it never falls back to "all".
 */
export function splitEvenly<T>(items: readonly T[], buckets: number): T[][] {
  const count = Math.max(1, Math.floor(buckets));
  const base = Math.floor(items.length / count);
  const extra = items.length % count;
  const groups: T[][] = [];
  let next = 0;
  for (let i = 0; i < count; i++) {
    const size = base + (i < extra ? 1 : 0);
    groups.push(items.slice(next, next + size));
    next += size;
  }
  return groups;
}

/** `items` dealt round-robin into `buckets` groups, so every item lands in exactly one group. */
export function dealRoundRobin<T>(items: readonly T[], buckets: number): T[][] {
  const count = Math.max(1, Math.floor(buckets));
  const groups: T[][] = Array.from({ length: count }, () => []);
  items.forEach((item, index) => groups[index % count].push(item));
  return groups;
}

/** A mocha `grep` that matches any of the tokens literally. */
export function grepForTokens(tokens: readonly string[]): string {
  return `(${tokens.map(escapeRegExp).join("|")})`;
}

/**
 * A user-typed test filter (`TC_GREP` / `--mochaOpts.grep`) as a mocha grep: "[" and "]" are
 * escaped so `[TC001]` matches the title text literally; every other character is regex (so
 * `[TC001]|[TC002]` is an alternation). A character class like `[1-5]` is therefore not available.
 */
export function userGrep(raw: string): string {
  return raw.replace(/[[\]]/g, "\\$&");
}

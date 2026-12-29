// The impact map's --changed: the items a diff touches (an item's own lines, a removed item, a
// manual case or story file as a whole). Exported from payload.mjs as before. Moved out of it for
// its size (IGS review AR-165, AR165-029), unchanged.
import path from "node:path";
import { displayPath } from "./sources.mjs";

/** Forward-slash path relative to `cwd` (for file:line output a person or skill can open). */
export const shown = (file, cwd) => (file ? displayPath(cwd, file) : undefined);

/** Order items by column, then forward-slash file path and line — the same on every OS. */
export const byPlace = (node) => (a, b) => {
  const x = node(a);
  const y = node(b);
  const fx = (x.file ?? "").split(path.sep).join("/");
  const fy = (y.file ?? "").split(path.sep).join("/");
  return x.col - y.col || (fx < fy ? -1 : fx > fy ? 1 : 0) || (x.line ?? 0) - (y.line ?? 0);
};

/** Whether an item's own lines hold `line`: a locator's platform entries, else line..endLine. */
const holds = (n, line) =>
  n.spans
    ? n.spans.some(([from, to]) => from <= line && line <= to)
    : n.line <= line && line <= (n.endLine ?? n.line);

/**
 * The innermost items of one file whose lines contain `line`; for a line outside every unit
 * (a hook, a helper, a top-level constant, a locator table's `android: {`), the file's own
 * top-level code — its module node.
 * @param {object[]} sameFile the file's nodes
 */
export function itemsAtLine(sameFile, line) {
  const inFile = sameFile.filter((n) => n.kind !== "mod" && holds(n, line));
  if (!inFile.length) return sameFile.filter((n) => n.kind === "mod").map((n) => n.id);
  const span = (n) =>
    n.spans ? Math.min(...n.spans.map(([from, to]) => to - from)) : (n.endLine ?? n.line) - n.line;
  const best = Math.min(...inFile.map(span));
  return inFile.filter((n) => span(n) === best).map((n) => n.id);
}

/** An item's own lines (a locator's platform entries; else line..endLine). */
const ownLines = (n) =>
  (n.spans ?? [[n.line, n.endLine ?? n.line]]).flatMap(([from, to]) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i),
  );

/**
 * A removal outside every item that took out one platform's entry of a locator (`password:
 * "~login_password",` from `ios:`) changes that locator, which still exists through its other
 * platform's entry. The locators of this file whose key a removed line names; the file's
 * top-level code too when a removed line is anything else (an entry of a key that is gone, a
 * constant). Structure lines — blank, comments, brackets, a `ios: {` header — name nothing.
 * Only the table the removal sits in counts (its entries' lines surround it), so a key removed
 * from both platforms of one table is not credited to a same-named key of another table.
 * @param {object[]} nodes the file's nodes
 * @param {string[] | undefined} text the removal's lines (empty or absent: no answer)
 * @param {number} after the removal sits after this line (new numbering)
 */
function removedEntries(nodes, text, after) {
  if (!text?.length) return [];
  /** table id (a locator's id without its key) → its locators and line range */
  const tables = new Map();
  for (const n of nodes) {
    if (n.kind !== "loc") continue;
    const t = n.id.slice(0, n.id.lastIndexOf("."));
    if (!tables.has(t)) tables.set(t, { from: Infinity, to: 0, locs: [] });
    const tb = tables.get(t);
    for (const [from, to] of n.spans ?? [[n.line, n.endLine ?? n.line]]) {
      tb.from = Math.min(tb.from, from);
      tb.to = Math.max(tb.to, to);
    }
    tb.locs.push(n);
  }
  const locs = new Map();
  for (const tb of tables.values()) {
    if (after < tb.from - 1 || after > tb.to) continue;
    for (const n of tb.locs) {
      if (!locs.has(n.name)) locs.set(n.name, []);
      locs.get(n.name).push(n.id);
    }
  }
  const ids = new Set();
  let other = false;
  for (const line of text) {
    if (/^\s*(\/\/.*|\/\*.*|\*.*)?$/.test(line) || /^\s*[{}[\](),;]+\s*(\/\/.*)?$/.test(line))
      continue;
    if (/^\s*["'`]?\w+["'`]?\s*:\s*\{\s*(\/\/.*)?$/.test(line)) continue;
    const key = /^\s*["'`]?([A-Za-z_$][\w$]*)["'`]?\s*:(?!:)/.exec(line)?.[1];
    if (key && locs.has(key)) locs.get(key).forEach((id) => ids.add(id));
    else other = true;
  }
  if (other) for (const n of nodes) if (n.kind === "mod") ids.add(n.id);
  return [...ids];
}

/** Knowledge items that stand for their whole file: a manual case, a story's Jira copy. */
const WHOLE_FILE = new Set(["tc", "story"]);

/**
 * A removed spec line holding a test title (the forms `testIdOf` reads): `"[ST-1-TC01]: …"`,
 * `"[T1234] [ST-1-TC01]: …"` (the MTC-ID after the Zephyr key), `"[TC001] …"` / `"[T2113] …"`,
 * `"T2113: …"`.
 */
const REMOVED_TITLE =
  /["'`](?:\[T\d+\]\s+(?=\[[A-Z][A-Z0-9]*-\d+-TC\d+\]))?(?:\[([A-Z][A-Z0-9]*-\d+-TC\d+|(?:T|TC)\d+)\]|((?:T|TC)\d+):)/g;

/**
 * The items a diff touches (`--changed`). A changed line names the innermost item around it,
 * as `file:line` does; a manual case or a story's Jira copy is one item for the whole file.
 * An item is `added` when every line of it is a line the diff added, else `modified`.
 * Nothing is dropped: a line or removal no item holds is listed in `notTracked`, a file
 * without a line diff (binary, empty, mode only) or that the map does not read in `unread`,
 * and a test whose title the diff removed (and that no longer exists) in `removedTests`.
 * @param {import("./changes.mjs").FileChange[]} changes absolute paths
 * @param {import("./changes.mjs").FileChange[]} [deleted] deleted files (for removed tests)
 * @returns {{ starts: string[], items: object[],
 *   notTracked: { file: string, lines: number[], removedAfter: number[] }[],
 *   unread: string[], removedTests: { id: string, file: string }[] }}
 */
export function changedItems(g, pruned, changes, cwd, deleted = []) {
  const byFile = new Map();
  for (const id of pruned.ids) {
    const n = g.nodes.get(id);
    if (!n.file || !n.line) continue;
    const key = path.resolve(n.file).toLowerCase();
    (byFile.get(key) ?? byFile.set(key, []).get(key)).push(n);
  }
  const status = new Map();
  const notTracked = [];
  const unread = [];
  for (const c of changes) {
    const { file, lines, added, isNew = false, removedAfter = [], noText = false } = c;
    const nodes = byFile.get(path.resolve(file).toLowerCase());
    if (!nodes || noText) {
      unread.push(shown(file, cwd));
      continue;
    }
    const whole = nodes.filter((n) => WHOLE_FILE.has(n.kind));
    // A removal inside an item changes it; one outside every item changes the file's top-level
    // code (its module node), or — when the map has none — is listed for a person to check:
    // a deleted test, constructor line or unused method has no callers to show it.
    const removedMissed = [];
    for (const [i, r] of removedAfter.entries()) {
      let ids = whole.map((n) => n.id);
      if (!ids.length) {
        // Removed after line r: inside an item that holds both r and the line after it.
        ids = itemsAtLine(nodes, r).filter((id) => {
          const n = g.nodes.get(id);
          return n.kind !== "mod" && holds(n, r + 1);
        });
        if (!ids.length) ids = removedEntries(nodes, c.removedBlocks?.[i], r);
        if (!ids.length) ids = nodes.filter((n) => n.kind === "mod").map((n) => n.id);
      }
      if (!ids.length) removedMissed.push(r);
      for (const id of ids) status.set(id, "modified");
    }
    const missed = [];
    for (const line of lines) {
      const ids = whole.length ? whole.map((n) => n.id) : itemsAtLine(nodes, line);
      if (!ids.length) missed.push(line);
      for (const id of ids) {
        const n = g.nodes.get(id);
        const all = whole.length ? isNew : ownLines(n).every((l) => added.has(l));
        status.set(id, status.get(id) === "modified" || !all ? "modified" : "added");
      }
    }
    // A new file's structure-only lines (imports, class header, constructor, …) are not listed:
    // whatever uses them is an item. Items, tests and every other field are unchanged by this.
    const structure = c.structure ?? new Set();
    const listed = missed.filter((l) => !structure.has(l));
    if (listed.length || removedMissed.length)
      notTracked.push({ file: shown(file, cwd), lines: listed, removedAfter: removedMissed });
  }
  // Tests the branch removed: a title on a removed spec line whose ID no test has now (a test
  // that moved or was reformatted still exists, so it is not listed).
  const testIds = new Set(
    [...g.nodes.values()].filter((n) => n.kind === "test").map((n) => n.name),
  );
  const removedTests = new Map();
  for (const c of [...changes, ...deleted]) {
    if (!c.file.endsWith(".spec.ts")) continue;
    for (const text of c.removedText ?? []) {
      for (const m of text.matchAll(REMOVED_TITLE)) {
        const id = m[1] ?? m[2];
        if (!testIds.has(id) && !removedTests.has(id))
          removedTests.set(id, { id, file: shown(c.file, cwd) });
      }
    }
  }
  const starts = [...status.keys()].sort(byPlace((id) => g.nodes.get(id)));
  const items = starts.map((id) => {
    const n = g.nodes.get(id);
    return {
      change: status.get(id),
      kind: n.kind,
      label: n.label,
      file: shown(n.file, cwd),
      line: n.line,
      ...(n.kind === "mod" ? { about: n.sub } : {}),
    };
  });
  return {
    starts,
    items,
    notTracked,
    unread: unread.sort(),
    removedTests: [...removedTests.values()].sort((x, y) =>
      x.id.localeCompare(y.id, undefined, { numeric: true }),
    ),
  };
}

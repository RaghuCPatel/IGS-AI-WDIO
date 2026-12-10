// Turns the graph into what people and tools read: the pruned item set, the web-common reuse
// catalog, the page's compact payload, the full JSON dump, and the --affected answer.
import path from "node:path";

import ts from "typescript";

/** Downstream adjacency ("b uses a" → down[a] has b); `know-text` edges are kept apart. */
export function adjacency(edges) {
  const down = new Map();
  const up = new Map();
  const downText = new Map();
  const push = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);
  for (const [a, b, k] of edges) {
    if (k === "know-text") push(downText, a, b);
    else {
      push(down, a, b);
      push(up, b, a);
    }
  }
  return { down, up, downText };
}

/** Every node reachable from `start` along `adj` (start excluded). */
export function walk(start, adj) {
  const seen = new Set([start]);
  const out = [];
  const stack = [start];
  while (stack.length) {
    for (const x of adj.get(stack.pop()) ?? []) {
      if (!seen.has(x)) {
        seen.add(x);
        out.push(x);
        stack.push(x);
      }
    }
  }
  return out;
}

/**
 * The items worth showing: all app items, plus the web-common items that reach app code.
 * Marks each kept web-common item `direct` when an app uses it directly.
 * @param {import("./graph.mjs").Graph} g
 */
export function prune(g) {
  const edges = [...g.edges.values()];
  const { up } = adjacency(edges);
  const keep = new Set();
  for (const n of g.nodes.values()) {
    if (n.kind === "wc") continue;
    keep.add(n.id);
    for (const x of walk(n.id, up)) keep.add(x);
  }
  const direct = new Set(edges.filter(([, , k]) => k === "link").map(([a]) => a));
  for (const id of keep) {
    const n = g.nodes.get(id);
    if (n.kind === "wc") n.direct = direct.has(id);
  }
  const ids = [...keep].sort(
    (a, b) => g.nodes.get(a).col - g.nodes.get(b).col || (a < b ? -1 : a > b ? 1 : 0),
  );
  return { ids, edges: edges.filter(([a, b]) => keep.has(a) && keep.has(b)).sort(cmpEdge) };
}

const cmpEdge = (x, y) => (x.join("\0") < y.join("\0") ? -1 : x.join("\0") > y.join("\0") ? 1 : 0);

/**
 * Per package subpath: each exported name and how many app items use it directly. The root
 * "." entry is skipped — it re-exports the subpaths, which would count every name twice.
 */
export function reuseCatalog({ g, checker, program, packages, declId }) {
  const { down } = adjacency(g.edges.values());
  const direct = new Set([...g.edges.values()].filter(([, , k]) => k === "link").map(([a]) => a));
  const out = [];
  for (const pkg of [...packages].sort((a, b) => a.name.localeCompare(b.name))) {
    for (const [sub, file] of pkg.entries) {
      if (!sub) continue;
      const sf = program.getSourceFile(file);
      const mod = sf && checker.getSymbolAtLocation(sf);
      if (!mod) continue;
      const names = new Map(); // name → wc ids
      const addName = (name, decls) => {
        const ids = decls.filter((d) => declId.has(d)).map((d) => declId.get(d));
        if (ids.length) names.set(name, [...(names.get(name) ?? []), ...ids]);
      };
      for (const exp of checker.getExportsOfModule(mod)) {
        let s = exp;
        if (s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
        if (!(s.flags & ts.SymbolFlags.Value)) continue;
        addName(exp.name, s.declarations ?? []);
        // An exported class's static methods (UICommands.genericFill) are its API too.
        if (s.flags & ts.SymbolFlags.Class) {
          for (const p of checker.getTypeOfSymbol(s).getProperties())
            addName(p.name, p.declarations ?? []);
        }
      }
      const used = {};
      for (const name of [...names.keys()].sort()) {
        const users = new Set();
        for (const w of names.get(name)) {
          if (!direct.has(w)) continue;
          for (const x of down.get(w) ?? []) if (g.nodes.get(x).col >= 1) users.add(x);
        }
        used[name] = users.size;
      }
      out.push({ pkg: pkg.name, sub, names: used });
    }
  }
  return out;
}

/** Fields the page never reads (the full dump keeps them). */
const PAGE_OMIT = new Set([
  "id",
  "fact",
  "neededText",
  "app",
  "file",
  "line",
  "name",
  "tag",
  "pkg",
  "spans",
  "tags",
]);

/** The page's compact payload: numeric ids, edge kinds as indexes into `kinds`. */
export function pagePayload(g, pruned, reuse, repos, commits) {
  const pos = new Map(pruned.ids.map((id, i) => [id, i]));
  const kinds = [...new Set(pruned.edges.map(([, , k]) => k))].sort();
  const nodes = pruned.ids.map((id) => {
    const n = g.nodes.get(id);
    const o = {};
    for (const [k, v] of Object.entries(n)) {
      if (
        PAGE_OMIT.has(k) ||
        v === null ||
        v === undefined ||
        v === "" ||
        (Array.isArray(v) && !v.length)
      )
        continue;
      o[k] = v;
    }
    // the page searches `name` (e.g. a web-common function without its "()")
    if (n.kind === "wc") o.name = n.name;
    o.i = pos.get(id);
    return o;
  });
  return {
    repos,
    commits,
    kinds,
    nodes,
    edges: pruned.edges.map(([a, b, k]) => [pos.get(a), pos.get(b), kinds.indexOf(k)]),
    reuse,
  };
}

/** Forward-slash path relative to `cwd` (for file:line output a person or skill can open). */
const shown = (file, cwd) =>
  file ? path.relative(cwd, file).split(path.sep).join("/") : undefined;

/** Full graph as JSON: every kept item (with file and line) and every edge. */
export function graphJson(g, pruned, cwd) {
  return {
    nodes: pruned.ids.map((id) => {
      const n = { ...g.nodes.get(id) };
      n.file = shown(n.file, cwd);
      return n;
    }),
    edges: pruned.edges,
  };
}

/** Normalise an item name for matching: drop ".", "()", "[]" and case. */
const norm = (s) =>
  String(s ?? "")
    .replace(/^\.|\(\)$|^\[|\]$/g, "")
    .toLowerCase();

/**
 * A `file:line` query: the line, and whether a path is that file (the query may be any
 * trailing part of the path, either slash). null for anything else.
 */
export function fileLine(query) {
  const m = /^(.+):L?(\d+)$/i.exec(String(query).trim());
  if (!m) return null;
  const want = m[1].split("\\").join("/").toLowerCase();
  const names = (file) => {
    const f = file.split(path.sep).join("/").toLowerCase();
    return f === want || f.endsWith(`/${want}`);
  };
  return { line: Number(m[2]), names };
}

/**
 * The items a query names. Accepts a function or method name (`genericClick`,
 * `LoginPage.enterEmail`), a locator (`LoginPage.email`, its `EI#` tag or bare key), a BF, an
 * MTC-ID, a story or PRE-## ID, or `file:line`.
 */
export function findItems(g, pruned, query) {
  const q = norm(query);
  const byName = pruned.ids.filter((id) => {
    const n = g.nodes.get(id);
    if ([n.name, n.label, n.tag].some((v) => v && norm(v) === q)) return true;
    // `Page.member`: a locator or Page Object method by any of its owners (its class, a
    // subclass that inherits it, its class's file name — never `index`).
    return (
      (n.kind === "loc" || n.kind === "po") &&
      (n.owners ?? []).some((o) => norm(`${o}.${n.name}`) === q)
    );
  });
  if (byName.length) return byName;
  // file:line — the innermost item whose lines contain it ("I changed line N").
  const fl = fileLine(query);
  if (!fl) return [];
  const sameFile = pruned.ids
    .map((id) => g.nodes.get(id))
    .filter((n) => n.file && n.line && fl.names(n.file));
  return itemsAtLine(sameFile, fl.line);
}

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
function itemsAtLine(sameFile, line) {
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

/** Order items by column, then forward-slash file path and line — the same on every OS. */
const byPlace = (node) => (a, b) => {
  const x = node(a);
  const y = node(b);
  const fx = (x.file ?? "").split(path.sep).join("/");
  const fy = (y.file ?? "").split(path.sep).join("/");
  return x.col - y.col || (fx < fy ? -1 : fx > fy ? 1 : 0) || (x.line ?? 0) - (y.line ?? 0);
};

/**
 * What a change to the named item affects — the same answer as the page's Impact tab.
 * For a test, TC or story: the tests that feed it. Every item carries file and line: the
 * result is a list to verify, never proof.
 */
export function affected(g, pruned, query, cwd) {
  const answer = affectedFrom(g, pruned, findItems(g, pruned, query), query, cwd);
  // A `Page.name` query should name one item. Two (a locator and a method of one name, two
  // locators with one Page.key, two Page Objects of one name) is an ambiguous answer: the union
  // is given, and said to be ambiguous (--check-conventions names the clash to rename).
  const locOrPo = answer.matched.filter((m) => ["loc", "po"].includes(m.kind));
  const ambiguous =
    String(query).includes(".") && !fileLine(query) && locOrPo.length > 1
      ? `"${query}" names ${answer.matched.length} items (${answer.matched.map((m) => `${m.kind} ${m.label}`).join(", ")}) — the answer covers all of them; rename one (--check-conventions)`
      : null;
  const { query: q, note, ...rest } = answer;
  return { query: q, note, ...(ambiguous ? { ambiguous } : {}), ...rest };
}

/**
 * The `affected` answer for a set of start items (a query's matches, or every item a diff
 * touches). Each start counts on its own: a test, TC or story brings the tests that feed it;
 * any other item, the tests it reaches.
 */
export function affectedFrom(g, pruned, starts, query, cwd) {
  starts = [...starts];
  const { down, up, downText } = adjacency(pruned.edges);
  const node = (id) => g.nodes.get(id);
  const item = (id) => {
    const n = node(id);
    return {
      kind: n.kind,
      label: n.label,
      file: shown(n.file, cwd),
      line: n.line,
      where: n.where,
      // a module node is a file's code outside any test / method / BF: say so
      ...(n.kind === "mod" ? { about: n.sub } : {}),
    };
  };
  const dn = new Set();
  const testSet = new Set();
  const tcSet = new Set();
  for (const s of starts) {
    const below = walk(s, down);
    below.forEach((x) => dn.add(x));
    const isTarget = ["test", "tc", "story"].includes(node(s).kind);
    const above = isTarget ? walk(s, up) : [];
    for (const x of isTarget ? [s, ...above] : below) if (node(x).kind === "test") testSet.add(x);
    for (const x of [...above, ...below]) if (node(x).kind === "tc") tcSet.add(x);
    if (node(s).kind === "pre")
      for (const x of downText.get(s) ?? []) if (node(x).kind === "test") testSet.add(x);
  }
  const tests = [...testSet].sort((a, b) =>
    node(a).name.localeCompare(node(b).name, undefined, { numeric: true }),
  );
  const code = [...dn]
    .filter((x) => ["wc", "mod", "sym", "loc", "po", "bf"].includes(node(x).kind))
    .sort(byPlace(node));
  starts.sort(byPlace(node));
  const tcs = [...tcSet];
  const needs = {};
  for (const t of tests) for (const p of node(t).needs ?? []) needs[p] = (needs[p] ?? 0) + 1;
  return {
    query,
    note: "A list to verify, not proof: open each file:line before relying on it.",
    matched: starts.map(item),
    tests: tests.map((t) => ({
      id: node(t).name,
      title: node(t).sub,
      file: shown(node(t).file, cwd),
      line: node(t).line,
      notReady: node(t).notready ?? [],
      conflicts: node(t).conflicts ?? [],
    })),
    specs: [...new Set(tests.map((t) => node(t).spec))].sort(),
    code: code.map(item),
    manualTestCases: tcs.map((x) => node(x).name).sort(),
    setupNeeded: needs,
  };
}

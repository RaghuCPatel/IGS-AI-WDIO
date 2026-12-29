// Turns the graph into what people and tools read: the pruned item set, the web-common reuse
// catalog, the page's compact payload, the full JSON dump, and the --affected answer.
import path from "node:path";

import ts from "typescript";

import { byPlace, itemsAtLine, shown } from "./changed.mjs";

export { changedItems } from "./changed.mjs";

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

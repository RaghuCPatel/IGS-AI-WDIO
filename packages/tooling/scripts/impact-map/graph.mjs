// The code half of the impact map, built with the TypeScript compiler API:
//
//   web-common function ─► app wiring (utilities/ shims) ─► locator ─► Page Object method
//     ─► Business Function ─► spec test()
//
// An edge [a, b, kind] means "b uses a", so a change to `a` can affect `b`. Every use is
// resolved by the type checker to the declaration it names (through imports, `export *` shims
// and cross-package re-exports), so nothing is matched by name alone. Edge kinds:
//   call    a call or reference between functions (web-common internals, PO method → BF)
//   link    an app use of a web-common declaration (cross-repo)
//   source  locator → PO method, BF → test, and the app's wiring modules and their exports
import path from "node:path";

import ts from "typescript";

import { rel } from "./sources.mjs";
import {
  lineOf,
  endLineOf,
  isFn,
  wcDeclaration,
  isReturnedValue,
  inTypePosition,
  isInside,
  ancestor,
} from "./graph-ast.mjs";
import { mapPageObjects } from "./graph-pageobjects.mjs";
import { mapNamesAndUses } from "./graph-uses.mjs";

/** The story-map column of each node kind (page.html `BCOLS`). */
export const COL = {
  wc: 0,
  mod: 1,
  sym: 1,
  loc: 2,
  po: 3,
  bf: 4,
  test: 5,
  tc: 6,
  story: 7,
  know: 8,
  pre: 8,
  fact: 8,
};

/** Nodes and de-duplicated edges. `link` ignores edges to unknown nodes and self-edges. */
export class Graph {
  nodes = new Map();
  edges = new Map();

  add(id, props) {
    if (!this.nodes.has(id)) this.nodes.set(id, { id, col: COL[props.kind], ...props });
    return id;
  }

  link(a, b, kind) {
    if (a !== b && this.nodes.has(a) && this.nodes.has(b))
      this.edges.set(`${a}\0${b}\0${kind}`, [a, b, kind]);
  }
}

/**
 * Build the code graph for the given apps.
 * @param {{ program: ts.Program, checker: ts.TypeChecker, resolve: Function,
 *   packages: import("./sources.mjs").WcPackage[], apps: import("./sources.mjs").AppRepo[],
 *   wcFiles: string[] }} input
 */
export function buildCodeGraph({ program, checker, resolve, packages, apps, wcFiles }) {
  const g = new Graph();
  /** declaration node → graph id, for every item the checker can resolve a use to. */
  const declId = new Map();
  const findings = {
    untitledTests: [],
    duplicateTests: [],
    mismatchedLocators: [],
    inlineLocators: [],
    duplicatePageObjects: [],
    duplicateLocatorIds: [],
    duplicateLocatorTags: [],
    memberClashes: [],
    partlyTaggedLocators: [],
  };

  const symbolAt = (n) =>
    ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n
      ? checker.getShorthandAssignmentValueSymbol(n.parent)
      : checker.getSymbolAtLocation(n);
  const aliased = (s) => {
    if (!s || !(s.flags & ts.SymbolFlags.Alias)) return s;
    try {
      return checker.getAliasedSymbol(s);
    } catch {
      return null;
    }
  };
  /** The mapped declaration an identifier refers to, or null. */
  const declOf = (n) => aliased(symbolAt(n))?.declarations?.find((d) => declId.has(d)) ?? null;

  // ── web-common: items ────────────────────────────────────────────────────────────────────
  const pkgOf = (file) => packages.find((p) => file.startsWith(p.src + path.sep));
  const wcByName = new Map();
  for (const file of wcFiles) {
    const sf = program.getSourceFile(file);
    const pkg = pkgOf(file);
    const r = rel(pkg.src, file);
    const visit = (node) => {
      const d = wcDeclaration(node);
      if (d) {
        const line = lineOf(sf, node);
        const id = g.add(`wc:${pkg.short}/${r}#${d.name}@${line}`, {
          kind: "wc",
          name: d.name,
          label: d.label,
          sub: `${pkg.short} · ${r}`,
          where: `${path.basename(file)}:L${line}`,
          pkg: pkg.short,
          file,
          line,
          endLine: endLineOf(sf, node),
        });
        declId.set(node, id);
        if (!wcByName.has(d.name)) wcByName.set(d.name, []);
        wcByName.get(d.name).push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  const wcIdOf = (d) => {
    const id = d && declId.get(d);
    return id && g.nodes.get(id).kind === "wc" ? id : null;
  };
  /** The item a function value is: `const f = () => …` is the item `f`. */
  const itemOf = (d) =>
    wcIdOf(d) ??
    (isFn(d) && (ts.isVariableDeclaration(d.parent) || ts.isPropertyDeclaration(d.parent))
      ? wcIdOf(d.parent)
      : null);
  /** The declaration identifier `n` uses (not one it names), or null. */
  const usedDecl = (n) => {
    const d = aliased(symbolAt(n))?.declarations?.[0];
    return d && d.name !== n ? d : null;
  };
  const unwrap = (e) => {
    while (
      e &&
      (ts.isParenthesizedExpression(e) ||
        ts.isAwaitExpression(e) ||
        ts.isAsExpression(e) ||
        ts.isNonNullExpression(e) ||
        ts.isSatisfiesExpression(e))
    ) {
      e = e.expression;
    }
    return e;
  };
  /** The web-common function `e` calls, or null. */
  const factoryOf = (e) => {
    if (!e || !ts.isCallExpression(e)) return null;
    const c = e.expression;
    const f = ts.isIdentifier(c)
      ? declOf(c)
      : ts.isPropertyAccessExpression(c)
        ? declOf(c.name)
        : null;
    return wcIdOf(f) ? f : null;
  };
  const nestedCache = new Map();
  const nestedItems = (factory) => {
    if (!nestedCache.has(factory)) {
      const all = [...wcByName.values()].flat().filter((c) => isInside(c, factory));
      nestedCache.set(factory, all);
    }
    return nestedCache.get(factory);
  };

  /**
   * The web-common closure(s) a value taken from a web-common function stands for, found
   * through the checker's types (so under any name): a destructured name
   * (`const { a, b: c } = f()`), a returned function (`const g = f()`), or a property of the
   * returned object (`{ a }`, `{ a: inner }`) read as `f().a` or `api.a`. An inline function
   * in the returned object is part of the item it is written in. When the type names nothing
   * in the factory (an annotated return type), the factory's nested closures of that name —
   * or all of them — so an answer errs larger, never smaller. [] for anything else.
   */
  const closureCache = new Map();
  const closuresOf = (decl, depth = 0) => {
    if (!decl || depth > 4) return [];
    if (!closureCache.has(decl)) closureCache.set(decl, findClosures(decl, depth));
    return closureCache.get(decl);
  };
  const fromDecls = (decls, depth) =>
    decls.flatMap((d) => {
      const id = itemOf(d);
      return id ? [id] : closuresOf(d, depth + 1);
    });
  const fromSymbol = (s, depth) => fromDecls(s?.declarations ?? [], depth);
  const findClosures = (decl, depth) => {
    if (ts.isShorthandPropertyAssignment(decl) || ts.isPropertyAssignment(decl)) {
      const owner = ancestor(decl.parent, (p) => !!wcIdOf(p));
      if (!owner) return [];
      if (ts.isShorthandPropertyAssignment(decl)) {
        return fromSymbol(aliased(checker.getShorthandAssignmentValueSymbol(decl)), depth);
      }
      const init = unwrap(decl.initializer);
      if (ts.isIdentifier(init))
        return fromSymbol(aliased(checker.getSymbolAtLocation(init)), depth);
      return [wcIdOf(owner)];
    }
    let vd = decl;
    let prop = null;
    if (ts.isBindingElement(decl) && ts.isObjectBindingPattern(decl.parent)) {
      vd = decl.parent.parent;
      prop = (decl.propertyName ?? decl.name).getText();
    } else if (!ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name)) {
      return [];
    }
    if (!ts.isVariableDeclaration(vd) || !vd.initializer) return [];
    const factory = factoryOf(unwrap(vd.initializer));
    if (!factory) return [];
    const type = checker.getTypeAtLocation(vd.initializer);
    const sym = prop ? type.getProperty(prop) : type.getSymbol();
    // In the body: an annotated return type in the signature names no closure.
    const body =
      factory.body ?? (isFn(factory.initializer) ? factory.initializer.body : factory.initializer);
    const inFactory = (sym?.declarations ?? []).filter((d) => body && isInside(d, body));
    if (inFactory.length) return fromDecls(inFactory, depth);
    if (!prop && !type.getCallSignatures().length) return [];
    const nested = nestedItems(factory);
    const named = prop ? nested.filter((c) => c.name.text === prop) : [];
    return (named.length ? named : nested).map((c) => declId.get(c));
  };

  // ── web-common: internal uses ────────────────────────────────────────────────────────────
  // A use is credited to the innermost enclosing item. A closure declared inside a function
  // affects that function wherever the function uses it (calls it, passes it as a callback),
  // but not where it only returns it: a factory that returns closures (`return { a, b }`)
  // would otherwise make each closure affect every user of the factory.
  for (const file of wcFiles) {
    const stack = [];
    const visit = (node) => {
      const own = declId.has(node);
      if (own) stack.push(node);
      if (ts.isIdentifier(node) && stack.length && !inTypePosition(node)) {
        const encl = stack[stack.length - 1];
        const d = declOf(node);
        if (d) {
          if (d !== encl && (!isInside(d, encl) || !isReturnedValue(node))) {
            g.link(declId.get(d), declId.get(encl), "call");
          }
        } else {
          // A closure another web-common function returns (`const { a } = f(); a()`).
          for (const c of closuresOf(usedDecl(node))) g.link(c, declId.get(encl), "call");
        }
      }
      ts.forEachChild(node, visit);
      if (own) stack.pop();
    };
    visit(program.getSourceFile(file));
  }

  // ── app repos ────────────────────────────────────────────────────────────────────────────
  const SKIP = Symbol("not mapped");
  const appResults = [];
  for (const app of apps) {
    const A = app.name;
    const testsHere = new Map();
    /** ts node → unit id (PO method, BF, test), or SKIP for a test() without an MTC-ID. */
    const units = new Map();
    const unitsByFile = new Map();
    const isUtil = (f) => !!f && rel(app.dir, f).startsWith(`${app.utilitiesDir}/`);
    const appFiles = new Set(app.files);
    const isApp = (f) => !!f && appFiles.has(f);
    /** Page Object class → its methods and locators. */
    const poClasses = new Map();
    const addUnit = (file, node, id) => {
      units.set(node, id);
      if (!unitsByFile.has(file)) unitsByFile.set(file, []);
      unitsByFile.get(file).push(id);
    };

    // ── per app: Page Objects and locators, then names, findings and uses ───────────────────
    const ctx = {
      program,
      checker,
      g,
      declId,
      findings,
      symbolAt,
      aliased,
      SKIP,
      app,
      A,
      testsHere,
      units,
      poClasses,
      addUnit,
      resolve,
      declOf,
      closuresOf,
      unitsByFile,
      isUtil,
      isApp,
    };
    const { tablesByDecl, baseClassOf } = mapPageObjects(ctx);
    mapNamesAndUses({ ...ctx, tablesByDecl, baseClassOf });

    appResults.push({ app, testsHere });
  }
  return { graph: g, declId, apps: appResults, findings };
}

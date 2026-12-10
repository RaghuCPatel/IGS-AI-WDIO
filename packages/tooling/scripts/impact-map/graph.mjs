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
import { testIdOf } from "./ids.mjs";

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

const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
const endLineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
const isFn = (n) => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
const hasExport = (n) => !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** Name and label of a declaration the map shows as a web-common item, or null. */
function wcDeclaration(node) {
  const name = node.name && ts.isIdentifier(node.name) ? node.name.text : null;
  if (!name) return null;
  // Overload signatures have no body: only the implementation is an item (callers resolve
  // to a signature, which `declOf` maps to the implementation through the symbol).
  if (ts.isFunctionDeclaration(node)) return node.body ? { name, label: `${name}()` } : null;
  // Includes the static methods of class expressions returned by the UICommands mixins.
  if (ts.isMethodDeclaration(node)) return node.body ? { name, label: `.${name}()` } : null;
  if (ts.isPropertyDeclaration(node) && isFn(node.initializer))
    return { name, label: `.${name}()` };
  if (ts.isClassDeclaration(node)) return { name, label: name };
  if (ts.isVariableDeclaration(node)) {
    if (isFn(node.initializer)) return { name, label: `${name}()` };
    // Any top-level constant: an app may use an exported one (a setting, a tag name), and a
    // private one computed from other functions passes their changes on to its users.
    const stmt = node.parent?.parent;
    if (stmt && ts.isVariableStatement(stmt) && ts.isSourceFile(stmt.parent)) {
      return { name, label: name };
    }
  }
  return null;
}

/**
 * True when identifier `n` is handed back to the caller: `return n`, `return { n }`,
 * `return { a: n }`, `return [n]`, or an arrow's expression body. Everything else — a call,
 * a callback argument (`xs.map(n)`, `.then(n)`), an assignment — is a use.
 */
function isReturnedValue(n) {
  let c = n;
  for (let p = n.parent; p; c = p, p = p.parent) {
    if (
      ts.isShorthandPropertyAssignment(p) ||
      (ts.isPropertyAssignment(p) && p.initializer === c) ||
      ts.isObjectLiteralExpression(p) ||
      ts.isArrayLiteralExpression(p) ||
      ts.isParenthesizedExpression(p) ||
      ts.isAsExpression(p) ||
      ts.isSatisfiesExpression(p)
    ) {
      continue;
    }
    return ts.isReturnStatement(p) || (ts.isArrowFunction(p) && p.body === c);
  }
  return false;
}

/** True when `n` sits in a type (annotation, type argument, interface…), not in runtime code. */
function inTypePosition(n) {
  for (let p = n.parent; p && !ts.isSourceFile(p); p = p.parent) {
    if (ts.isExpressionWithTypeArguments(p)) {
      return !(ts.isHeritageClause(p.parent) && p.parent.token === ts.SyntaxKind.ExtendsKeyword);
    }
    if (ts.isTypeNode(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p))
      return true;
    if (ts.isBlock(p)) return false;
  }
  return false;
}

const isInside = (inner, outer) => {
  for (let p = inner.parent; p; p = p.parent) if (p === outer) return true;
  return false;
};

const ancestor = (n, test) => {
  for (let p = n; p; p = p.parent) if (test(p)) return p;
  return null;
};

/** The top-level exported statement a declaration belongs to, or null. */
function exportedStatement(decl) {
  const stmt = ancestor(decl, (p) => ts.isSourceFile(p.parent));
  if (!stmt) return null;
  if (
    ts.isVariableStatement(stmt) ||
    ts.isFunctionDeclaration(stmt) ||
    ts.isClassDeclaration(stmt)
  ) {
    return hasExport(stmt) ? stmt : null;
  }
  return null;
}

/** Names a top-level exported statement declares (destructured names included). */
function exportedNames(stmt) {
  if (!ts.isVariableStatement(stmt)) return stmt.name ? [stmt.name.text] : [];
  const out = [];
  const walk = (b) => {
    if (ts.isIdentifier(b)) out.push(b.text);
    else for (const e of b.elements) if (!ts.isOmittedExpression(e)) walk(e.name);
  };
  for (const d of stmt.declarationList.declarations) walk(d.name);
  return out;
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

    // ── locator tables (pass 1) ─────────────────────────────────────────────────────────────
    // A top-level object literal in a Page Object file that maps locator names to selector
    // strings: per platform (`{ android: {…}, ios: {…} }`, master prompt §6.4) or flat. A flat
    // object counts when its name ends in LOCATORS / SELECTORS or a name carries an `// EI#`
    // comment, so a constant of messages is not read as locators. One name is one locator
    // whatever the platform; its ID is `Page.key` (below), an `// EI#` comment an optional tag.
    const tablesByDecl = new Map();
    const baseClassOf = (cls) => {
      const h = cls.heritageClauses?.find((c) => c.token === ts.SyntaxKind.ExtendsKeyword);
      const decl =
        h && aliased(checker.getSymbolAtLocation(h.types[0].expression))?.declarations?.[0];
      return decl && ts.isClassDeclaration(decl) ? decl : null;
    };
    for (const file of app.files) {
      const r = rel(app.dir, file);
      if (!r.includes("/pageObjects/")) continue;
      const sf = program.getSourceFile(file);
      const where = (node) => `${path.basename(file)}:L${lineOf(sf, node)}`;
      for (const stmt of sf.statements) {
        if (!ts.isVariableStatement(stmt)) continue;
        for (const d of stmt.declarationList.declarations) {
          const obj = d.initializer && unwrapValue(d.initializer);
          if (!ts.isIdentifier(d.name) || !obj || !ts.isObjectLiteralExpression(obj)) continue;
          const blocks = selectorBlocks(obj, sf);
          if (!blocks) continue;
          const keys = new Map();
          for (const { platform, props } of blocks) {
            for (const p of props) {
              const key = propName(p.name);
              if (key === null || !isSelector(p.initializer)) continue;
              if (!keys.has(key)) keys.set(key, []);
              keys.get(key).push({ platform, p, note: trailingNote(sf, p) });
            }
          }
          // A flat map is a locator table when its name says so (`LOCATORS`, `ADMIN_SELECTORS`)
          // or a name carries an `// EI#` tag; otherwise it may be messages or settings.
          const tagged = [...keys.values()].flat().some((x) => /^EI/.test(x.note));
          const named = /(?:LOCATORS|SELECTORS)$/i.test(d.name.text);
          if (!blocks.platformKeyed && !tagged && !named) continue;
          const table = { name: d.name.text, locs: new Map() };
          for (const [key, uses] of keys) {
            // `// EI#` is optional (decision 2026-10-16): the locator's ID is `Page.key`.
            const tags = uses.map((x) => /^EI\S*/.exec(x.note)?.[0] ?? "");
            const first = uses[0].p;
            const distinct = [...new Set(tags.filter(Boolean))];
            if (distinct.length > 1) {
              findings.mismatchedLocators.push({
                app: A,
                file,
                line: lineOf(sf, first),
                field: key,
                tags: distinct,
                // the locator's graph id, so its `Page.key` is filled in once owners are known
                lid: `${A}:loc:${r}:${table.name}.${key}`,
              });
            } else if (distinct.length === 1 && tags.some((t) => !t)) {
              // Tagged on one platform, not on the other: the tag is optional, but half a tag
              // is usually a slip.
              findings.partlyTaggedLocators.push({
                app: A,
                file,
                line: lineOf(sf, uses[tags.indexOf("")].p),
                field: key,
                tag: distinct[0],
                platform: uses[tags.indexOf("")].platform,
                lid: `${A}:loc:${r}:${table.name}.${key}`,
              });
            }
            const tag = distinct[0] ?? "";
            const lid = g.add(`${A}:loc:${r}:${table.name}.${key}`, {
              kind: "loc",
              name: key,
              tag,
              // every tag its platforms carry (two when they differ): each is checked for reuse
              ...(distinct.length > 1 ? { tags: distinct } : {}),
              label: `${tag ? `${tag} · ` : ""}${key}`,
              sub: uses
                .map(
                  (x) =>
                    `${x.platform ? `${x.platform}: ` : ""}${clip(x.p.initializer.getText(sf))}`,
                )
                .join(" · "),
              where: where(first),
              app: A,
              file,
              line: lineOf(sf, first),
              endLine: endLineOf(sf, uses[uses.length - 1].p),
              // Each platform's entry: the lines between them are other keys, not this one,
              // so `file:line` and --changed read these (a tag is on the entry's last line).
              spans: uses.map((x) => [lineOf(sf, x.p), endLineOf(sf, x.p)]),
            });
            table.locs.set(key, lid);
          }
          tablesByDecl.set(d, table);
        }
      }
    }

    /**
     * The locator table a value stands for, or null: the table itself, one platform's block
     * (`LOCATORS.android`, `LOCATORS[getPlatform()]`), or a name or `this.` member holding one
     * (`const L = LOCATORS[getPlatform()]`, `private L = LOCATORS[…]`).
     */
    const tableOf = (e, cls, depth = 0) => {
      e = unwrapValue(e);
      if (!e || depth > 4) return null;
      if (ts.isIdentifier(e)) {
        const decl = aliased(symbolAt(e))?.declarations?.[0];
        if (!decl) return null;
        if (tablesByDecl.has(decl)) return tablesByDecl.get(decl);
        return ts.isVariableDeclaration(decl) && decl.initializer
          ? tableOf(decl.initializer, cls, depth + 1)
          : null;
      }
      if (ts.isElementAccessExpression(e)) return tableOf(e.expression, cls, depth + 1);
      if (ts.isPropertyAccessExpression(e)) {
        if (e.expression.kind === ts.SyntaxKind.ThisKeyword) {
          const value = memberValue(cls, e.name.text);
          return value ? tableOf(value, cls, depth + 1) : null;
        }
        return PLATFORMS.has(e.name.text.toLowerCase())
          ? tableOf(e.expression, cls, depth + 1)
          : null;
      }
      return null;
    };
    /** What a class (or a Page Object it extends) assigns to `this.<name>`, or null. */
    const memberValue = (cls, name) => {
      const seen = new Set();
      for (let c = cls; c && !seen.has(c); c = baseClassOf(c)) {
        seen.add(c);
        for (const mem of c.members) {
          if (
            ts.isPropertyDeclaration(mem) &&
            ts.isIdentifier(mem.name) &&
            mem.name.text === name
          ) {
            if (mem.initializer) return mem.initializer;
          }
          if (ts.isConstructorDeclaration(mem)) {
            for (const stmt of mem.body?.statements ?? []) {
              const e = ts.isExpressionStatement(stmt) ? stmt.expression : null;
              if (
                e &&
                ts.isBinaryExpression(e) &&
                e.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                ts.isPropertyAccessExpression(e.left) &&
                e.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
                e.left.name.text === name
              ) {
                return e.right;
              }
            }
          }
        }
      }
      return null;
    };
    /** The locator a table access names (`L.saveButton`, `LOCATORS.ios.saveButton`, `L["x"]`). */
    const locatorOf = (n, cls) => {
      const key = ts.isPropertyAccessExpression(n)
        ? n.name.text
        : ts.isStringLiteralLike(n.argumentExpression)
          ? n.argumentExpression.text
          : null;
      const table = key !== null && tableOf(n.expression, cls);
      const lid = table && table.locs.get(key);
      return lid ? [lid] : [];
    };
    for (const file of app.files) {
      const sf = program.getSourceFile(file);
      const r = rel(app.dir, file);
      const where = (node) => `${path.basename(file)}:L${lineOf(sf, node)}`;

      // Page Objects: methods (constructors are not methods) and the locators each one uses.
      // A locator is a name in a locator table (see below); a class reaches it through a getter
      // (`get saveButton() { return $(this.L.saveButton); }`), a field assigned from the table
      // (`this.saveButton = L.saveButton`) or directly (`$(this.L.saveButton)`). Linked to methods
      // after all files are read (base classes).
      if (r.includes("/pageObjects/")) {
        for (const cls of sf.statements.filter(ts.isClassDeclaration)) {
          const methods = [];
          const members = new Map();
          const addMember = (name, lids) => {
            if (!lids.length) return;
            if (!members.has(name)) members.set(name, new Set());
            for (const lid of lids) members.get(name).add(lid);
          };
          /** Every locator named by a table access anywhere inside `node`. */
          const locatorsIn = (node) => {
            const out = new Set();
            const scan = (n) => {
              if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) {
                for (const lid of locatorOf(n, cls)) out.add(lid);
              }
              ts.forEachChild(n, scan);
            };
            scan(node);
            return [...out];
          };
          /** A literal selector built inside a method or getter: not a named locator. */
          const inlineIn = (node, name) => {
            const scan = (n) => {
              if (ts.isCallExpression(n) && isInlineLocator(n)) {
                findings.inlineLocators.push({ app: A, file, line: lineOf(sf, n), method: name });
              }
              ts.forEachChild(n, scan);
            };
            scan(node);
          };
          for (const mem of cls.members) {
            if (ts.isMethodDeclaration(mem) && mem.body && ts.isIdentifier(mem.name)) {
              const id = g.add(`${A}:po:${r}#${cls.name?.text}.${mem.name.text}`, {
                kind: "po",
                name: mem.name.text,
                label: `.${mem.name.text}()`,
                sub: path.basename(file),
                where: where(mem),
                app: A,
                file,
                line: lineOf(sf, mem),
                endLine: endLineOf(sf, mem),
              });
              declId.set(mem, id);
              addUnit(file, mem, id);
              const uses = new Set();
              const scan = (n) => {
                if (
                  ts.isPropertyAccessExpression(n) &&
                  n.expression.kind === ts.SyntaxKind.ThisKeyword
                ) {
                  uses.add(n.name.text);
                }
                ts.forEachChild(n, scan);
              };
              scan(mem.body);
              inlineIn(mem.body, mem.name.text);
              methods.push({ id, uses, direct: locatorsIn(mem.body) });
            } else if (ts.isGetAccessorDeclaration(mem) && ts.isIdentifier(mem.name)) {
              addMember(mem.name.text, locatorsIn(mem.body ?? mem));
              if (mem.body) inlineIn(mem.body, mem.name.text);
            } else if (
              ts.isPropertyDeclaration(mem) &&
              mem.initializer &&
              ts.isIdentifier(mem.name)
            ) {
              addMember(mem.name.text, locatorsIn(mem.initializer));
            } else if (ts.isConstructorDeclaration(mem)) {
              for (const stmt of mem.body?.statements ?? []) {
                const e = ts.isExpressionStatement(stmt) ? stmt.expression : null;
                if (
                  e &&
                  ts.isBinaryExpression(e) &&
                  e.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                  ts.isPropertyAccessExpression(e.left) &&
                  e.left.expression.kind === ts.SyntaxKind.ThisKeyword
                ) {
                  addMember(e.left.name.text, locatorsIn(e.right));
                }
              }
            }
          }
          poClasses.set(cls, { methods, members });
        }
      }
      // Business Functions: top-level functions named execute… (not files named execute….ts).
      if (r.includes("/businessFunction/")) {
        const decls = sf.statements.flatMap((s) =>
          ts.isFunctionDeclaration(s)
            ? [s]
            : ts.isVariableStatement(s)
              ? s.declarationList.declarations.filter((d) => isFn(d.initializer))
              : [],
        );
        for (const d of decls) {
          const name = d.name && ts.isIdentifier(d.name) ? d.name.text : "";
          if (!name.startsWith("execute")) continue;
          const id = g.add(`${A}:bf:${r}#${name}`, {
            kind: "bf",
            name,
            label: `${name}()`,
            sub: path.basename(file),
            where: where(d),
            app: A,
            file,
            line: lineOf(sf, d),
            endLine: endLineOf(sf, d),
          });
          declId.set(d, id);
          addUnit(file, d, id);
        }
      }

      // Spec tests: test("[STORY-TCnn]: …", …) — the MTC-ID ties the test to its manual case.
      if (file.endsWith(".spec.ts")) {
        const visit = (n) => {
          if (ts.isCallExpression(n) && isTestCall(n)) {
            const title = n.arguments[0].text;
            const m = testIdOf(title);
            const line = lineOf(sf, n);
            if (!m) {
              findings.untitledTests.push({ app: A, file, line, title });
              units.set(n, SKIP);
            } else if (testsHere.has(m.id)) {
              const first = g.nodes.get(testsHere.get(m.id));
              findings.duplicateTests.push({ app: A, file, line, mtc: m.id, first });
              units.set(n, SKIP);
            } else {
              const id = g.add(`${A}:test:${m.id}`, {
                kind: "test",
                name: m.id,
                label: `[${m.id}]`,
                sub: m.description.trim(),
                where: where(n),
                spec: r,
                app: A,
                file,
                line,
                endLine: endLineOf(sf, n),
              });
              testsHere.set(m.id, id);
              addUnit(file, n, id);
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
    }

    // Locator → PO method: the locators a method names directly, or through a getter or field
    // of its own class or of a Page Object class it extends.
    for (const [cls, { methods }] of poClasses) {
      const chain = [];
      const seen = new Set();
      for (let c = cls; c && !seen.has(c); c = baseClassOf(c)) {
        seen.add(c);
        if (poClasses.has(c)) chain.push(poClasses.get(c));
      }
      for (const m of methods) {
        const lids = new Set(m.direct);
        for (const name of m.uses) {
          for (const ci of chain) for (const lid of ci.members.get(name) ?? []) lids.add(lid);
        }
        for (const lid of lids) g.link(lid, m.id, "source");
      }
    }

    // ── Page.member names (decision 2026-10-16: a locator's ID is `Page.key`) ───────────────
    // A Page Object method answers to `<Page>.<name>` for each of its owners: its class, every
    // class extending it that inherits this method (no class between them declares the same
    // name — the class a stack trace names), and its class's file name (`LoginPage.ts` →
    // `LoginPage`; not a barrel `index.ts`). A locator's owners are the classes that READ its
    // table (a getter, a field or a method of theirs names it — not just any class in the file,
    // so two tables in one file keep two IDs), their subclasses and their files' names; a table
    // nothing reads falls back to the classes in its file. The first owner is the item's ID,
    // shown as its label; a `// EI#` tag is an optional extra.
    const fileOwner = (file) => {
      const base = path.basename(file, ".ts");
      return base === "index" ? null : base;
    };
    const fileOf = (cls) => path.resolve(cls.getSourceFile().fileName);
    const declares = (cls, name) =>
      cls.members.some((m) => ts.isMethodDeclaration(m) && m.name && propName(m.name) === name);
    /** Classes extending `cls`; for a method `name`, only those that inherit `cls`'s own one. */
    const heirsOf = (cls, name) =>
      [...poClasses.keys()].filter((c) => {
        const seen = new Set();
        let overridden = name !== null && declares(c, name);
        for (let b = baseClassOf(c); b && !seen.has(b); b = baseClassOf(b)) {
          if (b === cls) return !overridden;
          if (name !== null && declares(b, name)) overridden = true;
          seen.add(b);
        }
        return false;
      });
    const ownersFor = (classes, name, fallbackFile = null) => {
      const names = [];
      const files = [];
      for (const cls of classes) {
        if (cls.name) names.push(cls.name.text);
        files.push(fileOf(cls));
        for (const sub of heirsOf(cls, name)) if (sub.name) names.push(sub.name.text);
      }
      if (fallbackFile) files.push(fallbackFile);
      for (const f of files) {
        const own = fileOwner(f);
        if (own) names.push(own);
      }
      return [...new Set(names)];
    };
    for (const [cls, { methods }] of poClasses) {
      for (const m of methods) {
        const n = g.nodes.get(m.id);
        n.owners = ownersFor([cls], n.name);
      }
    }
    // Which classes read each locator: their own getters, fields and methods (not inherited).
    const readers = new Map();
    for (const [cls, { methods, members }] of poClasses) {
      const lids = [
        ...[...members.values()].flatMap((s) => [...s]),
        ...methods.flatMap((m) => m.direct),
      ];
      for (const lid of lids) {
        if (!readers.has(lid)) readers.set(lid, new Set());
        readers.get(lid).add(cls);
      }
    }
    for (const table of tablesByDecl.values()) {
      for (const lid of table.locs.values()) {
        const n = g.nodes.get(lid);
        const file = path.resolve(n.file);
        const users = [...(readers.get(lid) ?? [])];
        n.owners = users.length
          ? ownersFor(users, null)
          : ownersFor(
              [...poClasses.keys()].filter((c) => fileOf(c) === file),
              null,
              file,
            );
        n.id_ = n.owners.length ? `${n.owners[0]}.${n.name}` : n.name;
        n.label = n.tag ? `${n.id_} · ${n.tag}` : n.id_;
      }
    }
    // Two locators with one ID (`Page.key`), and a locator and a method one `Page.name` names,
    // make an --affected answer ambiguous: reported by --check-conventions.
    const locNodes = [...tablesByDecl.values()]
      .flatMap((t) => [...t.locs.values()])
      .map((id) => g.nodes.get(id));
    const byId = new Map();
    for (const n of locNodes) {
      if (!byId.has(n.id_)) byId.set(n.id_, []);
      byId.get(n.id_).push(n);
    }
    for (const [id, ns] of byId) {
      for (const n of ns.slice(1)) {
        findings.duplicateLocatorIds.push({
          app: A,
          file: n.file,
          line: n.line,
          spans: n.spans,
          id,
          first: ns[0],
        });
      }
    }
    const methodNames = new Map();
    for (const { methods } of poClasses.values()) {
      for (const m of methods) {
        const n = g.nodes.get(m.id);
        for (const o of n.owners) methodNames.set(`${o}.${n.name}`, n);
      }
    }
    for (const n of locNodes) {
      const clash = n.owners.map((o) => `${o}.${n.name}`).find((q) => methodNames.has(q));
      if (clash) {
        findings.memberClashes.push({
          app: A,
          file: n.file,
          line: n.line,
          spans: n.spans,
          name: clash,
          method: methodNames.get(clash),
        });
      }
      delete n.id_;
    }
    for (const m of [...findings.mismatchedLocators, ...findings.partlyTaggedLocators]) {
      const owner = g.nodes.get(m.lid)?.owners?.[0];
      m.id = owner ? `${owner}.${m.field}` : m.field;
    }
    // One `// EI#` tag on two locators of the app: two branches each took the next number.
    // `EI7`, `EI#7`, `EI07` and `EI7,` are one tag; `EI7.1` and `EI7.2` are two. Reported at
    // the later locator in file order. A locator whose platforms carry different tags
    // (`locator-ei-mismatch`) is checked under each of them.
    const firstByTag = new Map();
    for (const n of [...locNodes].sort((a, b) =>
      a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1,
    )) {
      for (const tag of n.tags ?? (n.tag ? [n.tag] : [])) {
        const key = tag
          .replace(/[,;:]+$/, "")
          .replace(/^EI#?0*(?=\d)/i, "EI")
          .toUpperCase();
        const first = firstByTag.get(key);
        if (!first) firstByTag.set(key, n);
        else if (first !== n)
          findings.duplicateLocatorTags.push({
            app: A,
            file: n.file,
            line: n.line,
            spans: n.spans,
            id: n.label.replace(/ · .*$/, ""),
            tag,
            first,
          });
      }
    }
    // Two Page Objects one name names (a class name, or a file name `Page.member` accepts) make
    // `Page.member` ambiguous: reported by --check-conventions (`page-object-name`).
    const pageNames = new Map();
    for (const cls of poClasses.keys()) {
      const file = path.resolve(cls.getSourceFile().fileName);
      for (const nm of [cls.name?.text, fileOwner(file)].filter(Boolean)) {
        if (!pageNames.has(nm)) pageNames.set(nm, new Map());
        pageNames.get(nm).set(file, lineOf(cls.getSourceFile(), cls));
      }
    }
    for (const [nm, files] of pageNames) {
      if (files.size < 2) continue;
      const [[, firstLine], ...rest] = [...files];
      const [firstFile] = files.keys();
      for (const [file, line] of rest) {
        findings.duplicatePageObjects.push({
          app: A,
          file,
          line,
          name: nm,
          first: firstFile,
          firstLine,
        });
      }
    }
    // ── uses: every identifier, credited to its unit (or to the module when outside one) ──
    const uses = [];
    /** file → app files it re-exports or imports for side effects. */
    const fileDeps = new Map();
    for (const file of app.files) {
      const sf = program.getSourceFile(file);
      const record = (n, unit) => {
        let s = symbolAt(n);
        if (!s || s.declarations?.some((d) => d.name === n)) return; // a declaration's own name
        const importFiles = new Set();
        if (s.flags & ts.SymbolFlags.Alias) {
          const imp = s.declarations?.[0] && ancestor(s.declarations[0], ts.isImportDeclaration);
          if (imp && ts.isStringLiteral(imp.moduleSpecifier)) {
            importFiles.add(resolve(imp.moduleSpecifier.text, imp.getSourceFile().fileName));
          }
          s = aliased(s);
          // The file that declares it is loaded too, however many files pass it on (a plain
          // `import { x } from "./b"; export { x }` names no module in its export).
          const declFile = s?.declarations?.[0]?.getSourceFile().fileName;
          if (declFile) importFiles.add(path.resolve(declFile));
        }
        let targets = [];
        const d = s?.declarations?.find((x) => declId.has(x));
        if (d) {
          targets = [{ id: declId.get(d) }];
          // `UICommands.genericFill`: the member is the item, not the class it is read from.
          const p = n.parent;
          if (
            ts.isPropertyAccessExpression(p) &&
            p.expression === n &&
            g.nodes.get(targets[0].id).kind === "wc"
          ) {
            const member = declOf(p.name);
            if (member && g.nodes.get(declId.get(member)).kind === "wc") targets = [];
          }
        } else {
          // A value exported by another utilities/ module (e.g. the resolver shim's
          // destructured `getUserCredential`).
          const decl = s?.declarations?.[0];
          const from = decl?.getSourceFile().fileName;
          if (decl && isUtil(from) && path.resolve(from) !== file && exportedStatement(decl)) {
            targets = [{ sym: path.resolve(from), name: s.name }];
          } else if (decl) {
            // A closure a web-common function returns, used in this code
            // (`const { check } = makeChecks(); check()`, `mk().aa()`).
            targets = closuresOf(decl).map((id) => ({ id }));
          }
        }
        const files = [...importFiles].filter((f) => isApp(f) && f !== file);
        if (targets.length || files.length) uses.push({ file, unit, targets, importFiles: files });
      };
      const visit = (n, unit) => {
        if (units.has(n)) unit = units.get(n);
        // `import("./x")` / `require("./x")` runs x's top-level code where it is called.
        if (
          ts.isCallExpression(n) &&
          (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(n.expression) && n.expression.text === "require")) &&
          ts.isStringLiteralLike(n.arguments[0] ?? n) &&
          unit !== SKIP
        ) {
          const dep = resolve(n.arguments[0].text, file);
          if (isApp(dep) && dep !== file) {
            uses.push({ file, unit: unit ?? null, targets: [], importFiles: [dep] });
          }
        }
        // `export … from "./x"` (a barrel) and a side-effect `import "./x"` (e.g. a shared
        // hook file) run x's top-level code for this file: a file-level dependency.
        const spec = n.moduleSpecifier;
        const reexport = ts.isExportDeclaration(n) && spec;
        const sideEffect = ts.isImportDeclaration(n) && !n.importClause;
        if ((reexport || sideEffect) && ts.isStringLiteral(spec)) {
          const dep = resolve(spec.text, file);
          if (isApp(dep) && dep !== file) {
            if (!fileDeps.has(file)) fileDeps.set(file, new Set());
            fileDeps.get(file).add(dep);
          }
        }
        if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
        if (ts.isIdentifier(n) && unit !== SKIP && !inTypePosition(n)) record(n, unit ?? null);
        ts.forEachChild(n, (c) => visit(c, unit));
      };
      visit(sf, undefined);
    }

    // A module node: a file whose code outside any unit uses a mapped item or a utilities/
    // module — all of a utilities/ shim, and in a PO / BF / spec file the hooks
    // (`test.beforeEach`), local helpers and constructor code. It feeds every unit in its file
    // and everything importing from it. Importing from another module node counts too, so it
    // is computed to a fixed point. Crediting a whole file errs towards running more tests,
    // never fewer.
    const mods = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const u of uses) {
        if (u.unit !== null || mods.has(u.file)) continue;
        if (u.targets.length || u.importFiles.some((f) => isUtil(f) || mods.has(f))) {
          mods.add(u.file);
          grew = true;
        }
      }
      for (const [f, deps] of fileDeps) {
        if (!mods.has(f) && [...deps].some((d) => mods.has(d))) {
          mods.add(f);
          grew = true;
        }
      }
    }
    const modId = (f) =>
      g.add(`${A}:mod:${rel(app.dir, f)}`, {
        kind: "mod",
        name: path.basename(f),
        label: path.basename(f),
        sub: isUtil(f) ? "app wiring module" : "code outside a test / method / BF (hooks, helpers)",
        where: rel(app.dir, f),
        app: A,
        file: f,
        line: 1,
      });
    const symId = (f, name) =>
      g.add(`${A}:sym:${rel(app.dir, f)}:${name}`, {
        kind: "sym",
        name,
        label: name,
        sub: `exported by ${path.basename(f)}`,
        where: rel(app.dir, f),
        app: A,
        file: f,
        line: 1,
      });

    for (const f of mods) {
      const mid = modId(f);
      const sf = program.getSourceFile(f);
      // A utilities/ shim's exports are wiring items of their own; a PO / BF / spec file's are not.
      for (const stmt of isUtil(f) ? sf.statements : []) {
        if (!exportedStatement(stmt)) continue;
        for (const name of exportedNames(stmt)) g.link(mid, symId(f, name), "source");
        // `export const { a, b } = webCommonFactory(…)`: each name is the factory's same-named
        // closure, and only the code importing that name depends on it.
        if (!ts.isVariableStatement(stmt)) continue;
        for (const d of stmt.declarationList.declarations) {
          if (!ts.isObjectBindingPattern(d.name)) continue;
          for (const e of d.name.elements) {
            if (!ts.isIdentifier(e.name)) continue;
            for (const c of closuresOf(e)) g.link(c, symId(f, e.name.text), "link");
          }
        }
      }
      // Module-level code of a PO / BF / spec file runs for every unit in that file.
      if (!isUtil(f)) for (const uid of unitsByFile.get(f) ?? []) g.link(mid, uid, "source");
      // A barrel or side-effect import passes on the top-level code of what it loads.
      for (const d of fileDeps.get(f) ?? []) if (mods.has(d)) g.link(modId(d), mid, "source");
    }

    for (const u of uses) {
      const consumer = u.unit ?? (mods.has(u.file) ? modId(u.file) : null);
      if (!consumer) continue;
      for (const t of u.targets) {
        if (t.sym) {
          g.link(symId(t.sym, t.name), consumer, "source");
          continue;
        }
        const from = g.nodes.get(t.id);
        const kind =
          from.kind === "wc"
            ? "link"
            : from.kind === "bf" && g.nodes.get(consumer).kind === "test"
              ? "source"
              : "call";
        g.link(t.id, consumer, kind);
      }
      for (const f of u.importFiles) if (mods.has(f)) g.link(modId(f), consumer, "source");
    }
    appResults.push({ app, testsHere });
  }
  return { graph: g, declId, apps: appResults, findings };
}

const PLATFORMS = new Set(["android", "ios"]);

const unwrapValue = (e) => {
  while (
    e &&
    (ts.isParenthesizedExpression(e) ||
      ts.isAsExpression(e) ||
      ts.isSatisfiesExpression(e) ||
      ts.isNonNullExpression(e))
  ) {
    e = e.expression;
  }
  return e;
};

/** A property's name as text, or null for a computed one. */
const propName = (n) =>
  ts.isIdentifier(n) || ts.isStringLiteralLike(n) || ts.isNumericLiteral(n) ? n.text : null;

/** A selector value: a string, a template, or strings joined with `+`. */
function isSelector(e) {
  e = unwrapValue(e);
  return (
    !!e &&
    (ts.isStringLiteralLike(e) ||
      ts.isTemplateExpression(e) ||
      (ts.isBinaryExpression(e) &&
        e.operatorToken.kind === ts.SyntaxKind.PlusToken &&
        isSelector(e.left) &&
        isSelector(e.right)))
  );
}

/**
 * The property blocks of a locator table: `{ android: {…}, ios: {…} }` (platform-keyed) or one
 * flat block, as `{ platform, props }[]` with `platformKeyed` set; null when the object is not
 * a table (a mixed object, or no properties).
 */
function selectorBlocks(obj) {
  const props = obj.properties;
  if (!props.length || !props.every(ts.isPropertyAssignment)) return null;
  const names = props.map((p) => propName(p.name)?.toLowerCase());
  const nested = props.map((p) => unwrapValue(p.initializer));
  if (names.every((n) => PLATFORMS.has(n)) && nested.every(ts.isObjectLiteralExpression)) {
    const blocks = props.map((p, i) => ({
      platform: names[i],
      props: nested[i].properties.filter(ts.isPropertyAssignment),
    }));
    blocks.platformKeyed = true;
    return blocks;
  }
  if (!props.every((p) => isSelector(p.initializer))) return null;
  const blocks = [{ platform: "", props: [...props] }];
  blocks.platformKeyed = false;
  return blocks;
}

/** The comment after a property (and its comma) without its marker, e.g. `EI#1`; else "". */
function trailingNote(sf, node) {
  let pos = node.end;
  while (sf.text[pos] === " " || sf.text[pos] === "\t") pos++;
  if (sf.text[pos] === ",") pos++;
  const c = ts.getTrailingCommentRanges(sf.text, pos)?.[0];
  return c
    ? sf.text
        .slice(c.pos, c.end)
        .replace(/^\/\/\s*|^\/\*\s*|\s*\*\/$/g, "")
        .trim()
    : "";
}

const clip = (s) => (s.length > 70 ? `${s.slice(0, 67)}…` : s);

/** `it(…)` / `test(…)`, with `.only` / `.skip` / `.fixme` / `.fail`: a title string and a body function. */
function isTestCall(call) {
  const e = call.expression;
  const isRunner = (x) => ts.isIdentifier(x) && (x.text === "it" || x.text === "test");
  const named =
    isRunner(e) ||
    (ts.isPropertyAccessExpression(e) &&
      isRunner(e.expression) &&
      ["only", "skip", "fixme", "fail"].includes(e.name.text));
  const args = call.arguments;
  return (
    named && args.length >= 2 && ts.isStringLiteralLike(args[0]) && isFn(args[args.length - 1])
  );
}

/**
 * `$("…")` / `$$("…")` (also `driver.$`, `browser.$`) with a literal selector: a locator built
 * inside a method or getter, not a named one. A template with substitutions is the master
 * prompt's allowed dynamic locator and is not reported.
 */
function isInlineLocator(call) {
  const e = call.expression;
  const dollar =
    (ts.isIdentifier(e) && (e.text === "$" || e.text === "$$")) ||
    (ts.isPropertyAccessExpression(e) && (e.name.text === "$" || e.name.text === "$$"));
  const arg = call.arguments[0];
  return dollar && !!arg && ts.isStringLiteralLike(arg);
}

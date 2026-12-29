// The impact map's code graph, per app, part 1 of 2: locator tables, Page Object classes and
// their methods, Business Functions and spec tests as units, and locator → PO method edges.
// Called by graph.mjs (buildCodeGraph); moved out of it for its size (IGS review AR-165,
// AR165-029), the code unchanged.
import path from "node:path";

import ts from "typescript";

import {
  lineOf,
  endLineOf,
  isFn,
  PLATFORMS,
  unwrapValue,
  propName,
  isSelector,
  selectorBlocks,
  trailingNote,
  clip,
  isTestCall,
  isInlineLocator,
} from "./graph-ast.mjs";
import { testIdOf } from "./ids.mjs";
import { rel } from "./sources.mjs";

/**
 * Part 1 for one app: locator tables, Page Object classes, units and locator edges.
 * @param {object} ctx - buildCodeGraph's state for this app (graph.mjs)
 * @returns {{ tablesByDecl: Map, baseClassOf: Function }} what part 2 reads
 */
export function mapPageObjects(ctx) {
  const {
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
  } = ctx;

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
                (x) => `${x.platform ? `${x.platform}: ` : ""}${clip(x.p.initializer.getText(sf))}`,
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
        if (ts.isPropertyDeclaration(mem) && ts.isIdentifier(mem.name) && mem.name.text === name) {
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

  return { tablesByDecl, baseClassOf };
}

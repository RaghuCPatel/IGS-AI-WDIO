// The impact map's code graph, per app, part 2 of 2: `Page.member` names, the convention
// findings (one ID on two items, EI# tags, Page Object names), every use credited to its unit,
// and module nodes. Called by graph.mjs (buildCodeGraph) after part 1 (graph-pageobjects.mjs);
// moved out of it for its size (IGS review AR-165, AR165-029), the code unchanged.
import path from "node:path";

import ts from "typescript";

import {
  lineOf,
  inTypePosition,
  ancestor,
  exportedStatement,
  exportedNames,
  propName,
} from "./graph-ast.mjs";
import { rel } from "./sources.mjs";

/**
 * Part 2 for one app: names, findings, uses and module nodes.
 * @param {object} ctx - buildCodeGraph's state for this app (graph.mjs)
 */
export function mapNamesAndUses(ctx) {
  const {
    program,
    resolve,
    g,
    declId,
    findings,
    symbolAt,
    aliased,
    declOf,
    closuresOf,
    SKIP,
    app,
    A,
    units,
    unitsByFile,
    isUtil,
    isApp,
    poClasses,
    tablesByDecl,
    baseClassOf,
  } = ctx;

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
}

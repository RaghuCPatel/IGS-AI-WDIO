#!/usr/bin/env node
// Scenario data, checked on the PR (IGS review AR-165, AR165-009): a field a test requires must be
// in its scenario's data, so a gap fails here, not on a device halfway through the test.
//
//   node scripts/check-scenario-data.mjs   (npm run check:scenario-data, a PR check)
//
// For each `it(...)` in apps/**/test/specs/**/*.spec.ts that loads a scenario
// (`const scenario = await loadScenario("<ID>")`), it collects the fields the test requires:
//   - need(<scenario>.a.b, …)          → a.b must be present (not undefined)
//   - needExpect(<scenario>, "k")      → expect.k must be present and not null
// in the test body and in the spec's own helper functions the scenario is passed to (followed through
// any depth), through aliases (`const e = scenario.expect`, `const { expect: e } = scenario`). Then
// it reads the scenario from the spec's data file (`import scenarioData from "….json"`) and fails on
// each field that is missing. A value read in another way (a loop, an index) is not seen: this check
// covers what `need` and `needExpect` require, which is where a missing field stops a test today.
//
// Repo-owned on purpose: the audit/ gate is a kit file shared by every app repo (sync-kit).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const specs = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "--", "apps"],
  { cwd: root, encoding: "utf8" },
)
  .split("\n")
  .filter((f) => /\/test\/specs\/.*\.spec\.ts$/.test(f));

const problems = [];
let checkedTests = 0;
let checkedFields = 0;
let conditionalFields = 0;

/** `a.b?.c` from `root` → ["a","b","c"] (relative to the identifier it starts at), else null. */
function chain(node) {
  const parts = [];
  let n = node;
  while (
    ts.isPropertyAccessExpression(n) ||
    ts.isNonNullExpression(n) ||
    ts.isParenthesizedExpression(n)
  ) {
    if (ts.isPropertyAccessExpression(n)) parts.unshift(n.name.text);
    n = n.expression;
  }
  return ts.isIdentifier(n) ? { base: n.text, parts } : null;
}

/**
 * What a function body requires of the values its tracked names hold.
 * @param body - the function body (or a test's callback body)
 * @param tracked - name → path from the scenario root (["expect"], or [] for the scenario itself)
 * @param helpers - the spec's own functions, by name → { params, body }
 * @param seen - helpers already being followed (no infinite recursion)
 * @returns [{ path: string[], kind: "need" | "needExpect", node }]
 */
function requirements(body, tracked, helpers, seen = new Set()) {
  const names = new Map(tracked);
  const out = [];
  const resolve = (expr) => {
    const c = chain(expr);
    if (!c || !names.has(c.base)) return null;
    return [...names.get(c.base), ...c.parts];
  };
  // Only what every run of the test reaches is checked: a requirement inside an if / else, a
  // conditional expression, a loop, a catch or the right side of && / || / ??, or after an early
  // `return` in an if, is conditional (e.g. the left-eye part after `if (eye === "right") return`).
  let conditional = 0;
  const branches = (node) => {
    if (ts.isIfStatement(node)) return [node.thenStatement, node.elseStatement].filter(Boolean);
    if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse];
    if (ts.isIterationStatement(node, false)) return [node.statement];
    if (ts.isCatchClause(node)) return [node.block];
    if (ts.isCaseClause(node) || ts.isDefaultClause(node)) return [...node.statements];
    if (
      ts.isBinaryExpression(node) &&
      [
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
      ].includes(node.operatorToken.kind)
    )
      return [node.right];
    return [];
  };
  const returnsEarly = (stmt) => {
    if (!ts.isIfStatement(stmt)) return false;
    let found = false;
    const look = (n) => {
      if (ts.isFunctionLike(n)) return; // a return inside a nested function does not count
      if (ts.isReturnStatement(n) || ts.isThrowStatement(n)) found = true;
      else ts.forEachChild(n, look);
    };
    look(stmt);
    return found;
  };
  const visit = (node) => {
    const cond = branches(node);
    if (cond.length) {
      // the condition itself always runs; its branches only sometimes
      ts.forEachChild(node, (child) => {
        if (cond.includes(child)) {
          conditional++;
          visit(child);
          conditional--;
        } else visit(child);
      });
      return;
    }
    if (ts.isBlock(node) || ts.isSourceFile(node)) {
      let after = false;
      for (const st of node.statements) {
        if (after) conditional++;
        visit(st);
        if (after) conditional--;
        if (!after && returnsEarly(st)) after = true;
      }
      return;
    }
    visitOne(node);
    ts.forEachChild(node, visit);
  };
  const visitOne = (node) => {
    // aliases: const e = scenario.expect;  const { expect: e, participantId: id } = scenario;
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const init = ts.isAwaitExpression(node.initializer) ? null : node.initializer;
      const from = init ? resolve(init) : null;
      if (from && ts.isIdentifier(node.name)) names.set(node.name.text, from);
      if (from && ts.isObjectBindingPattern(node.name)) {
        for (const el of node.name.elements) {
          if (!ts.isIdentifier(el.name)) continue;
          const key =
            el.propertyName && ts.isIdentifier(el.propertyName)
              ? el.propertyName.text
              : el.name.text;
          names.set(el.name.text, [...from, key]);
        }
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fn = node.expression.text;
      const [a0, a1] = node.arguments;
      const sometimes = conditional > 0;
      if (fn === "need" && a0) {
        const p = resolve(a0);
        if (p && p.length) out.push({ path: p, kind: "need", node, sometimes });
      } else if (fn === "needExpect" && a0 && a1 && ts.isStringLiteralLike(a1)) {
        const p = resolve(a0);
        if (p) out.push({ path: [...p, "expect", a1.text], kind: "needExpect", node, sometimes });
      } else if (helpers.has(fn) && !seen.has(fn)) {
        // a helper the scenario (or a part of it) is passed to: follow it with that parameter tracked
        const h = helpers.get(fn);
        const passed = new Map();
        node.arguments.forEach((arg, i) => {
          const p = resolve(arg);
          const param = h.params[i];
          if (p && param) passed.set(param, p);
        });
        if (passed.size) {
          const inner = requirements(h.body, passed, helpers, new Set([...seen, fn]));
          // a helper called from a conditional spot makes everything it requires conditional
          for (const r of inner)
            out.push({ ...r, sometimes: r.sometimes || sometimes, via: [fn, ...(r.via ?? [])] });
        }
      }
    }
  };
  visit(body);
  return out;
}

for (const file of specs) {
  const abs = path.join(root, file);
  const text = fs.readFileSync(abs, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  // The data file: `import scenarioData from "….json"`.
  let dataPath = null;
  let dataName = null;
  for (const st of sf.statements) {
    if (
      ts.isImportDeclaration(st) &&
      st.importClause?.name &&
      /\.json$/.test(st.moduleSpecifier.text)
    ) {
      dataName = st.importClause.name.text;
      dataPath = path.resolve(path.dirname(abs), st.moduleSpecifier.text);
    }
  }
  if (!dataPath) continue;
  const scenarios = JSON.parse(fs.readFileSync(dataPath, "utf8")).scenarios ?? [];
  const byId = new Map(scenarios.map((s) => [s.id, s]));

  // The spec's own functions: `function f(a, b) {…}` and `const f = (a, b) => …`, at any depth.
  const helpers = new Map();
  const collect = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      helpers.set(node.name.text, {
        params: node.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : null)),
        body: node.body,
      });
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      const f = node.initializer;
      helpers.set(node.name.text, {
        params: f.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : null)),
        body: f.body,
      });
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);

  // Each test: it("…", async () => { const <v> = await loadScenario("<ID>"); … })
  const tests = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "it"
    ) {
      const fn = node.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
      if (fn?.body) {
        const loads = [];
        const findLoads = (n) => {
          if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
            const call = ts.isAwaitExpression(n.initializer)
              ? n.initializer.expression
              : n.initializer;
            if (
              ts.isCallExpression(call) &&
              ts.isIdentifier(call.expression) &&
              call.expression.text === "loadScenario" &&
              call.arguments[0] &&
              ts.isStringLiteralLike(call.arguments[0])
            ) {
              loads.push({ name: n.name.text, id: call.arguments[0].text });
            }
          }
          ts.forEachChild(n, findLoads);
        };
        findLoads(fn.body);
        for (const { name, id } of loads) {
          checkedTests++;
          const where = `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
          const scenario = byId.get(id);
          if (!scenario) {
            problems.push(
              `${where}: ${id} is not in ${path.relative(root, dataPath).split(path.sep).join("/")} (${dataName})`,
            );
            continue;
          }
          // Unconditional first, so a field required both ways is checked.
          const reqs = requirements(fn.body, new Map([[name, []]]), helpers).sort(
            (a, b) => Number(a.sometimes) - Number(b.sometimes),
          );
          const seenPaths = new Set();
          for (const r of reqs) {
            const key = `${r.kind}:${r.path.join(".")}`;
            if (seenPaths.has(key)) continue;
            seenPaths.add(key);
            if (r.sometimes) {
              conditionalFields++;
              continue;
            }
            checkedFields++;
            let v = scenario;
            for (const part of r.path) v = v == null ? undefined : v[part];
            const missing = r.kind === "need" ? v === undefined : v == null;
            if (missing) {
              const line = sf.getLineAndCharacterOfPosition(r.node.getStart(sf)).line + 1;
              const via = r.via?.length ? ` (through ${r.via.join(" → ")})` : "";
              problems.push(
                `${where}: ${id} needs ${r.path.join(".")} (${r.kind}, line ${line}${via}); ${path.relative(root, dataPath).split(path.sep).join("/")} has none`,
              );
            }
          }
        }
      }
    }
    ts.forEachChild(node, tests);
  };
  tests(sf);
}

if (problems.length) {
  process.stderr.write("❌ Scenario data is missing what a test requires (need / needExpect):\n");
  for (const p of problems) process.stderr.write(`   ${p}\n`);
  process.exit(1);
}
process.stdout.write(
  `✅ check-scenario-data: ${checkedTests} tests, ${checkedFields} required fields, every one in its scenario data (${conditionalFields} more required only on some paths, not checked)\n`,
);

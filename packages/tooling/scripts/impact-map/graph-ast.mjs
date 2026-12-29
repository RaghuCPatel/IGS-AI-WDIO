// Small TypeScript-AST helpers the impact map's code graph uses (graph.mjs and its parts):
// positions, declarations and exports, locator tables and selectors, test() calls. Moved out of
// graph.mjs for its size (IGS review AR-165, AR165-029); unchanged.
import ts from "typescript";

export const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
export const endLineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
export const isFn = (n) => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
export const hasExport = (n) =>
  !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

/** Name and label of a declaration the map shows as a web-common item, or null. */
export function wcDeclaration(node) {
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
export function isReturnedValue(n) {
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
export function inTypePosition(n) {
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

export const isInside = (inner, outer) => {
  for (let p = inner.parent; p; p = p.parent) if (p === outer) return true;
  return false;
};

export const ancestor = (n, test) => {
  for (let p = n; p; p = p.parent) if (test(p)) return p;
  return null;
};

/** The top-level exported statement a declaration belongs to, or null. */
export function exportedStatement(decl) {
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
export function exportedNames(stmt) {
  if (!ts.isVariableStatement(stmt)) return stmt.name ? [stmt.name.text] : [];
  const out = [];
  const walk = (b) => {
    if (ts.isIdentifier(b)) out.push(b.text);
    else for (const e of b.elements) if (!ts.isOmittedExpression(e)) walk(e.name);
  };
  for (const d of stmt.declarationList.declarations) walk(d.name);
  return out;
}

export const PLATFORMS = new Set(["android", "ios"]);

export const unwrapValue = (e) => {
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
export const propName = (n) =>
  ts.isIdentifier(n) || ts.isStringLiteralLike(n) || ts.isNumericLiteral(n) ? n.text : null;

/** A selector value: a string, a template, or strings joined with `+`. */
export function isSelector(e) {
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
export function selectorBlocks(obj) {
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
export function trailingNote(sf, node) {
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

export const clip = (s) => (s.length > 70 ? `${s.slice(0, 67)}…` : s);

/** `it(…)` / `test(…)`, with `.only` / `.skip` / `.fixme` / `.fail`: a title string and a body function. */
export function isTestCall(call) {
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
export function isInlineLocator(call) {
  const e = call.expression;
  const dollar =
    (ts.isIdentifier(e) && (e.text === "$" || e.text === "$$")) ||
    (ts.isPropertyAccessExpression(e) && (e.name.text === "$" || e.name.text === "$$"));
  const arg = call.arguments[0];
  return dollar && !!arg && ts.isStringLiteralLike(arg);
}

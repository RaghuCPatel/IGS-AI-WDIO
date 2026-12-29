/**
 * The resolver's module-level helpers: whether an "@" in JSON text follows a word character, the
 * error that names unresolved tokens, and normalising emails. Internal (bundled into the
 * resolveTestData entry). Moved out of resolveTestData.ts for its size (IGS review AR-165,
 * AR165-029), unchanged; the same in web-common and mobile-common.
 */

/**
 * Whether the "@" at `at` in a JSON string follows a word character of the original text. A JSON
 * escape (`\n`, `\u001b`) ends in a word character but stands for a control character, so an
 * "@" after one is still a standalone token.
 */
export function precededByWordChar(json: string, at: number): boolean {
  const prev = json.charAt(at - 1);
  if (!/\w/.test(prev)) return false;
  let start = -1;
  if (at >= 6 && /^\\u[0-9a-fA-F]{4}$/.test(json.slice(at - 6, at))) start = at - 6;
  else if (/[bfnrt]/.test(prev)) start = at - 2;
  if (start < 0 || json.charAt(start) !== "\\") return true;
  let slashes = 0;
  for (let i = start; i >= 0 && json.charAt(i) === "\\"; i--) slashes++;
  // An odd run of backslashes opens an escape; an even one is escaped backslashes.
  return slashes % 2 === 0;
}

/**
 * Names every unresolved token. One that ends in "." gets its own sentence: the catalog may well
 * define the path, and it is the dot that stopped it resolving.
 */
export function unresolvedError(tokens: string[]): Error {
  const dotted = tokens.filter((token) => token.endsWith("."));
  const undefinedTokens = tokens.filter((token) => !token.endsWith("."));
  const parts: string[] = [];
  if (undefinedTokens.length > 0) {
    parts.push(
      `Test data references ${undefinedTokens.join(", ")}, which the catalog doesn't define. ` +
        `Fix the token, or add the entry to the catalog first.`,
    );
  }
  if (dotted.length > 0) {
    parts.push(
      `Test data references ${dotted.join(", ")}, which didn't resolve: a "." straight after a ` +
        `token is read as part of it. Reword so the token isn't followed by one, then check the ` +
        `path exists in the catalog.`,
    );
  }
  return new Error(parts.join(" "));
}

/**
 * Recursively normalizes any field named "email" to lowercase.
 * Apps normalize emails on save, so test data must match.
 */
export function normalizeEmails(obj: unknown): void {
  if (obj === null || obj === undefined || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    for (const item of obj) normalizeEmails(item);
    return;
  }
  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === "email" && typeof record[key] === "string") {
      record[key] = (record[key] as string).toLowerCase();
    } else if (typeof record[key] === "object") {
      normalizeEmails(record[key]);
    }
  }
}

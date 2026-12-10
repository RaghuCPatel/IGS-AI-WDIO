/**
 * Where a UI command or an assertion was called from, for the failure report. Not a public entry
 * point.
 *
 * An error thrown inside an Allure step loses the caller's frames, so UICommands and the asserts
 * read the call chain when they start and attach it ("Called from") if they fail.
 * `igs-analyze-run` reads that attachment to name the Page Object, Business Function and test
 * line of the failure.
 */
import { fileURLToPath } from "node:url";

/** `file:///C:/x/y.ts:3:5` → `C:/x/y.ts:3:5` (ESM stacks show file URLs). */
const plainPath = (frame: string): string =>
  frame.replace(/file:\/\/\/?[^\s():]+(?::[^\s():]+)?/g, (url) => {
    try {
      return fileURLToPath(url).replace(/\\/g, "/");
    } catch {
      return url;
    }
  });

/** The file this code runs from (the package's bundle), read from the first stack frame at load. */
const OWN_FILE = (() => {
  const frame = plainPath((new Error().stack ?? "").split("\n")[1] ?? "");
  return (
    /\(?((?:[A-Za-z]:)?[^():]+):\d+:\d+\)?\s*$/.exec(frame.replace(/^\s*at /, ""))?.[1] ?? null
  );
})();

/**
 * The call chain into the caller of this function, innermost first: one `fn (file:line:col)` per
 * line, without node_modules, Node internals and this package's own code.
 */
export function callerFrames(max = 6): string[] {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 40;
  const stack = new Error().stack ?? "";
  Error.stackTraceLimit = limit;
  return stack
    .split("\n")
    .slice(1)
    .map((l) => plainPath(l.trim()))
    .filter((l) => l.startsWith("at "))
    .filter((l) => !/node_modules|\(node:|\bnode:internal|\(internal\//.test(l))
    .filter((l) => !(OWN_FILE && l.includes(OWN_FILE)))
    .slice(0, max)
    .map((l) => l.replace(/^at /, ""));
}

// Run analyzer: which Business Function produced an asserted value, and the assertion's parts.
// Part of igs-analyze-run (scripts/analyze-run.mjs); moved out of it for its size (IGS
// review AR-165, AR165-029), the code unchanged.
import fs from "node:fs";
import path from "node:path";

import { stripAnsi, firstLine } from "./run-errors.mjs";

// ── value tracing: which Business Function produced an asserted value ──────────────────────
// Reads the test source at the failing assertion's line (from its "Called from" attachment):
// the asserted expression (`out.pathAfterBack`) → the nearest `const out = await executeX(…)`
// above it, following a helper's parameter out to the line that called the helper. It never
// crosses a test(…) or function boundary upward, so a same-named variable elsewhere can't match.
export const sourceCache = new Map();
export function sourceLines(frame) {
  for (const file of [frame.abs, path.resolve(frame.file)]) {
    if (!file) continue;
    if (!sourceCache.has(file)) {
      try {
        sourceCache.set(file, fs.readFileSync(file, "utf8").split(/\r?\n/));
      } catch {
        sourceCache.set(file, null);
      }
    }
    if (sourceCache.get(file)) return sourceCache.get(file);
  }
  return null;
}

/** Split argument or parameter text at top-level commas. */
export function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (const ch of text) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** The call at a stack frame: its callee and argument texts (the call may span lines). */
export function callAt(frame) {
  const lines = sourceLines(frame);
  if (!lines || !lines[frame.line - 1]) return null;
  const text = lines.slice(frame.line - 1, frame.line + 30).join("\n");
  const start = Math.max(0, (frame.col || 1) - 1);
  const open = text.indexOf("(", start);
  if (open < 0) return null;
  const callee = /([A-Za-z_$][\w$.]*)\s*$/.exec(text.slice(0, open))?.[1] ?? null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth === 0) {
      return { callee, args: splitTopLevel(text.slice(open + 1, i)) };
    }
  }
  return null;
}

export const paramNames = (paramText) =>
  splitTopLevel(paramText).map((p) => /^\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(p)?.[1] ?? null);

/**
 * A manual-step call: `step(` from `@wdio/allure-reporter` (also `allureReporter.step(` or
 * Playwright's `test.step(`), not a name that merely ends in "step" (`assertStep(`).
 */
export const STEP_CALL = /(?<![\w$])(?:[A-Za-z_$][\w$]*\.)?step\(/;

/**
 * The last `return <expr>` inside the step call that starts on line `n` (1-based), with its line
 * — or null. The call's end is found by matching parentheses, outside string literals.
 */
export function stepReturn(lines, n) {
  let depth = 0;
  let quote = null;
  let started = false;
  let found = null;
  for (let k = n; k <= lines.length; k++) {
    const line = lines[k - 1];
    const call = k === n ? STEP_CALL.exec(line) : null;
    const from = call ? call.index + call[0].length - 1 : 0;
    const ret = /\breturn\s+(.+?);?\s*$/.exec(line);
    if (started && ret) found = { expr: ret[1].trim(), line: k };
    for (let c = from; c < line.length; c++) {
      const ch = line[c];
      if (quote) {
        if (ch === quote && line[c - 1] !== "\\") quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if (ch === "(") (depth++, (started = true));
      else if (ch === ")" && --depth === 0 && started) return found;
    }
  }
  return null;
}

/**
 * Where `expr`, used at `frames[i]`, came from. Returns the Business Function and field when a
 * `const x = await execute…(…)` (or a destructured one) produced it, else just the expression.
 */
export function traceValue(expr, frames, i, via = []) {
  const frame = frames[i];
  const lines = frame && sourceLines(frame);
  const root = /^(?:await\s+)?([A-Za-z_$][\w$]*)/.exec(expr ?? "")?.[1];
  const result = {
    expression: expr ?? null,
    businessFunction: null,
    field: null,
    assignedAt: null,
    via,
  };
  if (!lines || !root || via.length > 3) return result;
  const rest = expr.slice(expr.indexOf(root) + root.length);
  const field = /^\??\.([A-Za-z_$][\w$]*)/.exec(rest)?.[1] ?? null;
  const at = (n) => `${frame.file}:${n}`;
  for (let n = frame.line - 1; n >= 1; n--) {
    const raw = lines[n - 1];
    // Prettier breaks a long assignment after `=` (`const result =` / `await step(…`), so a
    // declaration that ends with `=` is read together with the next line.
    const line = /=\s*$/.test(raw) && lines[n] !== undefined ? `${raw} ${lines[n].trim()}` : raw;
    // `const x = await step("Steps 1–2 — …", async () => { …; return out; })`: follow the step's
    // last `return` and trace that value from its line.
    if (
      new RegExp(`\\b(?:const|let|var)\\s+${root}\\b[^=]*=\\s*await\\s+${STEP_CALL.source}`).test(
        line,
      )
    ) {
      const ret = stepReturn(lines, STEP_CALL.test(raw) ? n : n + 1);
      if (!ret) return result;
      const stepVia = [...via, `step (${at(n)})`];
      // `return await executeX(…)`: the step's value is the Business Function's result itself.
      const direct = /^await\s+(execute[\w$]*)\s*\(/.exec(ret.expr);
      if (direct) {
        return {
          ...result,
          businessFunction: direct[1],
          field,
          assignedAt: at(ret.line),
          via: stepVia,
        };
      }
      const inner = [...frames];
      inner[i] = { ...frame, line: ret.line + 1 };
      return traceValue(`${ret.expr}${rest}`, inner, i, stepVia);
    }
    const assigned = new RegExp(
      `\\b(?:const|let|var)\\s+${root}\\b[^=]*=\\s*await\\s+(execute[\\w$]*)\\s*\\(`,
    ).exec(line);
    if (assigned) return { ...result, businessFunction: assigned[1], field, assignedAt: at(n) };
    const destructured =
      /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*await\s+(execute[\w$]*)\s*\(/.exec(line);
    if (destructured) {
      for (const part of splitTopLevel(destructured[1])) {
        const [key, alias] = part.split(":").map((s) => s.trim());
        if ((alias ?? key) === root) {
          return { ...result, businessFunction: destructured[2], field: key, assignedAt: at(n) };
        }
      }
    }
    // A function header: if the value is one of its parameters, follow it to the caller's line.
    const header =
      /\bfunction\s*[\w$]*\s*\(([^)]*)\)/.exec(line) ??
      /(?:^|[=(,:]\s*)(?:async\s*)?\(([^()]*)\)\s*(?::[^=]+)?=>/.exec(line);
    if (header) {
      const k = paramNames(header[1]).indexOf(root);
      if (k >= 0) {
        const outer = callAt(frames[i + 1] ?? {});
        if (!outer || outer.args[k] === undefined) return result;
        const name = /function\s+([\w$]+)/.exec(line)?.[1] ?? frame.fn ?? "helper";
        return traceValue(`${outer.args[k]}${rest}`, frames, i + 1, [...via, `${name} (${at(n)})`]);
      }
    }
    // Leaving a named function or a test (mocha `it(…)`) without finding it: stop. A step(…) is
    // not a boundary: a value read before a step is asserted inside it.
    if (
      /^\s*(?:export\s+)?(?:async\s+)?function\b/.test(line) ||
      /\b(?:it|test)(?!\.step\b)(?:\.\w+)?\s*\(/.test(line)
    ) {
      return result;
    }
  }
  return result;
}

/** The asserted expression at the assertion's own line: expect(x) → x; assertX(page, x, …) → x. */
export function assertedExpression(frame) {
  const call = callAt(frame);
  if (!call || !call.args.length) return null;
  if (/(?:^|\.)expect(?:\.soft)?$/.test(call.callee ?? "")) return call.args[0];
  return /^[\w$]*page$/i.test(call.args[0]) && call.args.length > 1 ? call.args[1] : call.args[0];
}

/**
 * An assertion step of the mobile asserts: `Assert To Be | <label> | Expected: …` (a value) or
 * `Assert Text Equals | <label> (<selector>) | Expected: …` / `Assert Visible | <label> (<selector>)`
 * (an element); `Soft Assert …` the same. Returns the label and the element's selector, or null.
 */
export function assertStepParts(name) {
  const m = /^(?:Soft )?Assert [A-Za-z ()]+? \| (.+?)(?: \| Expected: [\s\S]*)?$/.exec(name ?? "");
  if (!m) return null;
  const el = /^(.*) \(([^()]+)\)$/.exec(m[1].trim());
  return el ? { label: el[1], selector: el[2] } : { label: m[1].trim(), selector: null };
}

export function checkLabelOf(stepNames) {
  for (const name of stepNames) {
    const parts = assertStepParts(name);
    if (parts) return parts.label;
  }
  return null;
}

/**
 * The locator the failing action used: the selector in a UICommands step name (`Click - … (~x)`)
 * or an element assertion's, else WebdriverIO's message (`with selector "~x"`, `element ("~x")`).
 * The "Locator" attachment (wdio ≥ 0.8.0) is read before this, by the caller.
 */
export function locatorOf(stepName, message) {
  const asserted = assertStepParts(stepName);
  if (asserted) {
    if (asserted.selector) return asserted.selector;
  } else {
    const fromStep =
      /^[A-Z][A-Za-z ]+(?:\([^)]*\))?(?: - .*?)? \(([^()]+)\)(?: \| Input: .*)?$/.exec(
        stepName ?? "",
      );
    if (fromStep) return fromStep[1];
  }
  const m = stripAnsi(message);
  const fromMessage =
    /with selector "(.+?)"/.exec(m) ??
    /element \("(.+?)"\)/.exec(m) ??
    /Expect \$\(`(.+?)`\)/.exec(m);
  return fromMessage ? fromMessage[1] : null;
}

export const expectedReceived = (message) => {
  const m = stripAnsi(message);
  const pick = (re) => re.exec(m)?.[1]?.trim() ?? null;
  return {
    expected: pick(/^\s*Expected(?: string| value| pattern)?:\s*(.+)$/m),
    received: pick(/^\s*Received(?: string| value)?:\s*(.+)$/m),
  };
};

/** Normalised message: digits, quoted text and locator arguments removed — the group key. */
export const signatureOf = (message) =>
  firstLine(message)
    .replace(/(["'`]).*?\1/g, "…")
    .replace(/\d+/g, "#")
    .slice(0, 160);

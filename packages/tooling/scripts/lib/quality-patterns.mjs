// The code-quality report's pattern checks (hard-coded waits, CSS selectors, long functions, deep
// nesting, complexity, long if/else chains, large switches) over an app's TypeScript files. Used
// by scripts/code-quality-report.mjs; moved out of it for its size (IGS review AR-165,
// AR165-029), unchanged.

import * as fs from "fs";
import * as path from "path";

const PATTERN_CHECKS = [
  {
    name: "Excessive if-else chains",
    ruleId: "pattern/excessive-if-else",
    severity: 1,
    pattern: /^\s*\} else if\s*\(/,
    description: "More than 3 else-if branches — consider using a lookup object or switch",
  },
  {
    name: "Large switch case",
    ruleId: "pattern/large-switch",
    severity: 1,
    pattern: /^\s*case\s+/,
    description: "More than 5 switch cases — consider using a strategy/lookup pattern",
  },
  {
    name: "Hard-coded wait/timeout",
    ruleId: "pattern/hard-coded-wait",
    severity: 2,
    pattern: /(?:browser\.pause|driver\.pause|setTimeout)\s*\(\s*\d+\s*\)/,
    description:
      "Hard-coded timeouts — use a bounded waitForDisplayed/waitUntil or named constants",
  },
  {
    name: "Hard-coded URL",
    ruleId: "pattern/hard-coded-url",
    severity: 1,
    pattern: /https?:\/\/(?!api\.zephyrscale|example\.com)[a-zA-Z0-9.-]+\.(com|io|net|org)/,
    description: "Hard-coded URLs — use environment variables or config",
    fileFilter: (f) => !f.includes("jiraupdate") && !f.includes("node_modules"),
  },
  {
    name: "Magic number",
    ruleId: "pattern/magic-number",
    severity: 1,
    pattern: /(?:timeout|delay|wait|retries|maxRetries|limit)\s*[:=]\s*\d{4,}/,
    description: "Large magic numbers for timeouts/retries — use named constants",
  },
  {
    name: "Console.log in page object",
    ruleId: "pattern/console-in-page-object",
    severity: 1,
    pattern: /console\.(log|warn|error|info)\(/,
    description: "Console statements in page objects — use Allure reporting instead",
    fileFilter: (f) => f.includes("pageObjects") && !f.includes(".spec."),
  },
  {
    name: "CSS selector in a page object",
    ruleId: "pattern/prefer-accessibility-id",
    severity: 1,
    pattern: /\$\$?\(\s*["'`](?:#|\.|\[class)/,
    description: "CSS selector used — prefer ~accessibility-id or resource-id for resilience",
    fileFilter: (f) => f.includes("pageObjects"),
  },
  {
    name: "Long locator chain",
    ruleId: "pattern/long-locator-chain",
    severity: 1,
    pattern: /\$\([^)]+\)\.\$\([^)]+\)\.\$\([^)]+\)/,
    description: "3+ chained locators — extract to a named locator for readability",
  },
  {
    name: "Nested ternary",
    ruleId: "pattern/nested-ternary",
    severity: 1,
    pattern: /\?[^:]+:[^?]*\?/,
    description: "Nested ternary expression — use if-else or variable for readability",
  },
  {
    name: "Too many parameters",
    ruleId: "pattern/max-params",
    severity: 1,
    pattern:
      /(?:async\s+)?(?:function\s+\w+|(?:\w+\s*=\s*)?(?:async\s+)?\()\s*\([^)]*,[^)]*,[^)]*,[^)]*,[^)]*,[^)]*\)/,
    description: "Function with >5 parameters — use an options object instead",
  },
];
export function runPatternAnalysis(targetPath) {
  const issues = [];
  const tsFiles = getTypeScriptFiles(targetPath);
  for (const filePath of tsFiles) {
    let content;
    try {
      content = fs.readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }
    const lines = content.split("\n");
    for (const check of PATTERN_CHECKS) {
      if (check.fileFilter && !check.fileFilter(filePath)) continue;
      // Special handling for multi-line patterns
      if (check.ruleId === "pattern/excessive-if-else") {
        checkExcessiveIfElse(filePath, lines, issues);
        continue;
      }
      if (check.ruleId === "pattern/large-switch") {
        checkLargeSwitch(filePath, lines, issues);
        continue;
      }
      // Line-by-line pattern matching
      for (let i = 0; i < lines.length; i++) {
        if (check.pattern.test(lines[i])) {
          issues.push({
            filePath,
            line: i + 1,
            column: 1,
            severity: check.severity,
            ruleId: check.ruleId,
            message: check.description,
          });
        }
      }
    }
    // Multi-line structural checks
    checkLongFunctions(filePath, lines, issues);
    checkDeepNesting(filePath, lines, issues);
    checkHighComplexity(filePath, lines, issues);
  }
  return issues;
}
function checkLongFunctions(filePath, lines, issues) {
  const MAX_LINES = 80;
  let funcStart = -1;
  let braceCount = 0;
  let inFunction = false;
  let codeLines = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Detect function start
    if (
      /^\s*(async\s+)?(private\s+|public\s+|protected\s+)?(static\s+)?(\w+)\s*\(/.test(line) ||
      /^\s*(export\s+)?(async\s+)?function\s+/.test(line)
    ) {
      if (!inFunction) {
        funcStart = i + 1;
        braceCount = 0;
        inFunction = false;
        codeLines = 0;
      }
    }
    // Count braces
    for (const ch of line) {
      if (ch === "{") {
        if (!inFunction && funcStart > 0) inFunction = true;
        braceCount++;
      }
      if (ch === "}") braceCount--;
    }
    if (inFunction) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("*")) {
        codeLines++;
      }
    }
    if (inFunction && braceCount === 0) {
      if (codeLines > MAX_LINES) {
        issues.push({
          filePath,
          line: funcStart,
          column: 1,
          severity: 1,
          ruleId: "pattern/max-lines-per-function",
          message: `Function has ${codeLines} lines (max ${MAX_LINES}) — break into smaller methods`,
        });
      }
      inFunction = false;
      funcStart = -1;
      codeLines = 0;
    }
  }
}
function checkDeepNesting(filePath, lines, issues) {
  const MAX_DEPTH = 4;
  let depth = 0;
  const reported = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const ch of line) {
      if (ch === "{") depth++;
      if (ch === "}") depth--;
    }
    if (depth > MAX_DEPTH && !reported.has(depth)) {
      reported.add(depth);
      issues.push({
        filePath,
        line: i + 1,
        column: 1,
        severity: 1,
        ruleId: "pattern/max-depth",
        message: `Nesting depth ${depth} (max ${MAX_DEPTH}) — flatten with early returns or extract methods`,
      });
    }
    if (depth <= MAX_DEPTH) {
      reported.clear();
    }
  }
}
function checkHighComplexity(filePath, lines, issues) {
  const MAX_COMPLEXITY = 15;
  let funcStart = -1;
  let braceCount = 0;
  let inFunction = false;
  let complexity = 1; // Start at 1 for the function itself
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (
      /^\s*(async\s+)?(private\s+|public\s+|protected\s+)?(static\s+)?(\w+)\s*\(/.test(line) ||
      /^\s*(export\s+)?(async\s+)?function\s+/.test(line)
    ) {
      if (!inFunction) {
        funcStart = i + 1;
        braceCount = 0;
        inFunction = false;
        complexity = 1;
      }
    }
    for (const ch of line) {
      if (ch === "{") {
        if (!inFunction && funcStart > 0) inFunction = true;
        braceCount++;
      }
      if (ch === "}") braceCount--;
    }
    if (inFunction) {
      // Count decision points
      if (/\b(if|else if|\?\?|&&|\|\|)\b/.test(line)) complexity++;
      if (/\bfor\s*\(/.test(line)) complexity++;
      if (/\bwhile\s*\(/.test(line)) complexity++;
      if (/\bcase\s+/.test(line)) complexity++;
      if (/\bcatch\s*\(/.test(line)) complexity++;
    }
    if (inFunction && braceCount === 0) {
      if (complexity > MAX_COMPLEXITY) {
        issues.push({
          filePath,
          line: funcStart,
          column: 1,
          severity: 1,
          ruleId: "pattern/complexity",
          message: `Cyclomatic complexity ${complexity} (max ${MAX_COMPLEXITY}) — simplify with lookup objects or extract methods`,
        });
      }
      inFunction = false;
      funcStart = -1;
      complexity = 1;
    }
  }
}
function checkExcessiveIfElse(filePath, lines, issues) {
  let consecutiveElseIf = 0;
  let chainStartLine = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\}\s*else\s+if\s*\(/.test(lines[i])) {
      if (consecutiveElseIf === 0) chainStartLine = i + 1;
      consecutiveElseIf++;
    } else if (
      /^\s*\}\s*else\s*\{/.test(lines[i]) ||
      (/^\s*\}/.test(lines[i]) && !lines[i].includes("else"))
    ) {
      if (consecutiveElseIf > 3) {
        issues.push({
          filePath,
          line: chainStartLine,
          column: 1,
          severity: 1,
          ruleId: "pattern/excessive-if-else",
          message: `${consecutiveElseIf} else-if branches — consider using a lookup object or switch`,
        });
      }
      consecutiveElseIf = 0;
    }
  }
}
function checkLargeSwitch(filePath, lines, issues) {
  let inSwitch = false;
  let caseCount = 0;
  let switchLine = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*switch\s*\(/.test(lines[i])) {
      inSwitch = true;
      caseCount = 0;
      switchLine = i + 1;
    } else if (inSwitch && /^\s*case\s+/.test(lines[i])) {
      caseCount++;
    } else if (inSwitch && /^\s*\}\s*$/.test(lines[i])) {
      if (caseCount > 5) {
        issues.push({
          filePath,
          line: switchLine,
          column: 1,
          severity: 1,
          ruleId: "pattern/large-switch",
          message: `Switch with ${caseCount} cases — consider using a strategy/lookup pattern`,
        });
      }
      inSwitch = false;
    }
  }
}
function getTypeScriptFiles(targetPath) {
  const resolvedPath = path.resolve(targetPath);
  // If target is a single file, return it directly
  if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
    return resolvedPath.endsWith(".ts") ? [resolvedPath] : [];
  }
  const files = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (["node_modules", ".git", "jiraupdate", "dist", "allure-results"].includes(entry.name))
          continue;
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".ts")) {
        files.push(fullPath);
      }
    }
  }
  walk(resolvedPath);
  return files;
}

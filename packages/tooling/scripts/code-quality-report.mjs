#!/usr/bin/env node
/**
 * Code Quality Report Generator
 *
 * Analyzes code quality per developer by running ESLint and attributing
 * errors/warnings to authors via git blame.
 *
 * Usage: npx igs-code-quality-report
 * Options:
 *   --app=<App>                          Analyze specific app only
 *   --file=./apps/<App>/pageObjects/x.ts Analyze a single file
 *   --since=7                            Days to look back (default: 7)
 *   --output=json                        Output format: table (default), json, csv
 *
 * Ported from the web framework's utilities/tools/code-quality-report.ts by stripping the types with
 * TypeScript. The hard-coded-wait and CSS-selector pattern checks match WebdriverIO calls
 * (`browser.pause`, `$()`) instead of Playwright's. Run from the repo root.
 */
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
// --- Configuration ---
const ESLINT_CONFIG = "./eslint.config.mjs";
const IGNORE_AUTHORS = ["Not Committed Yet", "dependabot[bot]"];
// --- Parse CLI args ---
const args = process.argv.slice(2);
const getArg = (name) => {
  const arg = args.find((a) => a.startsWith(`--${name}=`));
  return arg?.split("=")[1];
};
const targetApp = getArg("app");
const targetFile = getArg("file");
const sinceArg = getArg("since") || "7";
const sinceDays = Number(sinceArg);
// A8(a): --since sets the commit-activity window (it used to be printed but ignored: always 7).
if (!/^\d+$/.test(sinceArg) || sinceDays < 1) {
  console.error(`❌ --since must be a whole number of days, 1 or more (got "${sinceArg}")`);
  process.exit(2);
}
// A8(b): child-process stderr is discarded through stdio, not a `2>nul` shell redirect (which
// only means "discard" on Windows; elsewhere it writes a file named `nul`).
const quiet = { encoding: "utf-8", stdio: ["pipe", "pipe", "ignore"] };
const outputFormat = getArg("output") || "table";
// --- Main ---
async function main() {
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║        📊 Code Quality Report Generator                 ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log();
  const targetPath = targetFile || (targetApp ? `./apps/${targetApp}` : ".");
  console.log(`📁 Target: ${targetPath}`);
  console.log(`📅 Analyzing last ${sinceDays} days of commits`);
  console.log();
  // Step 1: Run ESLint
  console.log("🔍 Running ESLint analysis...");
  const lintIssues = runEslint(targetPath);
  console.log(`   Found ${lintIssues.length} lint issues total`);
  // Step 2: Run Pattern Analysis (code structure checks)
  console.log("\n🏗️  Running code pattern analysis...");
  const patternIssues = runPatternAnalysis(targetPath);
  console.log(`   Found ${patternIssues.length} pattern issues total`);
  const allIssues = [...lintIssues, ...patternIssues];
  if (allIssues.length === 0) {
    console.log("\n✅ No issues found! Code is clean.");
    return;
  }
  // Step 3: Attribute issues to authors via git blame
  console.log("\n👤 Attributing issues to authors via git blame...");
  const authorStats = await attributeToAuthors(allIssues);
  // Step 4: Calculate quality scores
  calculateQualityScores(authorStats);
  // Step 5: Get lines owned per author (for context)
  enrichWithOwnership(authorStats, targetPath);
  // Step 5b: Get weekly commits per author
  console.log("\n📅 Gathering weekly commit activity...");
  enrichWithWeeklyCommits(authorStats, targetPath);
  // Step 6: Output report
  console.log("\n");
  outputReport(authorStats, outputFormat);
  // Step 7: Save report
  saveReport(authorStats);
}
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
function runPatternAnalysis(targetPath) {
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
function runEslint(targetPath) {
  try {
    const cmd = `npx eslint -c ${ESLINT_CONFIG} ${targetPath} -f json`;
    const output = execSync(cmd, {
      ...quiet,
      maxBuffer: 50 * 1024 * 1024,
    });
    return parseEslintOutput(output);
  } catch (error) {
    // ESLint exits with code 1 when there are lint errors
    if (error && typeof error === "object" && "stdout" in error) {
      const stdout = error.stdout;
      if (stdout) {
        return parseEslintOutput(stdout);
      }
    }
    console.error("   ⚠️ ESLint execution failed, trying alternative approach...");
    return [];
  }
}
function parseEslintOutput(jsonOutput) {
  const issues = [];
  try {
    const results = JSON.parse(jsonOutput);
    for (const file of results) {
      if (file.messages && file.messages.length > 0) {
        for (const msg of file.messages) {
          issues.push({
            filePath: file.filePath,
            line: msg.line,
            column: msg.column,
            severity: msg.severity,
            ruleId: msg.ruleId || "parse-error",
            message: msg.message,
          });
        }
      }
    }
  } catch {
    console.error("   ⚠️ Failed to parse ESLint JSON output");
  }
  return issues;
}
function getBlameForLine(filePath, line) {
  try {
    const relativePath = path.relative(process.cwd(), filePath).replace(/\\/g, "/");
    const cmd = `git blame -L ${line},${line} --porcelain "${relativePath}"`;
    const output = execSync(cmd, quiet);
    const authorMatch = /^author (.+)$/m.exec(output);
    const emailMatch = /^author-mail <(.+)>$/m.exec(output);
    const dateMatch = /^author-time (\d+)$/m.exec(output);
    if (authorMatch) {
      return {
        author: authorMatch[1],
        email: emailMatch?.[1] || "",
        date: dateMatch ? new Date(parseInt(dateMatch[1]) * 1000).toISOString() : "",
      };
    }
  } catch {
    // File might not be tracked by git
  }
  return null;
}
async function attributeToAuthors(issues) {
  const stats = new Map();
  let processed = 0;
  const total = issues.length;
  for (const issue of issues) {
    processed++;
    if (processed % 50 === 0) {
      process.stdout.write(`\r   Processing ${processed}/${total}...`);
    }
    const blame = getBlameForLine(issue.filePath, issue.line);
    if (!blame || IGNORE_AUTHORS.includes(blame.author)) continue;
    const author = blame.author;
    if (!stats.has(author)) {
      stats.set(author, {
        author,
        errors: 0,
        warnings: 0,
        total: 0,
        filesAffected: new Set(),
        topViolations: new Map(),
        linesOwned: 0,
        weeklyCommits: 0,
        qualityScore: 100,
      });
    }
    const authorStat = stats.get(author);
    if (issue.severity === 2) {
      authorStat.errors++;
    } else {
      authorStat.warnings++;
    }
    authorStat.total++;
    authorStat.filesAffected.add(issue.filePath);
    const ruleCount = authorStat.topViolations.get(issue.ruleId) || 0;
    authorStat.topViolations.set(issue.ruleId, ruleCount + 1);
  }
  process.stdout.write("\r   Processing complete!              \n");
  return stats;
}
function calculateQualityScores(stats) {
  for (const [, stat] of stats) {
    // Score: start at 100, deduct points
    // -5 per error, -1 per warning, bonus for fewer files affected
    let score = 100;
    score -= stat.errors * 5;
    score -= stat.warnings * 1;
    stat.qualityScore = Math.max(0, Math.min(100, score));
  }
}
function enrichWithOwnership(stats, targetPath) {
  try {
    // A8(d): name HEAD. Without a revision, and stdin not a terminal (always, under execSync),
    // git shortlog summarises stdin instead of the history: the column was always 0.
    const cmd = `git shortlog -sn --no-merges HEAD -- "${targetPath}"`;
    const output = execSync(cmd, quiet);
    const lines = output.trim().split("\n");
    for (const line of lines) {
      const match = /^(\d+)\s+(.+)$/.exec(line.trim());
      if (match) {
        const commits = parseInt(match[1]);
        const author = match[2];
        if (stats.has(author)) {
          stats.get(author).linesOwned = commits;
        }
      }
    }
  } catch {
    // Ignore if git shortlog fails
  }
}
function enrichWithWeeklyCommits(stats, targetPath) {
  try {
    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - sinceDays);
    const since = sinceDate.toISOString().split("T")[0];
    const cmd = `git shortlog -sn --no-merges HEAD --since="${since}" -- "${targetPath}"`; // A8(d)
    const output = execSync(cmd, quiet);
    const lines = output.trim().split("\n");
    for (const line of lines) {
      if (!line.trim()) continue;
      const match = /^(\d+)\s+(.+)$/.exec(line.trim());
      if (match) {
        const commits = parseInt(match[1]);
        const author = match[2];
        if (stats.has(author)) {
          stats.get(author).weeklyCommits = commits;
        } else {
          // Author has commits this week but no lint issues — still show them
          stats.set(author, {
            author,
            errors: 0,
            warnings: 0,
            total: 0,
            filesAffected: new Set(),
            topViolations: new Map(),
            linesOwned: 0,
            weeklyCommits: commits,
            qualityScore: 100,
          });
        }
      }
    }
  } catch {
    // Ignore if git shortlog fails
  }
}
function outputReport(stats, format) {
  const sorted = [...stats.values()].sort((a, b) => b.total - a.total);
  if (format === "json") {
    const jsonReport = sorted.map((s) => ({
      ...s,
      filesAffected: [...s.filesAffected],
      topViolations: Object.fromEntries(s.topViolations),
    }));
    console.log(JSON.stringify(jsonReport, null, 2));
    return;
  }
  if (format === "csv") {
    console.log(
      "Author,Errors,Warnings,Total,Files Affected,Quality Score,Weekly Commits,Total Commits,Top Violation",
    );
    for (const s of sorted) {
      const topRule = [...s.topViolations.entries()].sort((a, b) => b[1] - a[1])[0];
      console.log(
        `"${s.author}",${s.errors},${s.warnings},${s.total},${s.filesAffected.size},${s.qualityScore},${s.weeklyCommits},${s.linesOwned},"${topRule?.[0] || "N/A"}"`,
      );
    }
    return;
  }
  // Default: table format
  console.log("═══════════════════════════════════════════════════════════════════════════════");
  console.log("  📊 DEVELOPER CODE QUALITY SCORECARD");
  console.log("═══════════════════════════════════════════════════════════════════════════════");
  console.log();
  for (const stat of sorted) {
    const scoreEmoji = stat.qualityScore >= 90 ? "🟢" : stat.qualityScore >= 70 ? "🟡" : "🔴";
    const topRules = [...stat.topViolations.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([rule, count]) => `${rule} (${count})`)
      .join(", ");
    console.log(`  ${scoreEmoji} ${stat.author}`);
    console.log(
      `     Score: ${stat.qualityScore}/100 | Errors: ${stat.errors} | Warnings: ${stat.warnings} | Files: ${stat.filesAffected.size}`,
    );
    console.log(`     Top violations: ${topRules || "None"}`);
    console.log(
      `     Total commits: ${stat.linesOwned} | ${sinceDays === 7 ? "This week" : `Last ${sinceDays} days`}: ${stat.weeklyCommits}`,
    );
    console.log();
  }
  console.log("═══════════════════════════════════════════════════════════════════════════════");
  console.log("  📈 SUMMARY");
  console.log("───────────────────────────────────────────────────────────────────────────────");
  const totalErrors = sorted.reduce((sum, s) => sum + s.errors, 0);
  const totalWarnings = sorted.reduce((sum, s) => sum + s.warnings, 0);
  const avgScore =
    sorted.length > 0
      ? Math.round(sorted.reduce((sum, s) => sum + s.qualityScore, 0) / sorted.length)
      : 100;
  console.log(`  Total Developers: ${sorted.length}`);
  console.log(`  Total Errors: ${totalErrors} | Total Warnings: ${totalWarnings}`);
  console.log(`  Average Quality Score: ${avgScore}/100`);
  console.log("═══════════════════════════════════════════════════════════════════════════════");
}
function saveReport(stats) {
  const reportDir = "reports";
  if (!fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().split("T")[0];
  const reportPath = path.join(reportDir, `code-quality-${timestamp}.json`);
  const report = {
    generatedAt: new Date().toISOString(),
    developers: [...stats.values()].map((s) => ({
      author: s.author,
      errors: s.errors,
      warnings: s.warnings,
      total: s.total,
      filesAffected: [...s.filesAffected],
      topViolations: Object.fromEntries(s.topViolations),
      commits: s.linesOwned,
      weeklyCommits: s.weeklyCommits,
      qualityScore: s.qualityScore,
    })),
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n💾 Report saved to: ${reportPath}`);
}
main().catch(console.error);

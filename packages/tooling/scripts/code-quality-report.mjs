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

import { runPatternAnalysis } from "./lib/quality-patterns.mjs";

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

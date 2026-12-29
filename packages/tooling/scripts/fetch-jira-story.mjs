#!/usr/bin/env node
// Ported from the web framework's utilities/tools/fetch-jira-story.ts by stripping the types with
// TypeScript. The valid apps now come from the repo's framework.config.json (`apps[].name`)
// instead of a hard-coded list. Only the command name in the help text changed.
/**
 * Jira Story Fetcher
 * Fetches a Jira issue and saves it as <ISSUE-KEY>.md in the story's test-artifacts folder,
 * plus story-notes.md (from the repo's templates/story-notes.md.template, one "Story vs app"
 * row per acceptance criterion) for people to fill in before planning. story-notes.md is never
 * overwritten, not even with --force: people's notes live there.
 *
 * Usage: npx igs-fetch-jira-story <ISSUE-KEY> --app <App> [--force]
 *    or: npx igs-fetch-jira-story <ISSUE-KEY> --out <dir> [--force]
 * Example: npx igs-fetch-jira-story <ISSUE-KEY> --app <App>
 * Canonical target: apps/<App>/test-artifacts/<ISSUE-KEY>/<ISSUE-KEY>.md
 *
 * Requires in .env:
 *   JIRA_HOST=https://yourcompany.atlassian.net
 *   JIRA_EMAIL=your-email@company.com
 *   JIRA_API_TOKEN=your-api-token
 * Optional: JIRA_TIMEOUT_MS (per-request timeout, default 30000). A GET that meets 429, 502, 503,
 * 504, a timeout or a network error is tried again, up to 3 tries in all (lib/http.mjs).
 */
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { readFrameworkApps } from "./lib/framework-config.mjs";
import { writeStoryNotes } from "./lib/story-notes.mjs";
import { fetchWithRetry, timeoutFromEnv, truncate } from "./lib/http.mjs";
import { log } from "@igs/mobile-core/log";
dotenv.config();
const JIRA_HOST = process.env.JIRA_HOST;
const JIRA_EMAIL = process.env.JIRA_EMAIL;
const JIRA_API_TOKEN = process.env.JIRA_API_TOKEN;
const JIRA_TIMEOUT_MS = timeoutFromEnv(process.env.JIRA_TIMEOUT_MS);
if (!JIRA_HOST || !JIRA_EMAIL || !JIRA_API_TOKEN) {
  log.error("Missing Jira configuration in .env file.");
  log.info("Required: JIRA_HOST, JIRA_EMAIL, JIRA_API_TOKEN");
  log.info("Generate API token at: https://id.atlassian.com/manage-profile/security/api-tokens");
  process.exit(1);
}
// Per-app projects (framework.config.json `apps`) — the tool cannot infer the app from a Jira
// key (one project can map to several apps), so the destination must be given explicitly.
const VALID_APPS = readFrameworkApps();
const args = process.argv.slice(2);
const force = args.includes("--force") || args.includes("-f");
/** Read the value following a named CLI flag (e.g. `--app`) from argv; undefined if the flag wasn't passed. */
function flagValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
const appArg = flagValue("--app");
const outArg = flagValue("--out");
const issueKeyArg = args.find(
  (a, i) => !a.startsWith("-") && args[i - 1] !== "--app" && args[i - 1] !== "--out",
);
/** Print CLI usage help and exit the process with a failure code. */
function usage() {
  log.error("Usage: npx igs-fetch-jira-story <ISSUE-KEY> --app <App> [--force]");
  log.info("          (or) --out <dir> to write <ISSUE-KEY>.md to an explicit folder");
  log.info("   Example: npx igs-fetch-jira-story <ISSUE-KEY> --app <App>");
  log.info("   Canonical target: apps/<App>/test-artifacts/<ISSUE-KEY>/<ISSUE-KEY>.md");
  log.info(`   Valid apps: ${VALID_APPS.join(", ")}`);
  log.info("   --force  overwrite an existing <ISSUE-KEY>.md (prints what changed)");
  process.exit(1);
}
if (!issueKeyArg) usage();
const issueKey = issueKeyArg;
if (!appArg && !outArg) {
  log.error("Destination required: pass --app <App> (canonical) or --out <dir>.");
  usage();
}
if (appArg && !VALID_APPS.includes(appArg)) {
  log.error(`Unknown --app "${appArg}". Valid apps: ${VALID_APPS.join(", ")}`);
  process.exit(1);
}
/**
 * Convert Atlassian Document Format (ADF) to Markdown
 */
function adfToMarkdown(node, depth = 0) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.type === "doc") {
    return (node.content || []).map((child) => adfToMarkdown(child, depth)).join("\n\n");
  }
  if (node.type === "paragraph") {
    return (node.content || []).map((child) => adfToMarkdown(child, depth)).join("");
  }
  if (node.type === "text") {
    let text = node.text || "";
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === "strong") text = `**${text}**`;
        if (mark.type === "em") text = `*${text}*`;
        if (mark.type === "code") text = `\`${text}\``;
        if (mark.type === "link") text = `[${text}](${mark.attrs?.href || ""})`;
      }
    }
    return text;
  }
  if (node.type === "heading") {
    const level = node.attrs?.level || 1;
    const prefix = "#".repeat(level + 2); // Offset since we use ## for story title
    const content = (node.content || []).map((child) => adfToMarkdown(child, depth)).join("");
    return `${prefix} ${content}`;
  }
  if (node.type === "bulletList") {
    return (node.content || []).map((child) => adfToMarkdown(child, depth)).join("\n");
  }
  if (node.type === "orderedList") {
    return (node.content || [])
      .map((child, i) => {
        const itemContent = adfToMarkdown(child, depth);
        return itemContent.replace(/^- /, `${i + 1}. `);
      })
      .join("\n");
  }
  if (node.type === "listItem") {
    const indent = "  ".repeat(depth);
    const content = (node.content || []).map((child) => adfToMarkdown(child, depth + 1)).join("\n");
    return `${indent}- ${content}`;
  }
  if (node.type === "codeBlock") {
    const lang = node.attrs?.language || "";
    const content = (node.content || []).map((child) => adfToMarkdown(child, depth)).join("");
    return `\`\`\`${lang}\n${content}\n\`\`\``;
  }
  if (node.type === "blockquote") {
    const content = (node.content || []).map((child) => adfToMarkdown(child, depth)).join("\n");
    return content
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
  }
  if (node.type === "table") {
    return (node.content || []).map((child) => adfToMarkdown(child, depth)).join("\n");
  }
  if (node.type === "tableRow") {
    const cells = (node.content || []).map((child) => adfToMarkdown(child, depth)).join(" | ");
    return `| ${cells} |`;
  }
  if (node.type === "tableCell" || node.type === "tableHeader") {
    return (node.content || []).map((child) => adfToMarkdown(child, depth)).join(" ");
  }
  if (node.type === "hardBreak") return "\n";
  if (node.type === "rule") return "---";
  // Fallback for unknown types
  if (node.content) {
    return (node.content || []).map((child) => adfToMarkdown(child, depth)).join("");
  }
  return "";
}
/** Fetch a Jira issue's raw fields from the REST API using Basic auth (email + API token from `.env`). */
async function fetchJiraIssue(key) {
  const url = `${JIRA_HOST}/rest/api/3/issue/${key}`;
  const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString("base64");
  const response = await fetchWithRetry(
    url,
    { headers: { Authorization: `Basic ${auth}`, Accept: "application/json" } },
    { timeoutMs: JIRA_TIMEOUT_MS },
  );
  if (!response.ok) {
    const errorText = truncate(await response.text());
    throw new Error(
      `Failed to fetch ${key}: ${response.status} ${response.statusText}\n${errorText}`,
    );
  }
  return await response.json();
}
/** Fetch and convert the issue's Acceptance Criteria custom field (customfield_10049) to Markdown; returns "" if the field is absent and null if the request fails. */
async function fetchAcceptanceCriteria(key) {
  // Fetch acceptance criteria from customfield_10049
  const url = `${JIRA_HOST}/rest/api/3/issue/${key}?fields=customfield_10049`;
  const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString("base64");
  try {
    const response = await fetchWithRetry(
      url,
      { headers: { Authorization: `Basic ${auth}`, Accept: "application/json" } },
      { timeoutMs: JIRA_TIMEOUT_MS },
    );
    if (!response.ok) return null;
    const data = await response.json();
    const acField = data.fields?.customfield_10049;
    if (acField && typeof acField === "object" && acField.type === "doc") {
      return adfToMarkdown(acField);
    }
    if (acField && typeof acField === "string") {
      return acField;
    }
  } catch {
    return null; // network error: unknown, not "no acceptance criteria"
  }
  return "";
}
/** Pull the "## Acceptance Criteria" section body out of a saved story markdown. */
function extractAcceptanceCriteria(md) {
  const match = /## Acceptance Criteria\n([\s\S]*?)(?:\n## |$)/.exec(md);
  if (!match) return [];
  return match[1].split("\n").map((l) => l.trimEnd());
}
/** Print the added/removed Acceptance-Criteria lines so a force-refresh shows only what changed. */
function printAcChanges(oldAc, newAc) {
  const oldSet = new Set(oldAc);
  const newSet = new Set(newAc);
  const removed = oldAc.filter((l) => l.trim() && !newSet.has(l));
  const added = newAc.filter((l) => l.trim() && !oldSet.has(l));
  if (removed.length === 0 && added.length === 0) {
    log.info("Acceptance Criteria unchanged (Description/other fields may still differ).");
    return;
  }
  log.info("Acceptance Criteria changed — update only the affected scenarios/issues:");
  for (const l of removed) log.info(`   - ${l.trim()}`);
  for (const l of added) log.info(`   + ${l.trim()}`);
}
/** Write the story's people-edited notes file beside the Jira copy and say what happened. */
function saveStoryNotes(outputDir, issue, acceptanceCriteria) {
  const relNotes = path.relative(process.cwd(), path.join(outputDir, "story-notes.md"));
  const result = writeStoryNotes(outputDir, path.resolve("templates", "story-notes.md.template"), {
    key: issue.key,
    title: issue.fields.summary ?? "",
    acMarkdown: acceptanceCriteria,
    fetchedOn: new Date().toISOString().split("T")[0],
  });
  const messages = {
    written: `Story notes saved to: ${relNotes} — fill in what Jira doesn't say before planning.`,
    exists:
      `${relNotes} already exists — kept as it is (people's notes). ` +
      "After an AC change in Jira, add or edit its rows by hand.",
    "no-template":
      "No templates/story-notes.md.template in this repo — story-notes.md not created.",
    "ac-fetch-failed":
      "Could not fetch the acceptance criteria — story-notes.md not created. Run the fetch " +
      "again (with --force if the Jira copy was saved) to create it.",
  };
  if (result === "ac-fetch-failed") log.warn(messages[result]);
  else log.info(messages[result]);
}
/** Entry point: fetch the target Jira issue, render it to Markdown, and write it to the canonical (or explicit) destination — never clobbering an existing file unless `--force` is passed. */
async function main() {
  log.info(`Fetching Jira issue: ${issueKey}`);
  try {
    const issue = await fetchJiraIssue(issueKey);
    const fields = issue.fields;
    // Convert description from ADF to markdown
    const description = fields.description
      ? adfToMarkdown(fields.description)
      : "No description provided.";
    // Try to get acceptance criteria from custom field
    const acceptanceCriteria = await fetchAcceptanceCriteria(issueKey);
    // Build markdown
    const markdown = `# ${issue.key}: ${fields.summary}

## Story Details
| Field | Value |
|-------|-------|
| **Type** | ${fields.issuetype?.name || "N/A"} |
| **Status** | ${fields.status?.name || "N/A"} |
| **Priority** | ${fields.priority?.name || "N/A"} |
| **Assignee** | ${fields.assignee?.displayName || "Unassigned"} |
| **Reporter** | ${fields.reporter?.displayName || "N/A"} |
| **Labels** | ${fields.labels?.join(", ") || "None"} |
| **Components** | ${fields.components?.map((c) => c.name).join(", ") || "None"} |

## Description
${description}
${acceptanceCriteria ? `\n## Acceptance Criteria\n${acceptanceCriteria}` : ""}
## Testing Scope
<!-- Fill in after reading the story -->
- **Application:**
- **Module:**
- **Environment URL:**
- **Test Credentials:** Use environment variables from .env

## Notes
- Fetched from Jira on: ${new Date().toISOString().split("T")[0]}
- Source: ${JIRA_HOST}/browse/${issue.key}
`;
    // Resolve destination — canonical apps/<App>/test-artifacts/<KEY>/, or an explicit --out dir.
    const outputDir = outArg
      ? path.resolve(outArg)
      : path.resolve("apps", appArg, "test-artifacts", issue.key);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
    const outputFile = path.join(outputDir, `${issue.key}.md`);
    const relPath = path.relative(process.cwd(), outputFile);
    const destFlag = outArg ? `--out ${outArg}` : `--app ${appArg}`;
    saveStoryNotes(outputDir, issue, acceptanceCriteria);
    // Existing local copy is never silently clobbered — recorded answers live beside it in
    // the story folder, but a force-refresh still resets this file's Testing Scope.
    if (fs.existsSync(outputFile) && !force) {
      log.info(`${relPath} already exists — not overwritten.`);
      log.info("   Re-run with --force to refresh from Jira (e.g. after an AC change).");
      log.info(
        "   Tip: commit the current file first, then diff after --force to see only what changed:",
      );
      log.info(`   git add ${relPath} && git commit -m "snapshot" && \\`);
      log.info(`   npx igs-fetch-jira-story ${issue.key} ${destFlag} --force && \\`);
      log.info(`   git diff ${relPath}`);
      return;
    }
    if (fs.existsSync(outputFile) && force) {
      const oldAc = extractAcceptanceCriteria(fs.readFileSync(outputFile, "utf8"));
      const newAc = extractAcceptanceCriteria(markdown);
      printAcChanges(oldAc, newAc);
    }
    fs.writeFileSync(outputFile, markdown, "utf8");
    log.info(`Story saved to: ${relPath}`);
    log.info(`Summary: ${fields.summary}`);
    log.info(
      `Type: ${fields.issuetype?.name} | Status: ${fields.status?.name} | Priority: ${fields.priority?.name}`,
    );
  } catch (error) {
    log.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    // Not process.exit(1) — an abrupt exit right after fetch() can crash with a
    // libuv assertion on Windows (the network handle isn't closed yet). Setting
    // exitCode and letting the event loop drain naturally avoids it.
    process.exitCode = 1;
  }
}
main();

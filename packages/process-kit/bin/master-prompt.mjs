/**
 * The master-prompt contract: the sections and rules the kit's rendered files cite, listed per
 * runner in kit/master-prompt.json. The prompt is kit-owned (mobile decision E2,
 * kit/files.webdriverio/[[masterPrompt]]), so the contract guards the kit's own copy
 * (test/master-prompt.test.mjs). Since kit 0.16.0 only that test calls checkMasterPrompt:
 * sync-kit no longer checks a consumer's prompt, where a local edit shows as drift instead.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CONTRACT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "kit",
  "master-prompt.json",
);

/**
 * The runner's checklist: { sections: [{ id, topic }], rules: [string] }. A web repo
 * (`platform: "web"`) uses the `<runner>-web` entry: its §6.4 is a flat locator map.
 */
export function masterPromptContract(runner, platform = "mobile") {
  const all = JSON.parse(fs.readFileSync(CONTRACT, "utf8"));
  return (platform === "web" && all[`${runner}-web`]) || all[runner];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The Markdown heading for section id, e.g. `## SECTION 9: …` or `### 6.4 …`; undefined if none. */
function headingFor(lines, id) {
  const re = new RegExp(`^#{1,4} (?:SECTION )?${escape(id)}(?::|\\s)`);
  return lines.findIndex((l) => re.test(l));
}

/**
 * Check a master prompt's text against the runner's checklist.
 * @param {string} text - the master prompt's contents
 * @param {string} runner - `webdriverio` (the only runner this kit renders)
 * @param {string} [platform] - `mobile` (default) or `web`
 * @returns {string[]} one message per problem; empty when the prompt meets the contract
 */
export function checkMasterPrompt(text, runner, platform = "mobile") {
  const { sections, rules } = masterPromptContract(runner, platform);
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const problems = [];
  for (const { id, topic } of sections) {
    const i = headingFor(lines, id);
    if (i === -1) problems.push(`§${id} (${topic}): no heading`);
    else if (!lines[i].toLowerCase().includes(topic.toLowerCase())) {
      problems.push(`§${id}: heading "${lines[i]}" does not mention "${topic}"`);
    }
  }
  // Rules live in §2: from its heading to the next heading of the same or a higher level.
  const start = headingFor(lines, "2");
  if (start !== -1) {
    const level = lines[start].match(/^#+/)[0].length;
    const end = lines.findIndex((l, j) => j > start && new RegExp(`^#{1,${level}} `).test(l));
    const body = lines.slice(start, end === -1 ? undefined : end).join("\n");
    for (const rule of rules) {
      if (!new RegExp(`\\b${escape(rule)}\\b`).test(body))
        problems.push(`§2: rule ${rule} missing`);
    }
  }
  return problems;
}

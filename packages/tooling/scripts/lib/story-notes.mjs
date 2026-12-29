// Renders a story's people-edited notes file (test-artifacts/<KEY>/story-notes.md) from the
// kit's templates/story-notes.md.template, pre-filled with one "Story vs app" row per Jira
// acceptance criterion, so people only write down what differs from Jira.
import fs from "node:fs";
import path from "node:path";

/** The template's example AC row; it is replaced by one row per acceptance criterion. */
const AC_ROW = /^\|\s*<n>\s*\|\s*AC<n>\s*\|.*$/m;
/**
 * A line that starts an acceptance criterion: "**Acceptance Criteria 1:**", "### Acceptance
 * Criteria 1", "Acceptance Criteria 1 - Login", "**AC1** Then …", "AC 2:". What follows the
 * number on the same line (a title or the criterion itself) is kept as its first line.
 */
const AC_HEAD =
  /^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*|__)?[ \t]*(?:Acceptance Criteria|AC)[ \t]*#?[ \t]*(\d+)\b(.*)$/gim;
const MAX_CELL = 160;

/** One table cell: markdown emphasis and line breaks removed, pipes escaped, long text cut. */
const cell = (text) => {
  const flat = text
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\|/g, "\\|");
  return flat.length > MAX_CELL ? `${flat.slice(0, MAX_CELL - 1).trimEnd()}…` : flat;
};

/**
 * Split the Jira acceptance criteria (as Markdown) into numbered criteria, each summarised by
 * its THEN line (or its first line when it has none).
 * @param {string} acMarkdown
 * @returns {{ n: string, summary: string }[]}
 */
export function splitAcceptanceCriteria(acMarkdown) {
  const text = acMarkdown ?? "";
  const heads = [...text.matchAll(AC_HEAD)];
  return heads.map((m, i) => {
    const rest = m[2]
      .replace(/\*\*|__/g, "")
      .replace(/^[\s:.)–—-]+/, "")
      .trim();
    const body = text.slice(m.index + m[0].length, heads[i + 1]?.index ?? text.length);
    const lines = [rest, ...body.split(/\r?\n/)]
      .map((l) => l.trim())
      .filter((l) => l && !/^[\s\u00a0]*$/.test(l));
    const then = lines.find((l) => /^(?:\*\*)?then\b/i.test(l));
    return { n: m[1], summary: cell(then ?? lines[0] ?? "") };
  });
}

/**
 * Fill the story-notes template for one story. Replacements are functions, so a `$` in the
 * title or an AC is copied as it is.
 * @param {string} template contents of templates/story-notes.md.template
 * @param {{ key: string, title: string, acMarkdown: string, fetchedOn: string }} story
 * @returns {string}
 */
export function renderStoryNotes(template, { key, title, acMarkdown, fetchedOn }) {
  const acs = splitAcceptanceCriteria(acMarkdown);
  const rows = acs.length
    ? acs.map(
        ({ n, summary }, i) => `| ${i + 1} | AC${n} | ${summary || `see ${key}.md`} |  |  |  |  |`,
      )
    : [`| 1 | — | No acceptance criteria found in Jira: see ${key}.md |  |  |  |  |`];
  return template
    .replace(AC_ROW, () => rows.join("\n"))
    .replaceAll("<JIRA-KEY>", () => key)
    .replaceAll("<story title>", () => cell(title))
    .replaceAll("<fetched date>", () => fetchedOn);
}

/**
 * Write `story-notes.md` into a story folder from the template, unless that would be wrong:
 * the file exists (people's notes — never overwritten), the template is missing (process kit
 * older than 0.9.0), or the acceptance criteria could not be fetched (`acMarkdown` null — a
 * notes file built from a failed fetch would be kept for good).
 * @param {string} dir the story folder
 * @param {string} templateFile path to templates/story-notes.md.template
 * @param {{ key: string, title: string, acMarkdown: string | null, fetchedOn: string }} story
 * @returns {"written" | "exists" | "no-template" | "ac-fetch-failed"}
 */
export function writeStoryNotes(dir, templateFile, story) {
  const file = path.join(dir, "story-notes.md");
  if (fs.existsSync(file)) return "exists";
  if (!fs.existsSync(templateFile)) return "no-template";
  if (story.acMarkdown === null) return "ac-fetch-failed";
  fs.writeFileSync(file, renderStoryNotes(fs.readFileSync(templateFile, "utf8"), story), "utf8");
  return "written";
}

// Renders one Zephyr test case, as fetched, into a read-only Markdown source file
// (test-artifacts/<BATCH-ID>/source/<KEY>.md) that igs-import-test-cases reads. It records what
// Zephyr holds, word for word; it never decides anything (the skill does the 5 C's check).

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/**
 * Zephyr rich text (HTML) as plain text: line breaks and paragraphs kept, list items as "- ",
 * every other tag dropped, the common entities decoded. `null`/`undefined` → "".
 * @param {string | null | undefined} html
 * @returns {string}
 */
export function htmlToText(html) {
  if (!html) return "";
  return String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6])>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => ENTITIES[e])
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A table cell: one line, pipes escaped, empty → "—". */
const cell = (text) =>
  htmlToText(text)
    .replace(/\|/g, "\\|")
    .replace(/\s*\n\s*/g, "<br>") || "—";

/** A custom-field value as one line: lists joined, objects as JSON, rich text as plain text. */
const fieldText = (v) =>
  Array.isArray(v)
    ? v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ")
    : typeof v === "object"
      ? JSON.stringify(v)
      : htmlToText(String(v)).replace(/\s*\n\s*/g, " ");

/**
 * The Markdown source file for one fetched case.
 * @param {{
 *   testCase: Record<string, any>,
 *   steps: { description: string, testData?: string, expectedResult?: string }[],
 *   names?: { status?: string, priority?: string, folder?: string },
 *   fetchedAt: string,
 * }} input
 * @returns {string}
 */
export function renderTestCaseSource({ testCase, steps, names = {}, fetchedAt }) {
  const custom = Object.entries(testCase.customFields ?? {}).filter(
    ([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length),
  );
  const labels = Array.isArray(testCase.labels) ? testCase.labels : [];
  const lines = [
    `# ${testCase.key} · ${testCase.name ?? ""}`.trimEnd(),
    "",
    "<!-- Fetched from Zephyr Scale by igs-fetch-test-cases. A read-only copy of the source: never",
    "edit it (re-fetch with --force instead). igs-import-test-cases turns it into the batch's",
    "manual test case files. -->",
    "",
    `**Zephyr key:** \`${testCase.key}\`   ·   **Fetched:** ${fetchedAt}`,
    `**Status:** ${names.status ?? "—"}   ·   **Priority:** ${names.priority ?? "—"}   ·   **Folder:** ${names.folder ?? "—"}`,
    `**Labels:** ${labels.length ? labels.join(", ") : "—"}`,
    "",
    "## Objective",
    "",
    htmlToText(testCase.objective) || "—",
    "",
    "## Precondition",
    "",
    htmlToText(testCase.precondition) || "—",
    "",
    "## Steps",
    "",
  ];
  if (steps.length) {
    lines.push(
      "| # | Step | Test data | Expected result |",
      "| - | ---- | --------- | --------------- |",
    );
    steps.forEach((s, i) =>
      lines.push(
        `| ${i + 1} | ${cell(s.description)} | ${cell(s.testData)} | ${cell(s.expectedResult)} |`,
      ),
    );
  } else {
    lines.push("No steps in Zephyr.");
  }
  lines.push("", "## Custom fields", "");
  if (custom.length) {
    for (const [k, v] of custom) lines.push(`- **${k}:** ${fieldText(v)}`);
  } else {
    lines.push("—");
  }
  return `${lines.join("\n")}\n`;
}

// Text conversion for the Zephyr push: markdown to the HTML Zephyr renders, and removal of
// internal audit notes. Pure functions, no I/O. Only the text sent to Zephyr changes; the manual
// test artifacts are never edited. A consumer's own push script imports these (see the
// `igs-push-to-zephyr` skill): `import { markdownToZephyrHtml } from
// "@igs/mobile-tooling/zephyr-text"`.

/**
 * Default note patterns. A parenthetical group, or one `;`-separated segment of it, that matches
 * any of these is an internal audit note: a clarification reference `CL-<n>`, `confirmed:`,
 * `relayed by`, `observed on qa`, a `*.png` name, `app-behaviour(.md)`, an issue reference
 * `I<n>`, or `Evidence:`.
 */
export const DEFAULT_NOTE_PATTERNS = [
  /\bCL-\d+/i,
  /\bconfirmed:/i,
  /\brelayed by\b/i,
  /\bobserved on qa\b/i,
  /[\w.-]+\.png\b/i,
  /app-behaviour(?:\.md)?/i,
  /\bI\d{1,3}\b/,
  /\bEvidence:/i,
];

/**
 * Default tail patterns. Each is a regex source matched at a sentence start or after whitespace,
 * followed by a colon; everything from the match to the end of the text is cut
 * (`Known defect I<n>: ...`, `Evidence: ...`).
 */
export const DEFAULT_TAIL_PATTERNS = ["Known defect I\\d+", "Evidence"];

const HR = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

/**
 * Escape `&`, `<` and `>` for HTML.
 * @param {string} s Plain text.
 * @returns {string} The escaped text.
 */
export function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Top-level `;` split that ignores `;` inside nested parentheses. */
function splitTop(s) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && depth > 0) depth--;
    else if (s[i] === ";" && depth === 0) {
      parts.push(s.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(s.slice(from));
  return parts;
}

/** Drop the note segments of every top-level `( ... )` group; keep a group's real content. */
function stripNoteGroups(s, isNote) {
  let out = "";
  let depth = 0;
  let start = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (depth === 0 && ch !== "(") {
      out += ch;
      continue;
    }
    if (ch === "(") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth === 0) {
        const inner = s.slice(start + 1, i);
        const kept = splitTop(inner)
          .filter((seg) => !isNote(seg))
          .map((seg) => stripNoteGroups(seg, isNote))
          .filter((seg) => seg.trim() !== "");
        out += kept.length > 0 ? `(${kept.join(";")})` : "";
      }
    }
  }
  if (depth > 0) out += s.slice(start); // unbalanced: leave the tail untouched
  return out;
}

/**
 * Remove internal audit notes from one line of text. A parenthetical group, or one
 * `;`-separated segment of it, is removed when it matches a note pattern; a group is removed whole
 * only when every segment is a note. A trailing tail (`Known defect I<n>: ...`, `Evidence: ...`)
 * is cut. Dangling `()`, `; )`, double spaces and spaces before punctuation are then cleaned up.
 * @param {string} text The text to clean.
 * @param {{ notePatterns?: RegExp[], tailPatterns?: string[] }} [options] Override the defaults
 *   ({@link DEFAULT_NOTE_PATTERNS}, {@link DEFAULT_TAIL_PATTERNS}); `tailPatterns` are regex
 *   sources, `[]` turns tail cutting off.
 * @returns {string} The cleaned, trimmed text.
 */
export function stripInternalNotes(text, options = {}) {
  const notePatterns = options.notePatterns ?? DEFAULT_NOTE_PATTERNS;
  const tailPatterns = options.tailPatterns ?? DEFAULT_TAIL_PATTERNS;
  // Reset lastIndex so a caller's /g or /y pattern behaves.
  const isNote = (seg) =>
    notePatterns.some((re) => {
      re.lastIndex = 0;
      return re.test(seg);
    });
  let out = stripNoteGroups(text, isNote);
  if (tailPatterns.length > 0) {
    const tail = new RegExp(`(^|[.\\s])(?:${tailPatterns.join("|")})\\s*:.*$`, "i");
    out = out.replace(tail, (_m, lead) => (lead === "." ? "." : ""));
  }
  return out
    .replace(/\(\s*\)/g, "")
    .replace(/;\s*\)/g, ")")
    .replace(/\s+([.,;:)])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Convert one line of markdown to inline HTML for Zephyr. Notes are stripped first (unless
 * `strip` is false), then the text is escaped; links become `<a href>` with `&` escaped exactly
 * once, `**x**` becomes `<strong>`, `*x*` becomes `<em>`, backticks are dropped. A horizontal-rule
 * line gives an empty string. A literal `****` is left as it is.
 * @param {string} line One markdown line.
 * @param {{ strip?: boolean, notePatterns?: RegExp[], tailPatterns?: string[] }} [options]
 *   `strip` (default true) turns note stripping on or off; the patterns are passed to
 *   {@link stripInternalNotes}.
 * @returns {string} Inline HTML, or "" for a blank line or a rule.
 */
export function markdownInlineToZephyrHtml(line, options = {}) {
  const text = options.strip === false ? line.trim() : stripInternalNotes(line.trim(), options);
  if (HR.test(text)) return "";
  const links = [];
  const html = escapeHtml(text)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, t, u) => {
      links.push(`<a href="${u.replace(/"/g, "%22")}">${t}</a>`);
      return `\u0000${links.length - 1}\u0000`;
    })
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![*\w])\*(?![\s*])(.+?)(?<![\s*])\*(?![*\w])/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "$1");
  // eslint-disable-next-line no-control-regex -- NUL marks the link placeholders this function inserted
  return html.replace(/\u0000(\d+)\u0000/g, (_m, i) => links[Number(i)]);
}

/**
 * Convert markdown lines to HTML blocks for Zephyr: `- ` / `* ` / `+ ` runs become `<ul>`,
 * `1. ` runs `<ol>`, horizontal rules and blank lines are dropped, other lines become `<p>`.
 * Inline conversion and note stripping as in {@link markdownInlineToZephyrHtml}.
 * @param {string | string[]} input Markdown text, or its lines.
 * @param {{ strip?: boolean, notePatterns?: RegExp[], tailPatterns?: string[] }} [options]
 *   Same options as {@link markdownInlineToZephyrHtml}.
 * @returns {string} The HTML blocks, concatenated ("" when nothing is left).
 */
export function markdownToZephyrHtml(input, options = {}) {
  const lines = Array.isArray(input) ? input : input.split(/\r?\n/);
  const out = [];
  let list = null;
  const flush = () => {
    if (list) {
      out.push(`<${list.tag}>${list.items.map((i) => `<li>${i}</li>`).join("")}</${list.tag}>`);
    }
    list = null;
  };
  for (const raw of lines) {
    const t = raw.trim();
    const b = HR.test(t) ? null : /^(?:[-*+]|(\d+)\.)\s+(.*)$/.exec(t);
    if (b) {
      const tag = b[1] ? "ol" : "ul";
      const html = markdownInlineToZephyrHtml(b[2], options);
      if (html === "") continue;
      if (list && list.tag !== tag) flush();
      if (!list) list = { tag, items: [] };
      list.items.push(html);
      continue;
    }
    const html = markdownInlineToZephyrHtml(t, options);
    if (html === "") continue; // blank line or horizontal rule
    flush();
    out.push(`<p>${html}</p>`);
  }
  flush();
  return out.join("");
}

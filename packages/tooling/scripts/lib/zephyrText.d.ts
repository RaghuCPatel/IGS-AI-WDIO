// Types for `@igs/mobile-tooling/zephyr-text` (implementation: zephyrText.mjs). Keep in step with
// the .mjs; `test/zephyr-text.types.test.mjs` fails when they drift.

/** Options shared by the markdown converters and (the pattern options only) `stripInternalNotes`. */
export interface StripOptions {
  /**
   * Patterns marking an internal audit note: a parenthetical group, or one `;`-separated segment
   * of it, that matches any of these is removed. Replaces {@link DEFAULT_NOTE_PATTERNS}. A `/g` or
   * `/y` pattern is safe: `lastIndex` is reset before each test.
   */
  notePatterns?: readonly RegExp[];
  /**
   * Regex sources matched at a sentence start or after whitespace, followed by a colon;
   * everything from the match to the end of the text is cut. Replaces
   * {@link DEFAULT_TAIL_PATTERNS}. `[]` turns tail cutting off.
   */
  tailPatterns?: readonly string[];
}

/** Options for the markdown converters. */
export interface MarkdownOptions extends StripOptions {
  /** Strip internal notes before converting. Default `true`; only `false` turns it off. */
  strip?: boolean;
}

/**
 * Default note patterns: `CL-<n>`, `confirmed:`, `relayed by`, `observed on qa`, a `*.png` name,
 * `app-behaviour(.md)`, an issue reference `I<n>`, `Evidence:`.
 */
export const DEFAULT_NOTE_PATTERNS: readonly RegExp[];

/**
 * Default tail patterns (regex sources): `Known defect I\d+` and `Evidence`. Each is cut, with
 * everything after it, when followed by a colon.
 */
export const DEFAULT_TAIL_PATTERNS: readonly string[];

/**
 * Escape `&`, `<` and `>` for HTML.
 * @param s Plain text.
 * @returns The escaped text.
 */
export function escapeHtml(s: string): string;

/**
 * Remove internal audit notes from one line of text: note groups or segments in parentheses and a
 * trailing `Known defect I<n>: ...` / `Evidence: ...` tail, then tidy punctuation and spaces.
 * @param text The text to clean.
 * @param options Override the default note and tail patterns.
 * @returns The cleaned, trimmed text.
 */
export function stripInternalNotes(text: string, options?: StripOptions): string;

/**
 * Convert one line of markdown to inline HTML for Zephyr (links, `**strong**`, `*em*`; backticks
 * dropped; notes stripped first unless `strip` is `false`).
 * @param line One markdown line.
 * @param options `strip` and the pattern overrides.
 * @returns Inline HTML, or `""` for a blank line or a horizontal rule.
 */
export function markdownInlineToZephyrHtml(line: string, options?: MarkdownOptions): string;

/**
 * Convert markdown to HTML blocks for Zephyr: `<ul>`, `<ol>` and `<p>`; rules and blank lines are
 * dropped.
 * @param input Markdown text (split on line breaks), or its lines.
 * @param options `strip` and the pattern overrides.
 * @returns The HTML blocks, concatenated (`""` when nothing is left).
 */
export function markdownToZephyrHtml(
  input: string | readonly string[],
  options?: MarkdownOptions,
): string;

// Type fixture for scripts/lib/zephyrText.d.ts, checked by test/zephyr-text.types.test.mjs
// (`tsc --noEmit`). Never run. It imports by package name (self-reference), so it also proves the
// `exports` types condition. A drift between the types and the code shows up as an error here.
import type { MarkdownOptions, StripOptions } from "@igs/mobile-tooling/zephyr-text";
import {
  DEFAULT_NOTE_PATTERNS,
  DEFAULT_TAIL_PATTERNS,
  escapeHtml,
  markdownInlineToZephyrHtml,
  markdownToZephyrHtml,
  stripInternalNotes,
} from "@igs/mobile-tooling/zephyr-text";

const notes: readonly RegExp[] = DEFAULT_NOTE_PATTERNS;
const tails: readonly string[] = DEFAULT_TAIL_PATTERNS;
const escaped: string = escapeHtml("a & b");
const stripped: string = stripInternalNotes("text (CL-1)", {
  notePatterns: [/x/],
  tailPatterns: [],
});
const inline: string = markdownInlineToZephyrHtml("**x**", { strip: false, tailPatterns: ["A"] });
const fromText: string = markdownToZephyrHtml("- a\n- b");
const fromLines: string = markdownToZephyrHtml(["- a", "b"], { strip: true, notePatterns: [] });
const frozen: readonly string[] = ["- a", "b"];
const fromReadonly: string = markdownToZephyrHtml(frozen);
const readonlyPatterns: readonly RegExp[] = [/x/];
const strip: StripOptions = { notePatterns: readonlyPatterns, tailPatterns: [] };
const md: MarkdownOptions = { ...strip, strip: false };
const typed: string = markdownInlineToZephyrHtml("t", md);
const noOptions: string = stripInternalNotes("t");

// @ts-expect-error input must be a string or an array of strings
markdownToZephyrHtml(42);
// @ts-expect-error tailPatterns are regex sources (strings), not RegExp
stripInternalNotes("t", { tailPatterns: [/x/] });
// @ts-expect-error notePatterns are RegExp, not strings
stripInternalNotes("t", { notePatterns: ["x"] });
// @ts-expect-error unknown option
markdownInlineToZephyrHtml("t", { stripp: false });
// @ts-expect-error stripInternalNotes does not take `strip`
stripInternalNotes("t", { strip: false });
// @ts-expect-error the result is a string
const wrong: number = escapeHtml("x");

export {
  fromReadonly,
  typed,
  notes,
  tails,
  escaped,
  stripped,
  inline,
  fromText,
  fromLines,
  noOptions,
  wrong,
};

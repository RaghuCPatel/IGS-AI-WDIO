// Unit tests for the Zephyr push text helpers (scripts/lib/zephyrText.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  markdownInlineToZephyrHtml as inline,
  markdownToZephyrHtml as blocks,
  stripInternalNotes as strip,
} from "../scripts/lib/zephyrText.mjs";

test("strip: a clarification note group is removed whole", () => {
  assert.equal(
    strip("The field is read-only (CL-12, confirmed: relayed by the PO)."),
    "The field is read-only.",
  );
});

test("strip: mixed group keeps real content, drops note segments", () => {
  assert.equal(
    strip("Shows the total (rounded to 2 places; CL-3; see screen.png) for each row"),
    "Shows the total (rounded to 2 places) for each row",
  );
  assert.equal(strip("Keep (this one) as it is"), "Keep (this one) as it is");
});

test("strip: every default note kind is recognised", () => {
  for (const note of [
    "CL-7",
    "confirmed: yes",
    "relayed by a lead",
    "observed on qa",
    "shot-1.png",
    "app-behaviour.md row 4",
    "I12",
    "Evidence: log",
  ]) {
    assert.equal(strip(`Text (${note}) end`), "Text end", note);
  }
});

test("strip: trailing Known defect and Evidence tails are cut", () => {
  assert.equal(strip("Saves the form. Known defect I5: saving loses data."), "Saves the form.");
  assert.equal(strip("Saves the form Evidence: a.png"), "Saves the form");
});

test("strip: nested parentheses and unbalanced text", () => {
  assert.equal(strip("A (keep; x (CL-1)) b"), "A (keep) b");
  assert.equal(strip("A (CL-1 unclosed"), "A (CL-1 unclosed");
});

test("strip: patterns are configurable", () => {
  const opts = { notePatterns: [/\bTICKET-\d+/], tailPatterns: [] };
  assert.equal(strip("Done (TICKET-9) ok (CL-1)", opts), "Done ok (CL-1)");
  assert.equal(strip("Evidence: kept", opts), "Evidence: kept");
});

test("inline: links, bold, emphasis, backticks", () => {
  assert.equal(
    inline("See [docs](https://x.test/a?b=1&c=2) for **bold**, *em* and `code`"),
    'See <a href="https://x.test/a?b=1&amp;c=2">docs</a> for <strong>bold</strong>, <em>em</em> and code',
  );
});

test("inline: no double escaping of & in text or links", () => {
  assert.equal(inline("A & B"), "A &amp; B");
  const link = inline("[a](https://x.test/?p=1&q=2)");
  assert.equal(link, '<a href="https://x.test/?p=1&amp;q=2">a</a>');
  assert.ok(!link.includes("&amp;amp;"));
});

test("inline: a literal **** is not turned into markup", () => {
  assert.equal(inline("PIN is ****"), "PIN is ****");
});

test("inline: horizontal rules give an empty string", () => {
  assert.equal(inline("---"), "");
  assert.equal(inline("***"), "");
  assert.equal(inline("* * *"), "");
});

test("inline: stripping can be switched off", () => {
  assert.equal(inline("Keep (CL-1)", { strip: false }), "Keep (CL-1)");
});

test("blocks: lists, paragraphs, rules and blank lines", () => {
  assert.equal(
    blocks(["Intro", "", "- one", "- two (CL-1)", "---", "1. first", "2. second", "Outro"]),
    "<p>Intro</p><ul><li>one</li><li>two</li></ul><ol><li>first</li><li>second</li></ol><p>Outro</p>",
  );
});

test("blocks: accepts a string and returns empty for rules only", () => {
  assert.equal(blocks("- a\n- b"), "<ul><li>a</li><li>b</li></ul>");
  assert.equal(blocks("---\n\n***"), "");
});

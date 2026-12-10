// Convention check: code the map cannot place is silently missing from it, so it is reported.
//   error    a spec it() / test() title without a test case ID: [ST-1-TC01], [TC001] or T2113:
//            (or one used twice)
//   warning  a locator whose platforms carry different `// EI#` tags (the tag is optional since
//            tooling 0.6.0 — a locator's ID is `Page.key` — but two different ones mislead)
//   warning  a locator tagged `// EI#` on one platform but not the other
//   warning  one `// EI#` tag on two locators of an app (two branches took the same next number)
//   warning  two Page Objects of one name (class or file name): `Page.key` would name both
//   warning  two locators with one `Page.key`, or a locator and a PO method one `Page.name` names
//            — these four (one ID on two items) are an error when --changed is given and the
//            branch added or changed either item's line, so existing duplicates don't turn a
//            build red on upgrade (AGENTS.md rule 5)
//   warning  a literal selector built inside a method (`$("...")`): not a named locator
//   warning  a setup recipe whose "Needed by" is free text instead of story/TC IDs (readiness
//            only counts exact IDs) - a warning, so existing app-knowledge files don't turn a
//            build red on upgrade (AGENTS.md rule 5)
//   warning  story notes still in app-knowledge.md §1: they belong in the story's folder
//            (test-artifacts/<STORY>/story-notes.md); still read, so a warning, not an error
//   warning  behaviour facts still in app-knowledge.md §3 when the app has an app-behaviour.md:
//            they belong in the Product Owners' file; still read, so a warning. An app with no
//            app-behaviour.md yet is not reported (rule 5)
import path from "node:path";

/**
 * @param {{ untitledTests: object[], duplicateTests: object[], mismatchedLocators?: object[],
 *   inlineLocators: object[], duplicatePageObjects?: object[], duplicateLocatorTags?: object[] }} code
 * @param {{ app: string, file: string, recipe: string, value: string }[]} freeTextNeededBy
 * @param {string} cwd paths are shown relative to this folder
 * @param {{ app: string, file: string, line: number, story: string }[]} [legacyStoryNotes]
 * @param {{ touched?: (file: string, line: number) => boolean,
 *   legacyBehaviour?: { app: string, file: string, line: number, count: number }[] }} [opts]
 *   touched: whether the --changed diff added or changed this line (absent: no diff, every
 *   duplicate ID a warning); legacyBehaviour: §3 fact rows left in app-knowledge.md beside an
 *   app-behaviour.md
 * @returns {{ level: "error" | "warning", rule: string, file: string, line?: number, message: string }[]}
 */
export function conventionFindings(code, freeTextNeededBy, cwd, legacyStoryNotes = [], opts = {}) {
  const touched = opts.touched ?? (() => false);
  /** Any line of a locator's platform entries (a tag is on an entry's last line), or one line. */
  const hit = (x) =>
    (x.spans ?? [[x.line, x.endLine ?? x.line]]).some(([from, to]) => {
      for (let l = from; l <= to; l++) if (touched(x.file, l)) return true;
      return false;
    });
  const level = (...xs) => (xs.some(hit) ? "error" : "warning");
  const shown = (f) => path.relative(cwd, f).split(path.sep).join("/");
  return [
    ...code.untitledTests.map((t) => ({
      level: "error",
      rule: "test-mtc-id",
      file: shown(t.file),
      line: t.line,
      message: `test title has no test case ID ([ST-1-TC01], [TC001] or T2113:): "${t.title}"`,
    })),
    ...code.duplicateTests.map((t) => ({
      level: "error",
      rule: "test-mtc-id",
      file: shown(t.file),
      line: t.line,
      message: `test case ID ${t.mtc} is also the title of the test at ${shown(t.first.file)}:${t.first.line}`,
    })),
    ...(code.mismatchedLocators ?? []).map((l) => ({
      level: "warning",
      rule: "locator-ei-mismatch",
      file: shown(l.file),
      line: l.line,
      message: `locator ${l.id ?? l.field} has different // EI# tags on its platforms (${l.tags.join(", ")}) — use one tag, or none (its ID is ${l.id ?? l.field})`,
    })),
    ...(code.partlyTaggedLocators ?? []).map((l) => ({
      level: "warning",
      rule: "locator-ei-partial",
      file: shown(l.file),
      line: l.line,
      message: `locator ${l.id ?? l.field} is tagged ${l.tag} on one platform but not on ${l.platform ?? "another"} — tag both the same, or neither (the tag is optional)`,
    })),
    ...(code.duplicateLocatorTags ?? []).map((l) => ({
      level: level(l, l.first),
      rule: "locator-ei-duplicate",
      file: shown(l.file),
      line: l.line,
      message: `${l.tag} on ${l.id} is also the tag of ${l.first.label.replace(/ · .*$/, "")} at ${shown(l.first.file)}:${l.first.line} — give one of them the next free number, or drop the tag (a locator's ID is its Page.key)`,
    })),
    ...(code.duplicateLocatorIds ?? []).map((l) => ({
      level: level(l, l.first),
      rule: "locator-id",
      file: shown(l.file),
      line: l.line,
      message: `locator ID ${l.id} also names the locator at ${shown(l.first.file)}:${l.first.line} — rename a key so each element has its own Page.key`,
    })),
    ...(code.memberClashes ?? []).map((l) => ({
      level: level(l, { file: l.method.file, line: l.method.line }),
      rule: "page-member-clash",
      file: shown(l.file),
      line: l.line,
      message: `${l.name} names both this locator and the method at ${shown(l.method.file)}:${l.method.line} — rename one (e.g. the key loginButton)`,
    })),
    ...(code.duplicatePageObjects ?? []).map((p) => ({
      level: level(p, { file: p.first, line: p.firstLine }),
      rule: "page-object-name",
      file: shown(p.file),
      line: p.line,
      message: `Page Object name ${p.name} is also used by ${shown(p.first)}:${p.firstLine}, so ${p.name}.<member> names both — rename one`,
    })),
    ...(code.inlineLocators ?? []).map((l) => ({
      level: "warning",
      rule: "locator-inline",
      file: shown(l.file),
      line: l.line,
      message: `${l.method} builds a literal selector inline, so the map can't show it - make it a named locator in the LOCATORS map`,
    })),
    ...freeTextNeededBy.map((r) => ({
      level: "warning",
      rule: "needed-by-ids",
      file: shown(r.file),
      message: `${r.recipe} "Needed by" is free text, so readiness can't count it: "${r.value}" — list story/TC IDs, or \`all\``,
    })),
    ...legacyStoryNotes.map((s) => ({
      level: "warning",
      rule: "story-notes-location",
      file: shown(s.file),
      line: s.line,
      message: `${s.story} story notes are in app-knowledge.md — move them to test-artifacts/${s.story}/story-notes.md (app-knowledge keeps app-wide facts only)`,
    })),
    ...(opts.legacyBehaviour ?? []).map((b) => ({
      level: "warning",
      rule: "behaviour-location",
      file: shown(b.file),
      line: b.line,
      message: `${b.count} behaviour fact(s) are still in app-knowledge.md §3 — move them to app-behaviour.md (a test-side note goes to §5); §3 keeps only its pointer`,
    })),
  ];
}

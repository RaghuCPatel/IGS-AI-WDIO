# SampleApp · How the app behaves

<!-- WHAT THIS IS: how the app works, screen by screen or feature by feature, in plain words.
Product Owners own this file. Lives at `apps/SampleApp/app-behaviour.md`.

WHAT GOES HERE: what is true across the whole app and that more than one story relies on —
screens and flows, roles and what each may do, business rules, the messages a user sees, terms
and their meaning.

WHAT DOES NOT GO HERE:
- One story's details (a changed acceptance criterion, a defect, test data): the story's own
  `story-notes.md`.
- Test setup, test accounts, environments, locators, timings, anything about how tests are
  written: the testers' file, `apps/SampleApp/app-knowledge.md`.

HOW TO WRITE A FACT
- One fact per table row, under the screen or feature it belongs to.
- **Status**: `confirmed` when a Product Owner wrote or agreed it; `observed` when a tester saw
  it in the app and nobody has agreed it yet; `question` when nobody knows. A tester may add an
  `observed` row; a Product Owner confirms it by changing the Status and the Source.
- **Source**: who said it and when (`<name>, PO, <date>`), plus a link or reference if there is
  one (Jira comment, meeting notes). The pull request that adds the row also counts as the
  reference.
- Quote text the app shows exactly, in double quotes ("Maximum input length exceeded."). When
  a test case checks that text, also name it in Source (`PROJ-123 TC02`), so the tools can
  warn when a test expects different text.
- Never write a password or other secret here.

Paragraphs (an overview, a glossary) are fine too; only table rows are counted as facts.

SCREENSHOTS: put them in `apps/SampleApp/app-behaviour/images/`, named `<screen>-<n>.png`, and link
them under the heading they show (`![Login screen](app-behaviour/images/login-1.png)`). Keep only
the ones that explain a screen: every image stays in the repo's history. The tools ignore images.

WHO READS IT: the test-planning and review skills (a `confirmed` fact outranks an out-of-date
acceptance criterion; an `observed` one does not), failure diagnosis (before calling something a
product bug), and the impact map (`npx igs-impact-map`). Skills never change this file on
their own: when a story closes, they SUGGEST rows for a person to add, and they report a fact the
app no longer matches in the story's `issues.md`.
Delete this comment block and the example once the file has real content. -->

_Last updated: <date> by <name>_

## <Screen or feature>

| Fact                                                 | Status    | Source             |
| ---------------------------------------------------- | --------- | ------------------ |
| <e.g. every role lands on the Dashboard after login> | confirmed | <name>, PO, <date> |

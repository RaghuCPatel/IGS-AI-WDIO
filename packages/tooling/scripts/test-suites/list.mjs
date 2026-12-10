// The test-suite list: which tests run in which suite (Smoke, Sanity, Regression, …), kept in a
// JSON file at the repo root, one row per test, keyed by the test's Zephyr test-case key
// (PROJECT-T1234). Suites nest in list order: a test in the first suite also runs in every later
// one, so the last suite runs every test that has a suite. Tests are the `it(…)` / `test(…)` calls
// in the app's spec files (as the impact map reads them); only a test whose title carries its
// Zephyr key before its MTC-ID (`[T1234] [STORY-TCnn]: …`, written back by push-to-zephyr) can be
// listed — one not pushed yet has no key, and the other title forms the impact map accepts
// (`[T2113] …`, `[TC001] …`, `T2113: …`) have no MTC-ID, so no project for the key.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { testIdOf } from "../impact-map/ids.mjs";
import { tsFiles, rel } from "../impact-map/sources.mjs";

/** The suites a new list starts with, innermost first. */
export const DEFAULT_SUITES = ["Smoke", "Sanity", "Regression"];

/** The value for a test that is in no suite. */
export const NO_SUITE = "None";

/** The default file name, relative to the repo root. */
export const DEFAULT_FILE = "test-suites.json";

/** The JSON schema a list points to (`$schema`), from the repo root. */
const SCHEMA = "./node_modules/@igs/mobile-tooling/schemas/test-suites.schema.json";

/** `[T1234] [STORY-TCnn]: description` — the Zephyr key (no project) before the MTC-ID. */
const KEYED_TITLE = /^\[(T\d+)\]\s+\[([A-Z][A-Z0-9]*-\d+-TC\d+)\]:?\s*([\s\S]*)$/;

/** `[STORY-TCnn]: description` — an MTC-ID with no Zephyr key yet. */
const MTC_TITLE = /^\[([A-Z][A-Z0-9]*-\d+-TC\d+)\]:?\s*([\s\S]*)$/;

/** The code columns of a row, refreshed by sync; `suite` is the only column a person sets. */
const CODE_FIELDS = ["caseId", "app", "description", "spec", "priority"];

/**
 * @typedef {{ id: string, caseId: string, app: string, description: string, spec: string,
 *   priority: string, suite: string }} SuiteRow  `id` is the Zephyr key, `caseId` the MTC-ID
 * @typedef {{ suites: string[], defaultSuite: string, tests: SuiteRow[] }} SuiteList
 * @typedef {{ id: string, caseId: string, app: string, description: string, spec: string,
 *   priority: string, line: number }} FoundTest
 */

/** `it(…)` / `test(…)` and their `.only|skip|fixme|fail` forms, with a string title. */
function isTestCall(call) {
  const e = call.expression;
  const isRunner = (x) => ts.isIdentifier(x) && (x.text === "it" || x.text === "test");
  const named =
    isRunner(e) ||
    (ts.isPropertyAccessExpression(e) &&
      isRunner(e.expression) &&
      ["only", "skip", "fixme", "fail"].includes(e.name.text));
  return named && call.arguments.length >= 2 && ts.isStringLiteralLike(call.arguments[0]);
}

/**
 * The `@P<n>` priority of a test, or "": mocha has no tag option, so first an `@P<n>` word in the
 * title, then a `{ tag: … }` details argument if the test has one.
 */
function priorityOf(call, title) {
  const inTitle = /(?:^|\s)@(P\d+)\b/.exec(title);
  if (inTitle) return inTitle[1];
  const details = call.arguments.length >= 3 ? call.arguments[1] : null;
  if (!details || !ts.isObjectLiteralExpression(details)) return "";
  for (const p of details.properties) {
    if (!ts.isPropertyAssignment(p) || p.name.getText() !== "tag") continue;
    const values = ts.isArrayLiteralExpression(p.initializer)
      ? p.initializer.elements
      : [p.initializer];
    for (const v of values) {
      const m = ts.isStringLiteralLike(v) ? /^@(P\d+)$/.exec(v.text) : null;
      if (m) return m[1];
    }
  }
  return "";
}

/** A title's description without its `@tag` words (they are tags, not text). */
const describe = (text) =>
  text
    .replace(/(?:^|\s)@[\w-]+\b/g, " ")
    .trim()
    .replace(/\s+/g, " ");

/**
 * Every test in `apps/<App>/**\/*.spec.ts` whose title carries its Zephyr key, in file then line
 * order. The key is `<project>-T<n>`, the project being the MTC-ID's (the story's Jira project,
 * which Zephyr Scale shares). Tests with an MTC-ID but no key yet are in `notInZephyr`; tests with
 * another ID form (no MTC-ID, so no project) in `noProject`; tests with no ID in `untitled`; a key
 * used twice in `duplicates`.
 * @param {string} repoDir
 * @param {string[]} appNames
 */
export function findTests(repoDir, appNames) {
  /** @type {FoundTest[]} */
  const tests = [];
  const untitled = [];
  const notInZephyr = [];
  const noProject = [];
  const duplicates = [];
  const seen = new Map();
  for (const app of appNames) {
    for (const file of tsFiles(path.join(repoDir, "apps", app))) {
      if (!file.endsWith(".spec.ts")) continue;
      const text = fs.readFileSync(file, "utf8");
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const spec = rel(repoDir, file);
      const visit = (n) => {
        if (ts.isCallExpression(n) && isTestCall(n)) {
          const title = n.arguments[0].text;
          const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
          const k = KEYED_TITLE.exec(title);
          const id = k && `${k[2].split("-")[0]}-${k[1]}`;
          if (!k) {
            const m = MTC_TITLE.exec(title);
            if (m) notInZephyr.push({ caseId: m[1], spec, line });
            else if (testIdOf(title)) noProject.push({ spec, line, title });
            else untitled.push({ spec, line, title });
          } else if (seen.has(id)) duplicates.push({ id, spec, line, first: seen.get(id) });
          else {
            seen.set(id, `${spec}:${line}`);
            tests.push({
              id,
              caseId: k[2],
              app,
              description: describe(k[3]),
              spec,
              priority: priorityOf(n, title),
              line,
            });
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
  }
  return { tests, untitled, notInZephyr, noProject, duplicates };
}

/**
 * Read a suite list. A missing file is an empty list with the default suites.
 * Throws on a file that is not a list (bad JSON, no `tests` array, bad `suites`).
 * @param {string} file
 * @returns {SuiteList}
 */
export function readList(file) {
  if (!fs.existsSync(file)) {
    return { suites: [...DEFAULT_SUITES], defaultSuite: DEFAULT_SUITES.at(-1), tests: [] };
  }
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const suites = data.suites ?? DEFAULT_SUITES;
  if (!Array.isArray(suites) || !suites.length || suites.some((s) => typeof s !== "string" || !s)) {
    throw new Error(`${file}: "suites" must be a non-empty list of names`);
  }
  if (suites.some((s) => s.toLowerCase() === NO_SUITE.toLowerCase())) {
    throw new Error(`${file}: "${NO_SUITE}" is reserved for a test in no suite`);
  }
  if (!Array.isArray(data.tests)) throw new Error(`${file}: "tests" must be a list`);
  const defaultSuite = data.defaultSuite ?? suites.at(-1);
  return { suites, defaultSuite, tests: data.tests };
}

/** The order key of a row: app, spec file, then key. */
const sortKey = (t) => `${t.app}\0${t.spec}\0${t.id}`;

/**
 * Write a suite list: rows sorted by app, spec, then ID, so a diff shows only real changes.
 * With `sort: false` the rows are written in the order given (a story- or key-scoped sync,
 * which must leave every other row where it is).
 * @param {string} file
 * @param {SuiteList} list
 * @param {{ sort?: boolean }} [opts]
 */
export function writeList(file, list, { sort = true } = {}) {
  const mapped = list.tests.map(({ id, caseId, app, description, spec, priority, suite }) => ({
    id,
    caseId,
    app,
    description,
    spec,
    priority,
    suite,
  }));
  const tests = sort ? mapped.sort((a, b) => sortKey(a).localeCompare(sortKey(b))) : mapped;
  const out = { $schema: SCHEMA, suites: list.suites, defaultSuite: list.defaultSuite, tests };
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
}

/**
 * The suite name in `list` matching `name` (case-insensitive), or null.
 * @param {SuiteList} list
 * @param {string} name
 */
export function suiteName(list, name) {
  return list.suites.find((s) => s.toLowerCase() === String(name).trim().toLowerCase()) ?? null;
}

/**
 * The IDs that run in `suite`: rows whose suite is `suite` or one listed before it.
 * @param {SuiteList} list
 * @param {string} suite an exact name from `list.suites`
 */
export function idsIn(list, suite) {
  const upTo = list.suites.slice(0, list.suites.indexOf(suite) + 1);
  return list.tests.filter((t) => upTo.includes(t.suite)).map((t) => t.id);
}

/**
 * A `TC_GREP` value matching exactly these Zephyr keys in a title. A title holds the key without
 * its project (`[T1234] [PROJ-14-TC22]: …`), so each key matches as `[T1234] [<project>-`: the
 * same T-number in another project does not match. The brackets are written raw: the wdio config
 * (`userGrep`, @igs/mobile-wdio) escapes every `[` and `]` in TC_GREP and reads the rest as a
 * regular expression, so `[(?:T1] [ST|T2] [ST)-` becomes `\[(?:T1\] \[ST|T2\] \[ST)-`. Keys and
 * projects are letters and digits only, so nothing else needs escaping.
 */
export function grepFor(ids) {
  const alts = ids.map((id) => {
    const [, project, t] = /^([A-Z][A-Z0-9]*)-(T\d+)$/.exec(id) ?? [];
    if (!project) throw new Error(`not a Zephyr key: ${id}`);
    return `${t}] [${project}`;
  });
  return `[(?:${alts.join("|")})-`;
}

/**
 * A scope for `sync`: a row or test is in scope when its Zephyr key is one of `keys` or its case
 * ID belongs to one of `stories` (`<STORY>-TC<n>`; `PROJ-1` never takes in `PROJ-10-TC01`).
 * Returns null (everything in scope) when both are empty. Throws on a value that is not a Zephyr
 * key or a story key.
 * @param {{ keys?: string[], stories?: string[] }} scope
 * @returns {((t: { id: string, caseId: string }) => boolean) | null}
 */
export function scopeFilter({ keys = [], stories = [] } = {}) {
  const badKey = keys.find((k) => !/^[A-Z][A-Z0-9]*-T\d+$/.test(k));
  if (badKey) throw new Error(`not a Zephyr key: ${badKey} (expected PROJECT-T1234)`);
  const badStory = stories.find((k) => !/^[A-Z][A-Z0-9]*-\d+$/.test(k));
  if (badStory) throw new Error(`not a story key: ${badStory} (expected PROJECT-123)`);
  if (!keys.length && !stories.length) return null;
  const keySet = new Set(keys);
  const storySet = new Set(stories);
  return (t) => keySet.has(t.id) || storySet.has(String(t.caseId ?? "").replace(/-TC\d+$/, ""));
}

/**
 * Bring the list up to date with the specs: add new tests (in `defaultSuite`), refresh each row's
 * description / spec / priority / app from its test, keep every suite choice. Rows whose test is
 * gone are kept unless `prune`. Without `only` the caller's `writeList` sorts the rows. With `only`
 * (from `scopeFilter`), only tests and rows in scope
 * are added, refreshed or pruned; every other row stays exactly as it is, and unlisted tests out
 * of scope are returned in `skipped` instead of being added.
 * @param {SuiteList} list
 * @param {FoundTest[]} found
 * @param {{ prune?: boolean, only?: ((t: { id: string, caseId: string }) => boolean) | null }} [opts]
 */
export function syncList(list, found, { prune = false, only = null } = {}) {
  const inScope = only ?? (() => true);
  const byId = new Map(list.tests.map((t) => [t.id, t]));
  const scoped = found.filter(inScope);
  const scopedIds = new Set(scoped.map((t) => t.id));
  const foundIds = new Set(found.map((t) => t.id));
  const added = [];
  const updated = [];
  const tests = [];
  for (const t of scoped) {
    const old = byId.get(t.id);
    const row = {
      id: t.id,
      caseId: t.caseId,
      app: t.app,
      description: t.description,
      spec: t.spec,
      priority: t.priority,
      suite: old ? old.suite : list.defaultSuite,
    };
    if (!old) added.push(row);
    else if (CODE_FIELDS.some((k) => old[k] !== row[k])) updated.push(row);
    tests.push(row);
  }
  const gone = list.tests.filter((t) => inScope(t) && !foundIds.has(t.id));
  if (only) {
    // In place: every existing row keeps its position; a refreshed row replaces its old one where
    // it stands; a pruned row is dropped; only new rows are inserted.
    const fresh = new Map(tests.map((r) => [r.id, r]));
    const goneIds = new Set(gone.map((t) => t.id));
    const kept = list.tests
      .filter((t) => !(prune && goneIds.has(t.id)))
      .map((t) => fresh.get(t.id) ?? t);
    const wasSorted = list.tests.every(
      (t, i) => i === 0 || sortKey(list.tests[i - 1]).localeCompare(sortKey(t)) <= 0,
    );
    for (const row of added) {
      // A list that is sorted stays sorted; any other list gets the new row at the end.
      const next = wasSorted
        ? kept.findIndex((t) => sortKey(t).localeCompare(sortKey(row)) > 0)
        : -1;
      kept.splice(next === -1 ? kept.length : next, 0, row);
    }
    const skipped = found.filter((t) => !inScope(t) && !byId.has(t.id));
    return { list: { ...list, tests: kept }, added, updated, gone, skipped, inPlace: true };
  }
  if (!prune) tests.push(...gone);
  // Out of scope: kept untouched (a row whose key a scoped test now carries is replaced by it).
  tests.push(...list.tests.filter((t) => !inScope(t) && !scopedIds.has(t.id)));
  const skipped = only ? found.filter((t) => !inScope(t) && !byId.has(t.id)) : [];
  return { list: { ...list, tests }, added, updated, gone, skipped };
}

/**
 * Problems in a list measured against the specs. Every one is a warning unless the caller makes
 * it strict.
 * @param {SuiteList} list
 * @param {FoundTest[]} found
 */
export function checkList(list, found) {
  const listed = new Map();
  const repeated = [];
  for (const t of list.tests) {
    if (listed.has(t.id)) repeated.push(t.id);
    listed.set(t.id, t);
  }
  const allowed = new Set([...list.suites, NO_SUITE]);
  const badSuite = list.tests.filter((t) => !allowed.has(t.suite));
  const foundIds = new Set(found.map((t) => t.id));
  const unlisted = found.filter((t) => !listed.has(t.id));
  const gone = list.tests.filter((t) => !foundIds.has(t.id));
  const stale = found.filter((t) => {
    const r = listed.get(t.id);
    return r && CODE_FIELDS.some((k) => r[k] !== t[k]);
  });
  const badDefault = allowed.has(list.defaultSuite) ? null : list.defaultSuite;
  return { unlisted, gone, badSuite, repeated, stale, badDefault };
}

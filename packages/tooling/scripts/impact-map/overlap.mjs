// Existing-coverage check (`--overlap`): for each scenario a new story plans, the existing manual
// test cases of the app that look most like it — so the planner can mark the scenario NEW,
// DUPLICATE, EXTENDS, SUPERSEDES or REGRESSION. Candidates to read, never verdicts.
//
// Corpus: every <STORY>-TC##.md under apps/<App>/test-artifacts/<STORY>/ (test-cases/ or flat),
// with or without a story.md — a case that exists only as a manual case still counts. The
// input's own story is left out.
//
// Score: TF-IDF cosine over a case's words (title, Objective, step actions and expected results,
// acceptance criteria — not setup notes, logs or traceability), plus 0.05 per shared quoted UI
// text ("Continue with OKTA"), at most 0.15, capped at 1. Deterministic, no model. Calibrated on
// a real app (753 cases): a restated case scored 0.70, an extended one 0.53, a changed one 0.44,
// and unrelated cases sharing a verb ("collapse") up to ~0.45 — so the score orders the list a
// person reads; it never decides the disposition.
import fs from "node:fs";
import path from "node:path";

/** Candidates kept per scenario, and the lowest score kept. */
export const OVERLAP_TOP = 5;
export const OVERLAP_MIN = 0.2;
/** A candidate at or above this score is `strong`; below it, `possible`. */
export const OVERLAP_STRONG = 0.5;

const STOP = new Set(
  (
    "a an and are as at be been by can do does for from has have in into is it its of on or " +
    "that the their then there these this to was were when which while will with without " +
    "verify should shown displayed user page step steps test tester case look check given " +
    "same also only not no yes after before each one all any"
  ).split(" "),
);

const listDir = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []);
const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");

/** Light stemming so "logs out" / "logged out" / "logging out" meet. */
const stem = (w) =>
  w.length > 5 && w.endsWith("ing")
    ? w.slice(0, -3)
    : w.length > 4 && w.endsWith("ed")
      ? w.slice(0, -2)
      : w.length > 4 && w.endsWith("es")
        ? w.slice(0, -2)
        : w.length > 3 && w.endsWith("s") && !w.endsWith("ss")
          ? w.slice(0, -1)
          : w;

/** The words of a text, lower-case, stemmed, without stop words. */
export function terms(text) {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w))
    .map(stem);
}

/** Quoted UI text (straight or curly quotes, 3+ characters), lower-cased, once each. */
export function quotes(text) {
  return [
    ...new Set(
      [...text.matchAll(/["“]([^"”\n]{3,80})["”]/g)].map((m) => m[1].trim().toLowerCase()),
    ),
  ].filter((q) => !/^<.*>$/.test(q));
}

/** The text of a `## <name>` section (to the next `## ` heading), or "". */
const section = (body, name) =>
  new RegExp(`^## ${name}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(body)?.[1] ?? "";

/** A `**Name:** `value`` header field, or "". */
const header = (body, name) =>
  new RegExp(`\\*\\*${name}:\\*\\*\\s*\`([^\`]*)\``).exec(body)?.[1].trim() ?? "";

/**
 * The comparable text of one manual case file: title, Objective, step actions and expected
 * results, acceptance criteria. Setup notes, test data notes, logs and traceability are left
 * out — they repeat across every case of an app and would make all cases look alike.
 */
export function caseText(body) {
  const title = body.split("\n")[0].replace(/^#\s*/, "").split("·").slice(1).join("·").trim();
  const steps = [...section(body, "Steps").matchAll(/^- \*\*(Action|Expected Result):\*\*(.*)$/gm)]
    .map((m) => m[2])
    .join("\n");
  const gherkin = section(body, "Objective")
    .split("\n")
    .filter((l) => !/^\s*(\||Examples:|```)/.test(l))
    .join("\n");
  return { title, text: [title, gherkin, steps, section(body, "Acceptance criteria")].join("\n") };
}

/**
 * Every manual case of the app's stories.
 * @param {string} appDir the app repo
 * @param {string[]} appNames its apps (framework.config.json)
 */
export function readCases(appDir, appNames) {
  const out = [];
  for (const appName of appNames) {
    const artifacts = path.join(appDir, "apps", appName, "test-artifacts");
    for (const e of listDir(artifacts).filter((d) => d.isDirectory())) {
      const sid = e.name;
      for (const dir of [path.join(artifacts, sid, "test-cases"), path.join(artifacts, sid)]) {
        for (const f of listDir(dir)) {
          if (!f.isFile() || !f.name.startsWith(`${sid}-TC`) || !f.name.endsWith(".md")) continue;
          const file = path.join(dir, f.name);
          const body = read(file);
          const { title, text } = caseText(body);
          out.push({
            mtc: path.basename(f.name, ".md"),
            story: sid,
            app: appName,
            file,
            title,
            text,
            status: (/\*\*Status:\*\*\s*([^\s·]+)/.exec(body)?.[1] ?? "").replace(/`/g, ""),
            zephyrKey: header(body, "Zephyr key"),
            automationCandidate: header(body, "Automation Candidate"),
            changedBy: changedBy(body),
          });
        }
      }
    }
  }
  return out.sort((a, b) => a.mtc.localeCompare(b.mtc, undefined, { numeric: true }));
}

/** The story keys of a case's `**Changed by:**` line (a later story that edited the case). */
export function changedBy(body) {
  const line = /^\*\*Changed by:\*\*(.*)$/m.exec(body)?.[1] ?? "";
  return [...new Set(line.match(/[A-Z][A-Z0-9]+-\d+/g) ?? [])];
}

/** The cells of a markdown table row. */
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/**
 * The scenarios to compare, from a test-plan.md (its coverage matrix rows), one manual case
 * file, or a folder of them (a story folder or its test-cases/). The story they belong to is
 * read from the plan's `**Jira story:**` or the folder name, so its own cases are left out.
 * @returns {{ story: string|null, scenarios: { ref: string, text: string, file: string }[] }}
 */
export function readQueries(input) {
  const abs = path.resolve(input);
  if (!fs.existsSync(abs)) throw new Error(`--overlap: ${input} does not exist`);
  if (fs.statSync(abs).isDirectory()) {
    const dirs = [path.join(abs, "test-cases"), abs];
    const files = dirs.flatMap((d) =>
      listDir(d)
        .filter((f) => f.isFile() && /-TC\d+\.md$/.test(f.name))
        .map((f) => path.join(d, f.name)),
    );
    const plan = path.join(abs, "test-plan.md");
    if (!files.length && fs.existsSync(plan)) return readQueries(plan);
    if (!files.length) throw new Error(`--overlap: no test-plan.md or <STORY>-TC##.md in ${input}`);
    const story =
      path.basename(abs) === "test-cases" ? path.basename(path.dirname(abs)) : path.basename(abs);
    return { story, scenarios: files.sort().flatMap((f) => readQueries(f).scenarios) };
  }
  const body = read(abs);
  const name = path.basename(abs);
  if (/-TC\d+\.md$/.test(name)) {
    const { text } = caseText(body);
    return {
      story: header(body, "Jira story") || name.replace(/-TC\d+\.md$/, ""),
      scenarios: [{ ref: path.basename(name, ".md"), text, file: abs }],
    };
  }
  // A test plan: the coverage matrix is the table whose header has "Scenario".
  const lines = body.split("\n");
  const head = lines.findIndex((l) => l.startsWith("|") && /\|\s*Scenario/i.test(l));
  if (head < 0)
    throw new Error(`--overlap: ${input} has no coverage matrix (a table with a Scenario column)`);
  const cols = cells(lines[head]).map((c) => c.toLowerCase());
  const col = (re) => cols.findIndex((c) => re.test(c));
  const [cRef, cReq, cScen, cData] = [col(/^#$/), col(/requirement/), col(/scenario/), col(/data/)];
  const scenarios = [];
  for (const line of lines.slice(head + 2)) {
    if (!line.startsWith("|")) break;
    const c = cells(line);
    const scen = c[cScen] ?? "";
    if (!scen) continue;
    scenarios.push({
      ref: (c[cRef] ?? "").replace(/\*/g, "") || `row ${scenarios.length + 1}`,
      text: [c[cReq], scen, cData >= 0 ? c[cData] : ""].join("\n"),
      file: abs,
    });
  }
  const story = header(body, "Jira story") || path.basename(path.dirname(abs));
  return { story, scenarios };
}

/**
 * For each scenario, the existing cases that look most like it.
 * @param {ReturnType<typeof readCases>} cases
 * @param {ReturnType<typeof readQueries>} q
 * @param {{ top?: number, min?: number, automated?: (mtc: string) => object|null }} [opts]
 */
export function overlap(
  cases,
  q,
  { top = OVERLAP_TOP, min = OVERLAP_MIN, automated = () => null } = {},
) {
  const corpus = cases.filter((c) => c.story !== q.story);
  // IDF over the corpus and the scenarios together, so a word every case has weighs little.
  const docs = [...corpus.map((c) => terms(c.text)), ...q.scenarios.map((s) => terms(s.text))];
  const df = new Map();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = (w) => Math.log((docs.length + 1) / ((df.get(w) ?? 0) + 1)) + 1;
  const vec = (ws) => {
    const tf = new Map();
    for (const w of ws) tf.set(w, (tf.get(w) ?? 0) + 1);
    const v = new Map([...tf].map(([w, n]) => [w, n * idf(w)]));
    const norm = Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    return v;
  };
  const caseVecs = corpus.map((c, i) => ({ c, v: vec(docs[i]), q: quotes(c.text) }));
  return q.scenarios.map((s, si) => {
    const sv = vec(docs[corpus.length + si]);
    const sq = quotes(s.text);
    const candidates = caseVecs
      .map(({ c, v, q: cq }) => {
        let cos = 0;
        const shared = [];
        for (const [w, x] of sv) {
          const y = v.get(w);
          if (y) {
            cos += x * y;
            shared.push([w, x * y]);
          }
        }
        const sharedQuotes = sq.filter((t) => cq.includes(t));
        const score = Math.min(1, cos + 0.05 * Math.min(3, sharedQuotes.length));
        return {
          mtc: c.mtc,
          story: c.story,
          title: c.title,
          score: Math.round(score * 100) / 100,
          strength: score >= OVERLAP_STRONG ? "strong" : "possible",
          status: c.status,
          zephyrKey: c.zephyrKey || null,
          automationCandidate: c.automationCandidate,
          automated: automated(c.mtc),
          changedBy: c.changedBy,
          sharedQuotes,
          sharedTerms: shared
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([w]) => w),
          file: c.file,
        };
      })
      .filter((x) => x.score >= min)
      .sort((a, b) => b.score - a.score || a.mtc.localeCompare(b.mtc, undefined, { numeric: true }))
      .slice(0, top);
    return { ref: s.ref, scenario: s.text.split("\n").filter(Boolean).join(" · "), candidates };
  });
}

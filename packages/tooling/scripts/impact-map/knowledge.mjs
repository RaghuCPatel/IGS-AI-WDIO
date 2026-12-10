// The test-management half of the impact map: manual test cases, stories and their notes
// (story-notes.md, clarifications.md) from apps/<App>/test-artifacts/, and
// apps/<App>/app-knowledge.md (PRE-## setup recipes, environment facts; older files also hold
// story notes in §1 and behaviour facts in §3, still read) and apps/<App>/app-behaviour.md (the
// Product Owners' screen and feature facts). Two checks run here:
//   readiness  a test needs a setup recipe whose status is still "question". A recipe reaches a
//              test through "Needed by" (exact story/TC IDs, or `all`), or through a PRE-## its
//              story's notes or its manual case cite; free text ("every test …") is shown, not
//              counted
//   conflict   a fact (app-behaviour.md, app-knowledge §3/§4, or a CL-## entry) quotes app text for a TC, and that
//              TC's expected data says something else
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { testIdOf } from "./ids.mjs";
import { changedBy } from "./overlap.mjs";
import { readJson } from "./sources.mjs";

const read = (f) => fs.readFileSync(f, "utf8");
const listDir = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []);
const jsonFiles = (dir) =>
  listDir(dir).flatMap((e) =>
    e.isDirectory()
      ? jsonFiles(path.join(dir, e.name))
      : e.name.endsWith(".json")
        ? [path.join(dir, e.name)]
        : [],
  );
const stableId = (text) => createHash("sha1").update(text).digest("hex").slice(0, 8);

/**
 * Story and TC references in free text: "PROJ-8 TC09/TC11" → TCs PROJ-8-TC09 and -TC11;
 * "PROJ-9" alone → the story. PRE-## (recipes) and CL-## (clarifications) are not stories, so
 * a Jira project keyed PRE or CL can't be cited in knowledge files.
 * @returns {[("story"|"tc"), string][]}
 */
export function refs(text) {
  const out = [];
  let story = null;
  for (const m of text.matchAll(/([A-Z][A-Z0-9]+-\d+)|\bTC(\d+)\b|\b(T\d{3,})\b/g)) {
    if (/^(PRE|CL)-/.test(m[1] ?? "")) continue;
    // A bare Zephyr-style ID (T2113) names a test case on its own.
    if (m[3]) out.push(["tc", m[3]]);
    else if (m[1]) {
      story = m[1];
      out.push(["story", story]);
    } else if (story) out.push(["tc", `${story}-TC${m[2].padStart(2, "0")}`]);
  }
  const tcs = out.filter(([k]) => k === "tc").map(([, r]) => r);
  return out.filter(([k, r]) => k === "tc" || !tcs.some((t) => t.startsWith(`${r}-`)));
}

/** "Needed by: all" — a recipe every test of the app needs. */
export const isAll = (value) => /^`?all`?$/i.test(value.trim());

/** A "Needed by" value that is more than story/TC IDs (empty, "—" and `all` are not free text). */
export const isFreeText = (value) =>
  !isAll(value) &&
  /[a-z]{2,}/i.test(
    value.replace(/[A-Z][A-Z0-9]+-\d+|\bTC\d+\b|\bT\d{3,}\b|\band\b/g, "").replace(/[—–-]/g, ""),
  );

/** The PRE-## recipe IDs a text cites, sorted, once each. */
const preIds = (text) => [...new Set(text.match(/PRE-\d+/g) ?? [])].sort();

/**
 * Count a story's notes: story-vs-app rows still observed or a question, and open questions
 * (a row whose Answer is empty; a template placeholder row "<question>" doesn't count).
 * Works on a story-notes.md file and on an older app-knowledge.md §1 story block.
 */
function notesSummary(text) {
  const block = text.replace(/<!--[\s\S]*?-->/g, "");
  const diffs = [...block.matchAll(/^\|\s*\d+\s*\|.*\|\s*(observed|question)\s*\|/gm)].length;
  const oq = /^#{2,4} Open questions([\s\S]*?)(?=^#{2,4} |$(?![\s\S]))/m.exec(block);
  const openQ = oq
    ? [...oq[1].matchAll(/^\|\s*\d+\s*\|(.*)$/gm)]
        .map((r) => r[1].split("|"))
        .filter((c) => c.length > 2 && !c[2].trim() && !/^<.*>$/.test(c[0].trim())).length
    : 0;
  return { diffs, openQ, needs: preIds(block) };
}

/** The value of a `| **Name** | value |` row in a Field | Value table, or "". */
const fieldIn = (block, name) =>
  new RegExp(`\\*\\*${name}\\*\\*\\s*\\|\\s*(.*?)\\s*\\|\\s*$`, "m").exec(block)?.[1] ?? "";

/**
 * Add one app repo's manual TCs, stories and app-knowledge to the graph.
 * @param {import("./graph.mjs").Graph} g
 * @param {import("./sources.mjs").AppRepo} app
 * @param {Map<string, string>} testsHere MTC-ID → test node id
 * @returns {{ checks: { kind: string, ref: string, msg: string }[],
 *   freeTextNeededBy: { app: string, file: string, recipe: string, value: string }[],
 *   legacyStoryNotes: { app: string, file: string, line: number, story: string }[],
 *   legacyBehaviour: { app: string, file: string, line: number, count: number }[] }}
 */
export function addKnowledge(g, app, testsHere) {
  const A = app.name;
  const checks = [];
  const freeTextNeededBy = [];
  const legacyStoryNotes = [];
  const legacyBehaviour = [];
  const node = (id) => g.nodes.get(id);
  // story → the IDs of its manual case files (a Zephyr-style ID like T2113 has no story key)
  const casesOf = new Map();

  // ── manual test cases + stories ──────────────────────────────────────────────────────────
  for (const appName of app.appNames) {
    const artifacts = path.join(app.dir, "apps", appName, "test-artifacts");
    for (const e of listDir(artifacts)) {
      const storyMd = path.join(artifacts, e.name, "story.md");
      if (!e.isDirectory() || !fs.existsSync(storyMd)) continue;
      const sid = e.name;
      const title = read(storyMd)
        .split(/\r?\n/)[0]
        .replace(/^[#\s]+/, "")
        .trim();
      const st = g.add(`${A}:story:${sid}`, {
        kind: "story",
        name: sid,
        label: sid,
        sub: title.split("·").slice(1).join("·").trim() || title,
        where: A,
        app: A,
        file: storyMd,
        line: 1,
      });
      // A manual test case file is named by its test case ID: ST-1-TC01.md, TC001.md, T2113.md.
      // Manual cases live in the story's test-cases/ folder; older stories keep them flat.
      const tcFiles = [path.join(artifacts, sid, "test-cases"), path.join(artifacts, sid)]
        .flatMap((dir) =>
          listDir(dir)
            .filter(
              (f) =>
                f.isFile() &&
                f.name.endsWith(".md") &&
                testIdOf(`[${f.name.slice(0, -3)}]`)?.id === f.name.slice(0, -3),
            )
            .map((f) => path.join(dir, f.name)),
        )
        .sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
      for (const file of tcFiles) {
        const mtc = path.basename(file, ".md");
        const body = read(file);
        const cand = /\*\*Automation Candidate:\*\*\s*`([^`]+)`/.exec(body);
        const first = body.split(/\r?\n/)[0];
        const tc = g.add(`${A}:tc:${mtc}`, {
          kind: "tc",
          name: mtc,
          label: mtc,
          sub: first.split("·").slice(1).join("·").trim(),
          app: A,
          file,
          line: 1,
          flag: testsHere.has(mtc)
            ? null
            : `manual only (Automation Candidate: ${cand ? cand[1] : "?"})`,
          cites: preIds(body),
          changedBy: changedBy(body),
        });
        if (testsHere.has(mtc)) g.link(testsHere.get(mtc), tc, "id");
        g.link(tc, st, "id");
        casesOf.set(sid, [...(casesOf.get(sid) ?? []), mtc]);
      }
    }
  }

  // ── app-knowledge.md ─────────────────────────────────────────────────────────────────────
  const allTests = [...testsHere.values()];
  const ensureStory = (sid, title = "") => {
    const id = `${A}:story:${sid}`;
    if (!g.nodes.has(id)) {
      g.add(id, {
        kind: "story",
        name: sid,
        label: sid,
        sub: title,
        where: A,
        app: A,
        flag: "not automated yet — knowledge only",
      });
    }
    return id;
  };
  // A case a later story edited (`**Changed by:** <STORY>`, kit existing-coverage check) belongs
  // to that story too: `--affected <later STORY>` then lists the case and the test to update.
  for (const n of [...g.nodes.values()].filter((x) => x.kind === "tc" && x.app === A)) {
    for (const sid of n.changedBy ?? [])
      if (!n.name.startsWith(`${sid}-TC`)) g.link(n.id, ensureStory(sid), "id");
  }
  const linkRefs = (src, text, kind = "know") => {
    let linked = false;
    for (const [k, r] of refs(text)) {
      if (k === "tc") {
        if (testsHere.has(r)) g.link(src, testsHere.get(r), kind);
        if (g.nodes.has(`${A}:tc:${r}`)) {
          g.link(src, `${A}:tc:${r}`, kind);
          linked = true;
        }
      } else {
        g.link(src, ensureStory(r), kind);
        linked = true;
      }
    }
    return linked;
  };

  /**
   * CL-## entries of a story's clarifications.md that quote app text and name a test case
   * become facts, so the conflict check compares them with that case's expected data. Test
   * cases are read only from the entry's Evidence and Effect on testing rows, and only this
   * story's count (`TC02`, or `<this story> TC02`): another story's key elsewhere in the entry
   * (a PR, a related story) must not move a TC to that story. A Zephyr-style ID (`T2113`)
   * counts when it is one of this story's case files. An entry without a quote and a test case
   * stays out of the map: it is about the story, not a value a test asserts.
   */
  const addClarificationFacts = (sid, file) => {
    const text = read(file).replace(/\r\n/g, "\n");
    const heads = [...text.matchAll(/^### (CL-\d+) — (.+)$/gm)];
    heads.forEach((m, i) => {
      const block = text.slice(m.index + m[0].length, heads[i + 1]?.index ?? text.length);
      const agreed = fieldIn(block, "Agreed behaviour");
      const fact = !agreed || /^(—|-|as in\b)/i.test(agreed) ? fieldIn(block, "App does") : agreed;
      const named = `${fieldIn(block, "Evidence")} ${fieldIn(block, "Effect on testing")}`;
      const tcs = [
        ...new Set([
          ...[...named.matchAll(/(?:\b([A-Z][A-Z0-9]+-\d+)\s+)?\bTC(\d+)\b/g)]
            .filter((t) => !t[1] || t[1] === sid)
            .map((t) => `${sid}-TC${t[2].padStart(2, "0")}`),
          ...[...named.matchAll(/\bT\d{3,}\b/g)]
            .map((t) => t[0])
            .filter((t) => casesOf.get(sid)?.includes(t)),
        ]),
      ];
      if (!tcs.length || !/["“][^"”]{6,}["”]/.test(fact)) return;
      const says = `${sid} ${m[1]}`;
      const fid = g.add(`${A}:fact:${sid}:${m[1]}`, {
        kind: "fact",
        name: fact,
        label: `${says}: ${fieldIn(block, "Status") || "fact"}`,
        sub: fact,
        where: `${sid}/clarifications.md · ${m[1]}`,
        app: A,
        file,
        line: text.slice(0, m.index).split("\n").length,
        fact,
        tcRefs: tcs,
        says,
      });
      for (const r of tcs) {
        if (testsHere.has(r)) g.link(fid, testsHere.get(r), "know");
        g.link(fid, `${A}:tc:${r}`, "know");
      }
    });
  };

  /**
   * Facts: `| Fact | (Status |) Source |` rows in `sec` (part of `text`, the whole file),
   * grouped under the heading above them that `heading` matches (app-knowledge.md: `###`;
   * app-behaviour.md: `##`–`####`). A row's Source cites the stories, TCs and PRE-## it links to.
   * `says` names the file in a conflict message (absent: "app-knowledge").
   * @returns {number[]} the line of each fact row added
   */
  const addFactRows = (
    text,
    sec,
    file,
    whereLabel,
    { firstScreen = null, heading = /^### (.+)$/, says } = {},
  ) => {
    let screen = firstScreen;
    const added = [];
    for (const line of sec.split("\n")) {
      const hm = heading.exec(line);
      if (hm) {
        screen = hm[1].trim();
        continue;
      }
      if (!line.startsWith("|")) continue;
      const cells = line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim());
      if (cells.length < 2 || cells[0] === "Fact" || /^[-\s:]*$/.test(cells[0])) continue;
      const [fact, source] = [cells[0], cells[cells.length - 1]];
      const status = cells.length === 3 ? cells[1] : "";
      const at = lineAt(text, sec, sec.indexOf(line));
      const fid = g.add(`${A}:fact:${screen}:${stableId(fact)}`, {
        kind: "fact",
        name: fact,
        label: `${screen}: ${status || "fact"}`,
        sub: fact,
        where: `${whereLabel} · ${source}`,
        app: A,
        file,
        line: at,
        fact,
        ...(says ? { says } : {}),
      });
      linkRefs(fid, source);
      for (const p of source.match(/PRE-\d+/g) ?? []) g.link(`${A}:pre:${p}`, fid, "know");
      added.push(at);
    }
    return added;
  };

  /** A story's notes node (from story-notes.md, or an older app-knowledge.md §1 block). */
  const addNotes = (sid, title, text, at) => {
    const { diffs, openQ, needs } = notesSummary(text);
    const id = g.add(`${A}:know:story:${sid}`, {
      kind: "know",
      name: sid,
      label: `${sid} notes`,
      sub: `${diffs} story-vs-app difference(s), ${openQ} open question(s)`,
      app: A,
      flag: openQ ? `${openQ} open question(s)` : null,
      needs,
      story: sid,
      ...at,
    });
    g.link(id, ensureStory(sid, title), "know");
  };

  for (const appName of app.appNames) {
    // ── each story folder: story-notes.md (people's notes), clarifications.md (CL-## facts) ──
    // A notes file nobody has filled yet ("Notes status: not filled yet", as the fetcher writes
    // it) is added last, so an older app-knowledge.md §1 block for the story still wins.
    const unfilled = [];
    const artifacts = path.join(app.dir, "apps", appName, "test-artifacts");
    for (const e of listDir(artifacts).filter((d) => d.isDirectory())) {
      const sid = e.name;
      const notes = path.join(artifacts, sid, "story-notes.md");
      if (fs.existsSync(notes)) {
        const text = read(notes).replace(/\r\n/g, "\n");
        const title = /^\*\*Story:\*\*\s*(.+?)\s*(?:·|$)/m.exec(text)?.[1] ?? "";
        const add = () =>
          addNotes(sid, /^<.*>$/.test(title) ? "" : title, text, {
            where: `${sid}/story-notes.md`,
            file: notes,
            line: 1,
          });
        if (/^\*\*Notes status:\*\*\s*not filled yet/m.test(text)) unfilled.push(add);
        else add();
      }
      const clar = path.join(artifacts, sid, "clarifications.md");
      if (fs.existsSync(clar)) addClarificationFacts(sid, clar);
    }
    const addUnfilled = () => unfilled.forEach((add) => add());

    // ── app-behaviour.md: the Product Owners' file (kit 0.25.0) — every heading is a screen or
    // feature, every table row a fact. Read before app-knowledge.md so an older §3 still adds
    // its own facts beside it.
    const ab = path.join(app.dir, "apps", appName, "app-behaviour.md");
    const hasBehaviour = fs.existsSync(ab);
    if (hasBehaviour) {
      const btext = read(ab).replace(/\r\n/g, "\n");
      addFactRows(btext, btext, ab, path.basename(ab), {
        heading: /^#{2,4} (.+)$/,
        says: "app-behaviour",
      });
    }

    const ak = path.join(app.dir, "apps", appName, "app-knowledge.md");
    if (!fs.existsSync(ak)) {
      addUnfilled();
      continue;
    }
    const short = path.basename(ak);
    const text = read(ak).replace(/\r\n/g, "\n");
    for (const sec of text.split(/^## /m)) {
      const head = sec.split("\n")[0];

      if (head.startsWith("1.")) {
        // Older files: story notes as ### <STORY> — <title>. Still read (a filled story-notes.md
        // for the same story wins; an unfilled one loses), and reported so they get moved.
        const heads = [...sec.matchAll(/^### ([A-Z][A-Z0-9]+-\d+) — (.+)$/gm)];
        heads.forEach((m, i) => {
          const block = sec.slice(m.index + m[0].length, heads[i + 1]?.index ?? sec.length);
          const line = lineAt(text, sec, m.index);
          legacyStoryNotes.push({ app: A, file: ak, line, story: m[1] });
          addNotes(m[1], m[2].trim(), block, { where: `${short} §1`, file: ak, line });
        });
      } else if (head.startsWith("2.")) {
        // PRE recipes: ### PRE-## — <name>, then a Field | Value table.
        const heads = [...sec.matchAll(/^### (PRE-\d+) — (.+)$/gm)];
        heads.forEach((m, i) => {
          const block = sec.slice(m.index + m[0].length, heads[i + 1]?.index ?? sec.length);
          const field = (name) => fieldIn(block, name);
          const status = field("Status");
          const neededBy = field("Needed by");
          const pid = g.add(`${A}:pre:${m[1]}`, {
            kind: "pre",
            name: m[1],
            label: `${m[1]} · ${m[2].trim()}`,
            sub: `status: ${status}`,
            where: `${short} §2`,
            app: A,
            file: ak,
            line: lineAt(text, sec, m.index),
            status,
            flag: status.split("·")[0].includes("question") ? "not ready (question)" : null,
            neededText: neededBy,
          });
          if (neededBy && isFreeText(neededBy)) {
            freeTextNeededBy.push({ app: A, file: ak, recipe: m[1], value: neededBy });
          }
          if (isAll(neededBy)) {
            for (const t of allTests) g.link(pid, t, "know");
            node(pid).sub += " · needed by: all tests";
          }
          const needed = `${isAll(neededBy) ? "" : neededBy} ${field("Steps")}`;
          const everyTest = /\bevery test\b/.test(needed);
          if (!linkRefs(pid, needed) || everyTest) {
            if (everyTest) {
              for (const t of allTests) g.link(pid, t, "know-text");
              node(pid).sub += " · needed by: every test (free text)";
            }
          }
          for (const dep of field("Needs first").match(/PRE-\d+/g) ?? [])
            g.link(`${A}:pre:${dep}`, pid, "know");
        });
      } else if (head.startsWith("3.") || head.startsWith("4.")) {
        const rows = addFactRows(text, sec, ak, `${short} §${head[0]}`, {
          firstScreen: head.startsWith("4.") ? "Test environment" : null,
        });
        // Behaviour facts still in §3 once the app has its app-behaviour.md: reported so they
        // move (still read, so a warning).
        if (hasBehaviour && head.startsWith("3.") && rows.length) {
          legacyBehaviour.push({ app: A, file: ak, line: rows[0], count: rows.length });
        }
      }
    }
    addUnfilled();
  }
  // Citations → the PRE recipes they rely on (now that the PRE nodes exist): a recipe a story's
  // notes cite is needed by that story's tests; one a manual case cites, by that case's test.
  // A story's tests: IDs keyed by the story (ST-1-TC01), and the cases in its folder (T2113).
  const testsOf = (sid) =>
    [...testsHere]
      .filter(([mtc]) => mtc.startsWith(`${sid}-TC`) || casesOf.get(sid)?.includes(mtc))
      .map(([, uid]) => uid);
  for (const n of [...g.nodes.values()].filter((x) => x.app === A)) {
    if (n.kind === "know") {
      for (const p of n.needs ?? []) {
        g.link(`${A}:pre:${p}`, n.id, "know");
        for (const t of testsOf(n.story)) g.link(`${A}:pre:${p}`, t, "know");
      }
    } else if (n.kind === "tc") {
      for (const p of n.cites ?? []) {
        g.link(`${A}:pre:${p}`, n.id, "know");
        if (testsHere.has(n.name)) g.link(`${A}:pre:${p}`, testsHere.get(n.name), "know");
      }
    }
  }

  // ── checks: recorded app behaviour vs expected data; setup readiness per test ────────────
  const expected = new Map(); // MTC-ID → [json file, expected string, field name][]
  const walk = (obj, file) => {
    if (Array.isArray(obj)) obj.forEach((v) => walk(v, file));
    else if (obj && typeof obj === "object") {
      if (
        typeof obj.id === "string" &&
        obj.expect &&
        typeof obj.expect === "object" &&
        !Array.isArray(obj.expect)
      ) {
        for (const [field, v] of Object.entries(obj.expect)) {
          if (typeof v !== "string") continue;
          if (!expected.has(obj.id)) expected.set(obj.id, []);
          expected.get(obj.id).push([file, v, field]);
        }
      }
      Object.values(obj).forEach((v) => walk(v, file));
    }
  };
  for (const appName of app.appNames) {
    for (const jf of jsonFiles(path.join(app.dir, "apps", appName, "data"))) {
      try {
        walk(readJson(jf), jf);
      } catch {
        // not JSON test data; nothing to compare
      }
    }
  }

  const words = (t) => new Set(t.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const overlap = (a, b) => {
    const wb = words(b);
    return [...words(a)].filter((w) => wb.has(w)).length;
  };
  // The words of an expected field's name (`statusText` → status, text), and every such word the
  // app's expected data uses: the vocabulary that tells whether a fact's label names a field.
  const fieldWords = (field) => words(field.replace(/([a-z0-9])([A-Z])/g, "$1 $2"));
  const knownFieldWords = new Set(
    [...expected.values()].flatMap((list) => list.flatMap(([, , field]) => [...fieldWords(field)])),
  );
  // The label of a quote: the last few words of its clause (`…, Status "Expired"`
  // → status).
  const labelOf = (text, at) => {
    const before = text.slice(0, at);
    const cut = Math.max(
      ...[".", ",", ";", ":", "(", ")", "|", '"', "”"].map((c) => before.lastIndexOf(c)),
    );
    return new Set([...words(before.slice(cut + 1))].slice(-4));
  };
  // A quote that opens with a lowercase article ("the sample record", "a new item") names data in
  // prose; it is not a value the app displays, so it is never compared with expected data.
  const isProse = (q) => /^(the|a|an)\s/.test(q);
  for (const n of [...g.nodes.values()].filter((x) => x.kind === "fact" && x.app === A)) {
    const quotes = [...n.fact.matchAll(/["“]([^"”]{6,})["”]/g)]
      .filter((m) => !isProse(m[1]))
      .map((m) => ({ text: m[1], label: labelOf(n.fact, m.index) }));
    const quoted = quotes.map((q) => q.text);
    if (!quoted.length) continue;
    for (const r of n.tcRefs ?? refs(n.where).map(([, ref]) => ref)) {
      // One test case, one verdict: a fact is about one of the case's expected values, so it
      // conflicts only when none of them is what it quotes (a case may also expect a page
      // title or a count that the fact never mentions).
      const all = (expected.get(r) ?? []).filter(([, exp]) => exp);
      if (!all.length || all.some(([, exp]) => n.fact.includes(exp) || quoted.includes(exp)))
        continue;
      // Only the fields the fact names: a quote whose label names a known field (`Status "…"`)
      // is about that field, so it is compared only with this case's field of that
      // name, and with nothing when the case doesn't expect it. A label that names no known
      // field ("the app shows") is compared with every expected value, as before.
      const exps = all.filter(([, , field]) =>
        quotes.some(({ label }) => {
          const named = [...label].filter((w) => knownFieldWords.has(w));
          return !named.length || named.some((w) => fieldWords(field).has(w));
        }),
      );
      if (!exps.length) continue;
      const score = ([, exp]) => Math.max(...quoted.map((q) => overlap(q, exp)));
      const [jf, exp, field] = exps.reduce((best, e) => (score(e) > score(best) ? e : best));
      const msg = `${n.says ?? "app-knowledge"} says "${quoted[0]}"; ${path.basename(jf)} expects "${exp}" (${field})`;
      for (const tid of [testsHere.get(r), `${A}:tc:${r}`, n.id]) {
        if (tid && g.nodes.has(tid)) (node(tid).conflicts ??= []).push(msg);
      }
      checks.push({ kind: "CONFLICT", ref: r, msg });
    }
  }

  const preIn = new Map();
  for (const [a, b, k] of g.edges.values()) {
    if (node(a).kind === "pre" && (k === "know" || k === "know-text")) {
      if (!preIn.has(b)) preIn.set(b, []);
      preIn.get(b).push([a, k]);
    }
  }
  const preId = (id) => node(id).label.split(" · ")[0];
  for (const [mtc, uid] of testsHere) {
    const ins = preIn.get(uid) ?? [];
    const ups = ins.filter(([, k]) => k === "know").map(([a]) => a);
    const t = node(uid);
    t.broad = ins
      .filter(([, k]) => k === "know-text")
      .map(([a]) => preId(a))
      .sort();
    t.needs = ups.map(preId).sort();
    const notReady = ups
      .filter((a) => (node(a).status ?? "").split("·")[0].includes("question"))
      .map(preId);
    if (notReady.length) {
      t.notready = notReady;
      checks.push({
        kind: "SETUP",
        ref: mtc,
        msg: `needs ${notReady.join(", ")} (status: question)`,
      });
    }
    if (t.conflicts) t.flag = "knowledge conflict — check expected data";
  }
  for (const n of g.nodes.values())
    if (n.kind === "tc" && n.app === A && n.conflicts) n.flag = "knowledge conflict";
  return { checks, freeTextNeededBy, legacyStoryNotes, legacyBehaviour };
}

/** 1-based line in `text` of offset `at` inside section `sec` (sections are split on "## "). */
function lineAt(text, sec, at) {
  const start = text.indexOf(sec);
  return text.slice(0, Math.max(0, start) + at).split("\n").length;
}

// The impact map's knowledge checks, per app: recorded app behaviour against the expected values
// in the test data, and each test's setup readiness (the PRE-## it needs). Called by
// knowledge.mjs (addKnowledge) after the manual cases, stories and app-knowledge.md are read;
// moved out of it for its size (IGS review AR-165, AR165-029), the code unchanged.
import path from "node:path";

import { readJson } from "./sources.mjs";

/**
 * Adds the checks for one app: knowledge conflicts and setup readiness, as findings in
 * `checks` and flags on the tests and manual cases.
 * @param {object} ctx - addKnowledge's state for this app (knowledge.mjs)
 */
export function addChecks(ctx) {
  const { g, app, testsHere, A, checks, node, jsonFiles, refs } = ctx;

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
}

/**
 * Usage dashboard — layer 3 of the usage tracker. A single self-contained page (no external
 * scripts or styles) that fetches `usage/summary` and renders it: tiles, a "Stories & branches"
 * table (one row per story or branch; a click opens it), a skill-runs table (most recent first;
 * for one story or branch, a timeline in time order), and by-skill / by-person / by-model tables.
 * A filter bar narrows it to one story or one branch and/or a date range; the filters live in the
 * page URL, so a view can be bookmarked. "Refresh" fetches and renders again. Log values are
 * written with `textContent`, never as HTML.
 *
 * @module @igs/mobile-core/usage
 */

/** The dashboard HTML served at `/` by the usage server. */
export const USAGE_DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Usage Tracker</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f7f7f5; --panel: #ffffff; --text: #1f2328; --muted: #656d76;
    --border: #d8dee4; --accent: #2f6feb; --warn-bg: #fff8e1; --warn-text: #7a5b00;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #151719; --panel: #1e2124; --text: #e6e8eb; --muted: #9aa3ad;
      --border: #33383e; --accent: #6ea0ff; --warn-bg: #3a3116; --warn-text: #f2d68a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 16px; background: var(--bg); color: var(--text);
    font: 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  main { max-width: 1200px; margin: 0 auto; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 15px; margin: 0 0 8px; }
  .meta { color: var(--muted); font-size: 12px; margin: 4px 0 0; overflow-wrap: anywhere; }
  button, input {
    font: inherit; padding: 6px 10px; border-radius: 6px;
    border: 1px solid var(--border); background: var(--panel); color: var(--text);
  }
  button { cursor: pointer; padding: 6px 14px; }
  button:hover, input:focus { border-color: var(--accent); outline: none; }
  form.filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin: 16px 0 0; }
  form.filters label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
  form.filters input[type=text] { width: 12em; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: 12px; margin: 20px 0 12px; }
  .tile { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; }
  .tile .label { color: var(--muted); font-size: 12px; }
  .tile .value { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .tile .sub { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .note { background: var(--warn-bg); color: var(--warn-text); border-radius: 6px; padding: 8px 12px; margin: 0 0 12px; }
  .note[hidden], .error[hidden], section[hidden] { display: none; }
  .error { color: #d1242f; margin: 12px 0; }
  .tables { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 16px; }
  .tile, section { min-width: 0; }
  section { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; overflow-x: auto; }
  section.wide { margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: right; font-variant-numeric: tabular-nums; }
  th.text, td.text { text-align: left; overflow-wrap: anywhere; }
  th { color: var(--muted); font-weight: 500; font-size: 12px; }
  tr:last-child td { border-bottom: 0; }
  .empty { color: var(--muted); }
  .small { color: var(--muted); font-size: 12px; margin: 8px 0 0; }
  button.link { border: 0; background: none; padding: 0; color: var(--accent); text-align: left; font: inherit; overflow-wrap: anywhere; }
  button.link:hover { text-decoration: underline; }
</style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>Usage Tracker</h1>
      <p class="meta" id="meta">Loading…</p>
    </div>
    <button id="refresh" type="button">Refresh</button>
  </header>
  <form class="filters" id="filters">
    <label>Story <input id="f-story" type="text" placeholder="e.g. PROJ-12" autocomplete="off"></label>
    <label>Branch <input id="f-branch" type="text" placeholder="e.g. chore/x" autocomplete="off"></label>
    <label>From <input id="f-from" type="date"></label>
    <label>To <input id="f-to" type="date"></label>
    <button type="submit">Apply</button>
    <button id="f-clear" type="button">Clear</button>
  </form>
  <p class="error" id="error" hidden></p>
  <div class="tiles" id="tiles"></div>
  <p class="note" id="unknown" hidden></p>
  <section class="wide" id="work" hidden></section>
  <section class="wide" id="runs" hidden></section>
  <div class="tables">
    <section id="by-operation"></section>
    <section id="by-user"></section>
    <section id="by-model"></section>
  </div>
</main>
<script>
  const fmtInt = (n) => Number(n).toLocaleString();
  const fmtCost = (n) => "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const fmtPct = (r) => (r * 100).toFixed(1) + "%";
  const fmtTime = (iso) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  // Every token the requests used: input, output, cache reads and cache writes.
  // Active time: "<1 m", "12 m", "1 h 05 m".
  const fmtDuration = (ms) => {
    const m = Math.round(Number(ms) / 60000);
    if (!(m >= 1)) return "<1 m";
    return m < 60 ? m + " m" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " m";
  };
  const tokens = (s) => s.input_units + s.output_units + (s.cache_read_units || 0) + (s.cache_write_units || 0) + (s.cache_write_long_units || 0);
  const requests = (s) => s.requests || s.calls;
  // In table cells (which wrap inside their section); the Total cost tile splits it in two.
  const costText = (s) => s.unknown_cost_calls > 0
    ? "≥ " + fmtCost(s.cost) + " (" + s.unknown_cost_calls + " unpriced)"
    : fmtCost(s.cost);
  const byId = (id) => document.getElementById(id);
  const value = (id) => String(byId(id).value || "").trim();

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  function tile(label, val, sub) {
    const t = el("div", undefined, "tile");
    t.append(el("div", label, "label"), el("div", val, "value"));
    if (sub) t.append(el("div", sub, "sub"));
    return t;
  }

  // One table builder: columns are [heading, cell(row), isText].
  function table(columns, rows) {
    const t = el("table");
    const head = el("tr");
    for (const [h, , isText] of columns) head.append(el("th", h, isText ? "text" : undefined));
    const thead = el("thead");
    thead.append(head);
    const body = el("tbody");
    for (const row of rows) {
      const tr = el("tr");
      for (const [, cell, isText] of columns) {
        const v = cell(row);
        const td = el("td", typeof v === "string" ? v : undefined, isText ? "text" : undefined);
        if (typeof v !== "string") td.append(v);
        tr.append(td);
      }
      body.append(tr);
    }
    t.append(thead, body);
    return t;
  }

  // One renderer for every breakdown map. The cache-hits column appears only when some
  // record reported a cache hit (imported sessions never do; their cache is in Tokens).
  function renderBreakdown(container, title, keyLabel, breakdown, showHits) {
    container.replaceChildren(el("h2", title));
    const rows = Object.entries(breakdown).sort((a, b) => b[1].cost - a[1].cost || requests(b[1]) - requests(a[1]));
    if (rows.length === 0) {
      container.append(el("p", "Nothing recorded for this view.", "empty"));
      return;
    }
    const columns = [
      [keyLabel, (r) => r[0], true],
      ["Requests", (r) => fmtInt(requests(r[1]))],
      ["Tokens", (r) => fmtInt(tokens(r[1]))],
      ["Cost", (r) => costText(r[1])],
    ];
    if (showHits) columns.push(["Cache hits", (r) => fmtInt(r[1].cache_hits) + " (" + fmtPct(r[1].cache_hit_rate) + ")"]);
    container.append(table(columns, rows));
  }

  const people = (list) => (list && list.length ? list.join(", ") : "(unknown)");

  // Opens one story or branch: fills the filter and loads it.
  function openWork(w) {
    byId("f-story").value = w.kind === "story" ? w.key : "";
    byId("f-branch").value = w.kind === "branch" ? w.key : "";
    syncUrl();
    load();
  }

  function workKey(w) {
    if (w.kind === "none") return w.key;
    const b = el("button", w.key, "link");
    b.type = "button";
    b.title = w.kind === "story" ? "Open story " + w.key : "Open branch " + w.key;
    b.addEventListener("click", () => openWork(w));
    return b;
  }

  // The work list, shown when the view isn't already one story or branch.
  function renderWork(summary) {
    const container = byId("work");
    const work = summary.work || [];
    container.hidden = Boolean(summary.story || summary.branch_name) || work.length === 0;
    if (container.hidden) return;
    container.replaceChildren(el("h2", "Stories & branches"));
    container.append(table([
      ["Story / branch", workKey, true],
      ["People", (w) => people(w.users), true],
      ["Skill runs", (w) => fmtInt(w.runs)],
      ["Started", (w) => fmtTime(w.started_at), true],
      ["Last activity", (w) => fmtTime(w.last_ts), true],
      ["Active time", activeText],
      ["Tokens", (w) => fmtInt(tokens(w.stats))],
      ["Cost", (w) => costText(w.stats)],
    ], work));
    container.append(el("p", "Open a story or branch for its timeline."
      + (work.some((w) => w.kind === "none") ? ' "(no branch)" is work from sessions started outside a git repo.' : "")
      + (work.some((w) => w.span_only_records) ? ' "≤" marks a time that includes older records timed by their whole span.' : "")
      + " Active time adds sessions up, so two sessions open at once both count.", "small"));
  }

  function renderRuns(summary) {
    const container = byId("runs");
    const one = Boolean(summary.story || summary.branch_name);
    // One story or branch: a timeline, oldest first. Otherwise the most recent runs first.
    const runs = (summary.runs || []).slice();
    if (one) runs.sort((a, b) => (Date.parse(a.started_at) || 0) - (Date.parse(b.started_at) || 0));
    container.hidden = runs.length === 0;
    if (container.hidden) return;
    container.replaceChildren(el("h2", one ? "Timeline" : "Skill runs"));
    const columns = one
      ? [
          ["Start", (r) => fmtTime(r.started_at), true],
          ["End", (r) => fmtTime(r.last_ts), true],
          ["Skill", (r) => r.operations.join(", "), true],
          ["Model", (r) => r.models.join(", "), true],
          ["Person", (r) => people(r.users), true],
          ["Active time", activeText],
        ]
      : [
          ["Date", (r) => fmtTime(r.last_ts), true],
          ["Skill", (r) => r.operations.join(", "), true],
          ["Model", (r) => r.models.join(", "), true],
          ["Person", (r) => people(r.users), true],
          ["Branch", (r) => r.branches.join(", "), true],
        ];
    columns.push(
      ["Requests", (r) => fmtInt(requests(r.stats))],
      ["Tokens", (r) => fmtInt(tokens(r.stats))],
      ["Cost", (r) => costText(r.stats)],
    );
    container.append(table(columns, runs));
    const total = summary.runs_total || runs.length;
    container.append(el("p", total > runs.length
      ? "Most recent " + runs.length + " of " + total + " runs" + (one ? "; the earliest " + (total - runs.length) + " are not shown" : "") + ". Narrow the dates to see older ones."
      : total + " run" + (total === 1 ? "" : "s") + ". A run is one skill in one session"
        + (one ? '; "(no skill)" is work outside a skill.' : "; Date is its last request."), "small"));
  }

  // Active time is summed over the work items (every record belongs to exactly one).
  function activeTotal(summary) {
    return (summary.work || []).reduce((n, w) => n + (w.active_ms || 0), 0);
  }
  function spanOnlyTotal(summary) {
    return (summary.work || []).reduce((n, w) => n + (w.span_only_records || 0), 0);
  }
  // "≤ " marks a time that includes older records timed by their whole span (an upper bound).
  const activeText = (x) => (x.span_only_records ? "≤ " : "") + fmtDuration(x.active_ms);

  function render(summary) {
    const t = summary.totals;
    const inputSide = t.input_units + (t.cache_read_units || 0) + (t.cache_write_units || 0) + (t.cache_write_long_units || 0);
    const written = (t.cache_write_units || 0) + (t.cache_write_long_units || 0);
    const cacheTile = (t.cache_read_units || written)
      ? tile("Prompt cache", fmtPct(inputSide ? t.cache_read_units / inputSide : 0),
          "of input tokens read from cache · " + fmtInt(written) + " written")
      : tile("Cache-hit rate", fmtPct(t.cache_hit_rate), fmtInt(t.cache_hits) + " hits");
    byId("tiles").replaceChildren(
      tile("Requests", fmtInt(requests(t)), fmtInt(t.calls) + " record" + (t.calls === 1 ? "" : "s") + (t.errors ? " · " + fmtInt(t.errors) + " with errors" : "")),
      // The unpriced count goes on the sub line, so the value stays short on a phone.
      tile("Total cost", (t.unknown_cost_calls ? "≥ " : "") + fmtCost(t.cost),
        t.unknown_cost_calls ? fmtInt(t.unknown_cost_calls) + " unpriced record" + (t.unknown_cost_calls === 1 ? "" : "s") + " not in the total" : ""),
      tile("Tokens", fmtInt(tokens(t)), fmtInt(t.input_units) + " in · " + fmtInt(t.output_units) + " out"
        + ((t.cache_read_units || written) ? " · cache " + fmtInt(t.cache_read_units || 0) + " read, " + fmtInt(written) + " written" : "")),
      cacheTile,
      tile("Active time", (spanOnlyTotal(summary) ? "≤ " : "") + fmtDuration(activeTotal(summary)),
        fmtInt(Object.keys(summary.by_user || {}).filter((u) => u !== "(unknown)").length) + " named people · "
          + (spanOnlyTotal(summary)
            ? "includes " + fmtInt(spanOnlyTotal(summary)) + " older record" + (spanOnlyTotal(summary) === 1 ? "" : "s") + " timed by their whole span, idle time included"
            : "estimate, idle gaps over 15 min left out")),
    );
    const unknown = byId("unknown");
    unknown.hidden = t.unknown_cost_calls === 0;
    unknown.textContent = t.unknown_cost_calls === 1
      ? "1 record has an unknown cost (its model has no price in the rate table) and is not included in the total cost."
      : fmtInt(t.unknown_cost_calls) + " records have an unknown cost (their model has no price in the rate table) and are not included in the total cost.";
    renderWork(summary);
    renderRuns(summary);
    const showHits = t.cache_hits > 0;
    renderBreakdown(byId("by-operation"), "By skill / operation", "Skill / operation", summary.by_operation, showHits);
    renderBreakdown(byId("by-user"), "By person", "Person", summary.by_user || {}, showHits);
    renderBreakdown(byId("by-model"), "By model", "Model", summary.by_model, showHits);
    const parts = [summary.log_file, "updated " + new Date(summary.generated_at).toLocaleString()];
    if (summary.story) parts.push("story " + summary.story);
    else if (summary.branch_name) parts.push("branch " + summary.branch_name);
    else if (summary.branch_pattern) parts.push("branch " + summary.branch_pattern);
    if (value("f-from") || value("f-to")) parts.push((value("f-from") || "start") + " to " + (value("f-to") || "now"));
    if (summary.skipped_lines) parts.push(summary.skipped_lines + " unreadable line(s) skipped");
    byId("meta").textContent = parts.join(" · ");
  }

  // Dates are the viewer's local days: From is local midnight, To includes the whole day.
  function localDay(date, addDays) {
    const m = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(date);
    if (!m) return "";
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + addDays).toISOString();
  }

  function query() {
    // limit=0: the page doesn't show individual records, only totals and runs.
    const p = new URLSearchParams({ limit: "0" });
    if (value("f-story")) p.set("story", value("f-story"));
    if (value("f-branch")) p.set("branch_name", value("f-branch"));
    if (value("f-from")) p.set("since", localDay(value("f-from"), 0));
    if (value("f-to")) p.set("until", localDay(value("f-to"), 1));
    return p.toString();
  }

  // The filters are kept in the page URL (?story=&branch=&from=&to=) so a view can be bookmarked.
  function syncUrl() {
    if (typeof history === "undefined" || typeof location === "undefined") return;
    const p = new URLSearchParams();
    if (value("f-story")) p.set("story", value("f-story"));
    if (value("f-branch")) p.set("branch", value("f-branch"));
    if (value("f-from")) p.set("from", value("f-from"));
    if (value("f-to")) p.set("to", value("f-to"));
    const s = p.toString();
    history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
  }

  function readUrl() {
    if (typeof location === "undefined") return;
    const p = new URLSearchParams(location.search);
    byId("f-story").value = p.get("story") || "";
    byId("f-branch").value = p.get("branch") || "";
    byId("f-from").value = p.get("from") || "";
    byId("f-to").value = p.get("to") || "";
  }

  // On an error the old figures are removed, so a failed filter never looks like its result.
  function clearView() {
    for (const id of ["tiles", "work", "runs", "by-operation", "by-user", "by-model"]) byId(id).replaceChildren();
    byId("work").hidden = true;
    byId("runs").hidden = true;
    byId("unknown").hidden = true;
  }

  async function load() {
    const error = byId("error");
    try {
      if (value("f-from") && value("f-to") && value("f-to") < value("f-from")) {
        throw new Error("To is before From");
      }
      if (value("f-story") && value("f-branch")) {
        throw new Error("Give a story or a branch, not both");
      }
      const res = await fetch("usage/summary?" + query(), { cache: "no-store" });
      let body = null;
      try {
        body = await res.json();
      } catch {
        // Not JSON (e.g. a proxy's error page): fall back to the status below.
      }
      if (!res.ok || body === null) throw new Error(body && body.error ? body.error : "HTTP " + res.status);
      render(body);
      error.hidden = true;
    } catch (e) {
      clearView();
      error.textContent = "Could not load the usage summary: " + e.message;
      error.hidden = false;
    }
  }

  // Refresh, Apply and Clear all keep the page URL in step with what is on screen.
  byId("refresh").addEventListener("click", () => {
    syncUrl();
    load();
  });
  byId("filters").addEventListener("submit", (e) => {
    e.preventDefault();
    syncUrl();
    load();
  });
  byId("f-clear").addEventListener("click", () => {
    byId("f-story").value = "";
    byId("f-branch").value = "";
    byId("f-from").value = "";
    byId("f-to").value = "";
    syncUrl();
    load();
  });
  readUrl();
  load();
</script>
</body>
</html>
`;

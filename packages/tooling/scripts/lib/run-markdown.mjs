// Run analyzer: the markdown digest (<App|all>-run-analysis.md).
// Part of igs-analyze-run (scripts/analyze-run.mjs); moved out of it for its size (IGS
// review AR-165, AR165-029), the code unchanged.
import { toPosix } from "./run-errors.mjs";

export const code = (s) => (s == null || s === "" ? "—" : `\`${String(s).replace(/`/g, "'")}\``);
/** `code` for a table cell, where a "|" would end the cell. */
export const cell = (s) => code(s).replace(/\|/g, "\\|");
export const loc = (f) => (f ? `${f.fn ? `${f.fn} — ` : ""}${f.file}:${f.line}` : null);
export const valueText = (v) =>
  v?.businessFunction ? `${v.businessFunction} → ${v.field ?? v.expression}` : null;

/**
 * The "Since the last run" section (--history, lib/run-history.mjs), as lines; none without one.
 * @param {object | undefined} history - the digest's `history`
 * @returns {string[]} the lines
 */
export function sinceLastRun(history) {
  if (!history) return [];
  const md = ["## Since the last run", ""];
  if (!history.previousRuns) {
    md.push("First run in the history: nothing to compare with yet.", "");
    return md;
  }
  const keys = (xs) => (xs.length ? xs.map((k) => code(k)).join(", ") : "none");
  md.push(
    `Compared with the last ${history.previousRuns} run(s) in the history.`,
    "",
    `- **New failures (${history.newFailures.length}):** ${keys(history.newFailures)}`,
    `- **Still failing (${history.stillFailing.length}):** ${
      history.stillFailing.length
        ? history.stillFailing.map((s) => `${code(s.key)} ${s.runs} runs in a row`).join(", ")
        : "none"
    }`,
    `- **Fixed since the last run (${history.fixed.length}):** ${keys(history.fixed)}`,
  );
  if (history.flaky.length)
    md.push(
      `- **Flaky (${history.flaky.length}):** ${history.flaky
        .map(
          (f) =>
            `${code(f.key)} ${f.inLast10} of the last ${Math.min(10, history.previousRuns + 1)} runs`,
        )
        .join(", ")}`,
    );
  md.push("");
  return md;
}

/**
 * The markdown digest of a run, as lines.
 * @param {object} ctx - the analyzer's results (scripts/analyze-run.mjs)
 * @returns {{ md: string[], title: string }} the lines, and the title the files are named by
 */
export function renderMarkdown(ctx) {
  const { opts, failures, newFailures, knownDefects, summary, byCategory, bySpec, byTag, digest } =
    ctx;
  const md = [];
  const title = opts.app ?? "all";
  md.push(`# Run analysis — ${title}`, "");
  md.push(
    `_Generated ${digest.generatedAt} by \`igs-analyze-run\` from \`${opts.results}\`. Facts only — each P1/P2 goes to \`igs-diagnose-failure\` for the cause._`,
    "",
  );
  md.push("## Summary", "");
  md.push("| Total | Passed | Failed | Broken | Skipped | Flaky | Self-healed | Duration |");
  md.push("| ----- | ------ | ------ | ------ | ------- | ----- | ----------- | -------- |");
  md.push(
    `| ${summary.total} | ${summary.passed} | ${summary.failed} | ${summary.broken} | ${summary.skipped} | ${summary.flaky} | ${summary.healed} | ${(summary.durationMs / 1000).toFixed(1)} s |`,
    "",
  );
  if (summary.unreadableFiles)
    md.push(
      `> ${summary.unreadableFiles} result file(s) could not be parsed and were skipped.`,
      "",
    );
  if (summary.flaky || summary.healed)
    md.push(
      "> Flaky and self-healed tests are **not** counted as passed: a pass on retry or on a healed locator is a signal, not a green.",
      "",
    );

  if (knownDefects.length)
    md.push(
      `> ${knownDefects.length} failed test(s) carry a \`known-defect\` label: they are listed under "Known defects", apart from the new failures, and still count as failed.`,
      "",
    );

  md.push(...sinceLastRun(digest.history));

  if (failures.length) {
    if (newFailures.length)
      md.push(
        "## Where the failures concentrate",
        "",
        `- **Category:** ${Object.entries(byCategory)
          .map(([k, v]) => `${k} ${v}`)
          .join(" · ")}`,
        `- **Spec file:** ${Object.entries(bySpec)
          .map(([k, v]) => `${code(k)} ${v}`)
          .join(" · ")}`,
      );
    if (Object.keys(byTag).length)
      md.push(
        `- **Tag:** ${Object.entries(byTag)
          .map(([k, v]) => `@${k} ${v}`)
          .join(" · ")}`,
      );
    md.push("");
    if (digest.groups.length) {
      md.push("## Shared signatures (P1 systemic candidates)", "");
      for (const g of digest.groups)
        md.push(`- ${code(g.signature)} — ${g.tests.length} tests: ${g.tests.join(", ")}`);
      md.push("");
    }
    const header = [
      "| P | Test | Category | Manual step | Failed in | Business Function | Page Object | Locator |",
      "| - | ---- | -------- | ----------- | --------- | ----------------- | ----------- | ------- |",
    ];
    const row = (f) =>
      `| ${f.priority} | ${cell(f.id ?? f.name)} | ${f.category} | ${cell(f.where.manualStep)} | ${f.where.surfacedIn} | ${cell(loc(f.where.businessFunction) ?? valueText(f.where.valueFrom))} | ${cell(loc(f.where.pageObject))} | ${cell(f.where.locator)} |`;
    if (newFailures.length) md.push("## Failures", "", ...header, ...newFailures.map(row), "");
    if (knownDefects.length)
      md.push(
        "## Known defects (failed, labelled `known-defect` — not new failures)",
        "",
        ...header,
        ...knownDefects.map(row),
        "",
        ...knownDefects.map((f) => `- ${code(f.id ?? f.name)} — ${f.knownDefect}`),
        "",
      );
    for (const f of failures) {
      md.push(`### ${f.priority} · ${f.id ?? "(no test case ID)"} · ${f.name}`, "");
      md.push(
        `- **Spec:** ${code(f.spec)} · app ${code(f.app)} · status \`${f.status}\` · ${f.attempts} attempt(s) · ${f.reason}`,
      );
      md.push(`- **Error (${f.category}):** ${code(f.message)}`);
      if (f.where.check) md.push(`- **Check:** ${f.where.check}`);
      if (f.expected || f.received)
        md.push(`- **Expected:** ${code(f.expected)} · **Received:** ${code(f.received)}`);
      const v = f.where.valueFrom;
      if (v?.businessFunction) {
        md.push(
          `- **Value came from:** ${code(valueText(v))} — assigned at ${code(v.assignedAt)}${v.via.length ? `, through ${v.via.map(code).join(" → ")}` : ""}`,
        );
      } else if (v?.expression) {
        md.push(`- **Value asserted:** ${code(v.expression)} — not traced to a Business Function`);
      }
      md.push(
        `- **Step path:** ${f.where.stepPath.length ? f.where.stepPath.map(code).join(" → ") : "—"}`,
      );
      md.push(
        `- **Code path (innermost first):** ${
          [
            ["PO", f.where.pageObject],
            ["BF", f.where.businessFunction],
            ["test", f.where.test],
            ["util", f.where.utility],
          ]
            .filter(([, v]) => v)
            .map(([k, v]) => `${k} ${code(loc(v))}`)
            .join(" ← ") || "—"
        }`,
      );
      if (f.evidence.length)
        md.push(
          `- **Evidence:** ${f.evidence.map((e) => `${e.name} ${code(toPosix(e.file))}`).join(" · ")}`,
        );
      if (f.healing.length)
        md.push(`- **Self-healing:** ${f.healing.map((h) => code(h.name)).join(" · ")}`);
      if (f.logTail.length)
        md.push(
          "- **Last log lines:**",
          "",
          "  ```text",
          ...f.logTail.map((l) => `  ${l}`),
          "  ```",
        );
      if (f.gaps.length) md.push(`- **Not recorded:** ${f.gaps.join(", ")}`);
      md.push("");
    }
  }
  if (digest.flaky.length) {
    md.push("## Flaky (failed, then passed on retry)", "");
    for (const t of digest.flaky)
      md.push(`- ${code(t.name)} — ${code(t.spec)} · ${t.attempts} attempts`);
    md.push("");
  }
  if (digest.healed.length) {
    md.push("## Self-healed (passed on a locator the Page Object does not have — not a pass)", "");
    for (const t of digest.healed) md.push(`- ${code(t.name)} — ${code(t.spec)}`);
    md.push("");
  }
  if (digest.loggingGaps.length) {
    md.push("## Logging gaps — evidence this run did not record", "");
    for (const g of digest.loggingGaps)
      md.push(`- **${g.gap}** (${g.failures} failure(s)) — ${g.advice}`);
    md.push("");
  }
  return { md, title };
}

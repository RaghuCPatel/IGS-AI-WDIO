// kit/master-prompt.json lists what the kit cites from the master prompt. These tests keep that
// list equal to the kit's real citations, check that the kit's own (shared, mobile decision E2)
// prompt holds every item, and check the checker.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkMasterPrompt, masterPromptContract } from "../bin/master-prompt.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNC = path.join(ROOT, "bin", "sync-kit.mjs");

const walk = (dir, prefix = "") =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    return d.isDirectory() ? walk(path.join(dir, d.name), rel) : [rel];
  });

/** The rendered files that cite the master prompt: every kit file except the shared master
 * prompt itself (mobile E2), whose § refs are its own. The shared test-data strategy is a citing
 * file like any other. */
const citingFiles = (outDir, cfg) => walk(outDir).filter((rel) => rel !== cfg.masterPrompt);

/** Every § the rendered kit attributes to the master prompt: a § ref belongs to the last doc
 * named before it on the same line (`X.md`, `X.sh`, or the words "master prompt"). */
function citedSections(outDir, masterPrompt, files) {
  const mp = masterPrompt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const token = new RegExp(
    `(${mp}|[Mm]aster [Pp]rompt|[\\w./-]+\\.(?:md|ts|sh|json|yaml))|§(\\d+(?:\\.\\d+)*)`,
    "g",
  );
  const cited = new Set();
  for (const rel of files) {
    for (const line of fs.readFileSync(path.join(outDir, rel), "utf8").split("\n")) {
      let doc = null;
      for (const m of line.matchAll(token)) {
        if (m[1]) doc = m[1];
        else if (doc === masterPrompt || /^master prompt$/i.test(doc ?? "")) cited.add(m[2]);
      }
    }
  }
  return cited;
}

const sortIds = (ids) => [...ids].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

for (const file of fs.readdirSync(path.join(ROOT, "examples"))) {
  const configPath = path.join(ROOT, "examples", file);
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
  test(`${cfg.repoName}: the checklist equals the sections the kit cites`, () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "mp-cite-"));
    try {
      execFileSync(process.execPath, [SYNC, "--config", configPath, "--out", out], {
        stdio: "pipe",
      });
      const listed = masterPromptContract(cfg.runner, cfg.platform).sections.map((s) => s.id);
      assert.deepEqual(
        sortIds(citedSections(out, cfg.masterPrompt, citingFiles(out, cfg))),
        sortIds(listed),
      );
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
  test(`${cfg.repoName}: the kit's shared master prompt holds every cited section and rule`, () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "mp-own-"));
    try {
      execFileSync(process.execPath, [SYNC, "--config", configPath, "--out", out], {
        stdio: "pipe",
      });
      const text = fs.readFileSync(path.join(out, cfg.masterPrompt), "utf8");
      assert.deepEqual(checkMasterPrompt(text, cfg.runner, cfg.platform), []);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
}

/** A master prompt that meets the runner's checklist exactly. */
function goodPrompt(runner) {
  const { sections, rules } = masterPromptContract(runner);
  return sections
    .map(({ id, topic }) =>
      id.includes(".")
        ? `### ${id} ${topic}\n\ntext\n`
        : `## SECTION ${id}: ${topic.toUpperCase()}\n\n${id === "2" ? rules.map((r) => `| ${r} | rule |`).join("\n") : "text"}\n`,
    )
    .join("\n");
}

for (const runner of ["webdriverio"]) {
  test(`${runner}: a prompt with every section and rule passes`, () => {
    assert.deepEqual(checkMasterPrompt(goodPrompt(runner), runner), []);
  });

  test(`${runner}: a missing section fails`, () => {
    const text = goodPrompt(runner).replace(/^## SECTION 14:.*$/m, "## SECTION 15: OTHER");
    assert.deepEqual(checkMasterPrompt(text, runner), ["§14 (validation checklist): no heading"]);
  });

  test(`${runner}: a renumbered section fails on its topic`, () => {
    // e.g. a repo inserts a section and 6.4 now holds something else (every list has a 6.4)
    const text = goodPrompt(runner).replace(/^### 6\.4 .*$/m, "### 6.4 Something else");
    const { topic } = masterPromptContract(runner).sections.find((s) => s.id === "6.4");
    assert.deepEqual(checkMasterPrompt(text, runner), [
      `§6.4: heading "### 6.4 Something else" does not mention "${topic}"`,
    ]);
  });

  test(`${runner}: a rule outside §2 fails`, () => {
    const text =
      goodPrompt(runner).replace(/^\| R17 \| rule \|$/m, "") + "\n## SECTION 99: X\nR17\n";
    assert.deepEqual(checkMasterPrompt(text, runner), ["§2: rule R17 missing"]);
  });
}

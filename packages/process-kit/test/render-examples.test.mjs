// Renders the kit for every example config and asserts each output file is fully rendered
// and carries no Playwright API, web layout or previous-project values.
// Run: npm test -w @igs/mobile-kit
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SYNC = path.join(ROOT, "bin", "sync-kit.mjs");

// Text that must never appear in a render: Playwright's API, waits, auth and spec structure;
// the web repos' layout; a previous project's names; a branch name other than the config's;
// or tool-call markup left over from writing a file.
const FORBIDDEN = [
  /Playwright/,
  /playwright/,
  /\bpage\.(locator|click|fill)/,
  /getBy[A-Z]/,
  /`test\(\)`/,
  /networkidle/,
  /genericWaitForVisible/,
  /auth\.setup/,
  /test\.step/,
  /page: Page/,
  /\.auth\//,
  /apps\/<App>\/tests\//,
  /pageobjects\//,
  /\bASB\b|ASB[A-Z_<]|IGS0|AIIMS|@ePro|@Aura|[Aa]dvantage[- ]?e[Cc]linical/,
  /`main`/,
  /<\/?(invoke|content|parameter)\b/,
];
// Narrow exceptions: [file, pattern, where]. The gate's comments explain why three checks are
// disabled by naming Playwright's equivalents; the word is allowed there, in `#` comment lines
// only (Playwright APIs stay forbidden everywhere).
const ALLOWED = [/Playwright/, /networkidle/, /\.auth\//].map((re) => [
  "audit/scripts/automation-review.sh",
  re,
  (line) => /^\s*#/.test(line),
]);
const allowedLines = (rel, re, text) => {
  const rule = ALLOWED.find(([f, p]) => f === rel && p.source === re.source);
  return rule
    ? text
        .split("\n")
        .filter((line) => !rule[2](line))
        .join("\n")
    : text;
};
// The Zephyr prompt (and its JIRA_AUTH_TOKEN step) is cited only when the config uses the
// default reference; a repo-owned reference is cited by path only.
const zephyrPromptForbidden = (cfg) =>
  cfg.zephyrReference ? [/zephyr-create-testcase/, /the Zephyr prompt/, /JIRA_AUTH_TOKEN/] : [];
// A web repo (`platform: "web"`) drives a desktop browser: no device API or helper in its render.
const webForbidden = (cfg) =>
  cfg.platform === "web"
    ? [
        /resetAppUnderTest/,
        /AppHelper/,
        /PlatformHelper/,
        /LOCATORS\[getPlatform/,
        /UiSelector/,
        /XCUIElement/,
        /android\.widget/,
        /~accessibility/,
        /createWdioConfig\b/,
        /enter the PIN/,
      ]
    : [];
// Rationale docs are cited only when the config names their folder.
const rationaleForbidden = (cfg) => (cfg.audit?.rationaleDir === undefined ? [/GapAnalysis/] : []);

// Markdown tables: every row has as many cells as its header. GitHub splits a cell at every
// unescaped `|`, code spans included — so only `\|` is exempt.
const brokenTableRows = (text) => {
  const cells = (line) => line.replace(/\\\|/g, "").split("|").length;
  const bad = [];
  let header = null;
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.startsWith("|")) return void (header = null);
    if (header === null) return void (header = cells(line));
    if (cells(line) !== header) bad.push(i + 1);
  });
  return bad;
};

const walk = (dir, prefix = "") =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    return d.isDirectory() ? walk(path.join(dir, d.name), rel) : [rel];
  });

let failures = 0;
const check = (ok, msg) => {
  if (!ok) {
    failures++;
    console.error(`  ✗ ${msg}`);
  }
};

for (const file of fs.readdirSync(path.join(ROOT, "examples"))) {
  const configPath = path.join(ROOT, "examples", file);
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "sync-kit-"));
  execFileSync(process.execPath, [SYNC, "--config", configPath, "--out", out], { stdio: "pipe" });
  const files = walk(out);
  console.log(`${cfg.repoName} (${cfg.runner}): ${files.length} files`);

  // The story-knowledge templates render for every repo: people create app-knowledge.md and
  // app-behaviour.md from their templates; the fetcher or igs-plan-manual-tests creates
  // story-notes.md, and the planner clarifications.md.
  for (const t of [
    "templates/app-knowledge.md.template",
    "templates/app-behaviour.md.template",
    "templates/story-notes.md.template",
    "templates/clarifications.md.template",
  ]) {
    check(files.includes(t), `${t} not rendered`);
  }

  // The shared standard (mobile decision E2) renders for every repo, and carries no app's name,
  // story keys or people: no repo may see another product's.
  for (const doc of [cfg.masterPrompt, cfg.testDataStrategyDoc]) {
    check(files.includes(doc), `${doc} not rendered`);
    const text = fs.existsSync(path.join(out, doc))
      ? fs.readFileSync(path.join(out, doc), "utf8")
      : "";
    const own = (cfg.apps ?? []).some((a) => a.name === "SampleApp");
    // App names: `igs` alone (not the `@igs/` scope, the `igs-*` package, repo or skill names, or the
    // `igs.author` git key) is the product's, and stays out of an example repo's render.
    // The guard list below holds a previous product's module, app and people names.
    const appNames = own ? [] : [/SampleApp/i, /(?<![@.])\bigs\b(?![-./])/i];
    for (const re of [/Raghu/, /\bVFE\b/, /Okta/, /igs\.com/i, /\bCapture\b/, ...appNames]) {
      check(!re.test(text), `${doc}: contains ${re}`);
    }
  }

  for (const rel of files) {
    const text = fs.readFileSync(path.join(out, rel), "utf8");
    check(!/\[\[[^\]]*\]\]/.test(text), `${rel}: unrendered [[token]]`);
    const skill = rel.match(/^\.github\/skills\/([^/]+)\/SKILL\.md$/);
    if (skill) {
      const tpl = fs.readFileSync(path.join(ROOT, "kit", "skills", skill[1], "SKILL.md"), "utf8");
      if (tpl.includes("[[masterPrompt]]")) {
        check(text.includes(cfg.masterPrompt), `${rel}: master prompt not rendered`);
      }
    }
    for (const re of [
      ...FORBIDDEN,
      ...zephyrPromptForbidden(cfg),
      ...rationaleForbidden(cfg),
      ...webForbidden(cfg),
    ]) {
      check(!re.test(allowedLines(rel, re, text)), `${rel}: contains ${re}`);
    }
    if (rel.endsWith(".md")) {
      const bad = brokenTableRows(text);
      check(!bad.length, `${rel}: table rows with the wrong cell count at lines ${bad}`);
    }
  }
  fs.rmSync(out, { recursive: true, force: true });
}

if (failures) {
  console.error(`❌ ${failures} check(s) failed`);
  process.exit(1);
}
console.log("✅ all example renders clean");

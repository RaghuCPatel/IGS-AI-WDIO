#!/usr/bin/env node
/**
 * sync-kit — render the process kit into a consumer repo.
 *
 * Usage (from the consumer repo root):
 *   npx sync-kit                 write every kit-owned file into the repo
 *   npx sync-kit --check         compare only; exit 1 if any kit-owned file differs (CI drift gate),
 *                                the shared master prompt and test-data strategy included (mobile E2)
 *   npx sync-kit --out <dir>     render into <dir> (same repo-relative layout) only — dry run / review
 *   npx sync-kit --list          print the repo-relative paths the kit owns (e.g. for .prettierignore)
 * Options:
 *   --target <dir>   consumer repo root (default: cwd)
 *   --config <file>  framework config (default: <target>/framework.config.json)
 *
 * What the kit owns (everything else in the repo is never touched or deleted, except the kit's
 * own copies of skills it has renamed — see RETIRED_SKILLS):
 *   kit/skills/<name>/SKILL.md   → .github/skills/<name>/SKILL.md and .claude/skills/<name>/SKILL.md
 *   kit/files/<path>             → <path>
 *   kit/files.<runner>/<path>    → <path>            (the runner's audit gate, master prompt and
 *                                                     test-data strategy; webdriverio only)
 * Platform: the config's `platform` ("mobile", the default, or "web") sets two block flags,
 * [[#mobile]]…[[/mobile]] and [[#web]]…[[/web]], so one kit text serves a mobile (Appium) repo and
 * a desktop-browser repo; a repo without `platform` renders exactly as before (mobile).
 * <path> may itself contain placeholders, e.g. kit/files/[[handoffTemplate]].
 *
 * Template syntax (chosen so it never collides with the skills' own `{{RANDOM}}`):
 *   [[key]] / [[a.b]]            a config value or a derived value (see context())
 *   [[#flag]]…[[/flag]]          kept only when flag is truthy — e.g. [[#hasPathOverrides]],
 *                                [[#zephyrOwnReference]]. A block that fills whole lines disappears
 *                                with its line when dropped.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "kit");
const RUNNERS = {
  webdriverio: {
    runnerName: "WebdriverIO",
    runnerShort: "WDIO",
    testFn: "it()",
    runnerConfigFile: "wdio.conf.ts",
    // The banned wait API, its search pattern, the bounded wait, the auth trust boundary.
    bannedWait: "browser.pause()",
    bannedWaitPattern: "browser\\.pause\\(",
    boundedWait: "genericWaitForDisplayed",
    authBoundary: "the auth/session mechanism",
  },
};
// What the tests drive: a native app through Appium, or a desktop browser (both WebdriverIO).
const PLATFORMS = {
  mobile: { platformLabel: "mobile", appKind: "app" },
  web: { platformLabel: "web", appKind: "web app" },
};
const DEFAULT_ZEPHYR_REFERENCE = "prompts/zephyr-create-testcase.prompt.md";
// The banner every kit-owned shared doc carries (mobile E2): a file without it is a repo's own copy.
const SHARED_DOC_MARKER = "**Shared standard — do not edit in an app repo.**";
const SKILL_DIRS = [".github/skills", ".claude/skills"];
// Skill names before kit 0.19.0 added the `igs-` prefix. sync-kit deletes a repo's old copy of
// one (only when its `name:` line shows it is the kit's), and --check reports it as STALE.
const RETIRED_SKILLS = [
  "analyze-test-run",
  "author-manual-tests",
  "author-test-scripts",
  "close-story",
  "detail-story",
  "diagnose-failure",
  "heal-test-scripts",
  "plan-automation-tests",
  "plan-manual-tests",
  "pr-review",
  "push-to-zephyr",
  "review-manual-tests",
  "review-test-scripts",
];
const REQUIRED = [
  "repoName",
  "productName",
  "runner",
  "masterPrompt",
  "utilitiesDir",
  "specDir",
  "specPathPattern",
  "commands",
  "testDataStrategyDoc",
  "handoffTemplate",
  "defaultBranch",
  "exampleBf",
  "exampleCommit",
  "apps",
];

function parseArgs(argv) {
  const args = { check: false, list: false, out: null, target: process.cwd(), config: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") args.check = true;
    else if (a === "--list") args.list = true;
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--target") args.target = argv[++i];
    else if (a === "--config") args.config = argv[++i];
    else fail(`unknown argument: ${a}`);
  }
  args.target = path.resolve(args.target);
  args.config = path.resolve(args.config ?? path.join(args.target, "framework.config.json"));
  return args;
}

function fail(msg) {
  console.error(`❌ sync-kit: ${msg}`);
  process.exit(2);
}

function validateConfig(cfg) {
  const errs = REQUIRED.filter((k) => cfg[k] === undefined).map((k) => `missing "${k}"`);
  if (cfg.runner && !RUNNERS[cfg.runner])
    errs.push(`runner must be one of ${Object.keys(RUNNERS)}`);
  if (cfg.platform !== undefined && !PLATFORMS[cfg.platform])
    errs.push(`platform must be one of ${Object.keys(PLATFORMS)}`);
  for (const k of ["liveRunApp", "liveRunFeature", "liveRunTest"]) {
    if (typeof cfg.commands?.[k] !== "string") errs.push(`missing "commands.${k}"`);
  }
  if (cfg.commands?.liveRunFeature && !cfg.commands.liveRunFeature.includes("<specPath>")) {
    errs.push("commands.liveRunFeature must contain <specPath>");
  }
  if (cfg.commands?.repoChecks !== undefined && typeof cfg.commands.repoChecks !== "string") {
    errs.push("commands.repoChecks must be a string (a command)");
  }
  if (!/^execute[A-Z]/.test(cfg.exampleBf?.name ?? ""))
    errs.push("exampleBf.name must start with execute");
  if (!/\.ts$/.test(cfg.exampleBf?.file ?? "")) errs.push("exampleBf.file must end in .ts");
  for (const [app, o] of Object.entries(cfg.appPathOverrides ?? {})) {
    if (!o?.spec?.includes("<feature>") || !o?.data?.includes("<feature>")) {
      errs.push(`appPathOverrides.${app} needs spec and data paths containing <feature>`);
    }
  }
  for (const tag of cfg.extraTags ?? []) {
    if (!/^@[A-Za-z0-9_]+$/.test(tag)) errs.push(`extraTags: "${tag}" must look like @Word`);
  }
  if (errs.length) fail(`invalid config:\n  - ${errs.join("\n  - ")}`);
  // A warning, not an error (forward-only, AGENTS.md rule 5): mocha reads `--mochaOpts.grep` as a
  // regex, so a test ID like `[PROJ-12-TC01]` becomes a character class, and the CLI grep turns off
  // splitting across devices. `TC_GREP` takes `[` and `]` literally.
  if (/--mochaOpts\.grep(?:=|\s+)[^\n]*<TEST-ID>/.test(cfg.commands.liveRunTest)) {
    console.error(
      "⚠ commands.liveRunTest greps <TEST-ID> with --mochaOpts.grep, which reads `[PROJ-12-TC01]` " +
        'as a regex class — use TC_GREP="[<TEST-ID>]" (e.g. TC_GREP="[<TEST-ID>]" npx wdio run ' +
        "./config/wdio.conf.ts --spec <spec-file>).",
    );
  }
}

/** Config values plus the derived values templates may reference. */
function context(cfg) {
  const overrides = Object.entries(cfg.appPathOverrides ?? {});
  const list = (kind) => overrides.map(([app, o]) => `${app} → \`${o[kind]}\``).join(", ");
  return {
    ...cfg,
    ...RUNNERS[cfg.runner],
    ...PLATFORMS[cfg.platform ?? "mobile"],
    platform: cfg.platform ?? "mobile",
    // Block flags: [[#mobile]]…[[/mobile]] / [[#web]]…[[/web]].
    mobile: (cfg.platform ?? "mobile") === "mobile",
    web: cfg.platform === "web",
    hasPathOverrides: overrides.length > 0,
    // The repo's own static checks (commands.repoChecks), run by every skill that runs the gates.
    hasRepoChecks: typeof cfg.commands?.repoChecks === "string" && cfg.commands.repoChecks !== "",
    commands: {
      fetchJiraStory: `npx tsx ${cfg.utilitiesDir}/tools/fetch-jira-story.ts`,
      ...cfg.commands,
      liveRunFeature: cfg.commands.liveRunFeature.replace("<specPath>", cfg.specPathPattern),
    },
    // The Zephyr test-case reference doc; the default is a `prompts/` Zephyr prompt, which the
    // skill cites by step. A repo-owned reference (e.g. the Zephyr client's README) is cited by
    // path only.
    zephyrReference: cfg.zephyrReference ?? DEFAULT_ZEPHYR_REFERENCE,
    zephyrPrompt: (cfg.zephyrReference ?? DEFAULT_ZEPHYR_REFERENCE) === DEFAULT_ZEPHYR_REFERENCE,
    zephyrOwnReference:
      (cfg.zephyrReference ?? DEFAULT_ZEPHYR_REFERENCE) !== DEFAULT_ZEPHYR_REFERENCE,
    // C9.2's canonical tags: every app tag plus extraTags, space-separated.
    canonicalTags: [...cfg.apps.map((a) => a.tag).filter(Boolean), ...(cfg.extraTags ?? [])].join(
      " ",
    ),
    // Rationale docs (GapAnalysis, …) only where the config names their folder.
    hasRationaleDocs: cfg.audit?.rationaleDir !== undefined,
    rationaleDocsPath: path.posix.normalize(`audit/${cfg.audit?.rationaleDir ?? ""}`),
    handoffTemplateFile: path.posix.basename(cfg.handoffTemplate),
    // Inline after a feature-level spec path; empty when every app follows the default layout.
    specPathNote: overrides.length ? ` (per-app paths: ${list("spec")})` : "",
    specOverridesList: list("spec"),
    dataOverridesList: list("data"),
    audit: {
      rationaleDir: "",
      rationaleNote: "",
      sessionStateGlob: "",
      ...cfg.audit,
    },
  };
}

function lookup(ctx, key) {
  return key.split(".").reduce((v, k) => (v == null ? undefined : v[k]), ctx);
}

function render(template, ctx, file) {
  let out = template.replace(/\r\n/g, "\n");
  // 1. conditional blocks (no nesting)
  out = out.replace(
    /\[\[#([A-Za-z][A-Za-z0-9.]*)\]\]([\s\S]*?)\[\[\/\1\]\](\n?)/g,
    (match, flag, body, nl, offset, whole) => {
      const v = lookup(ctx, flag);
      if (typeof v !== "boolean") fail(`${file}: unknown block flag [[#${flag}]]`);
      if (v) return body + nl;
      const atLineStart = offset === 0 || whole[offset - 1] === "\n";
      return atLineStart && nl ? "" : nl;
    },
  );
  const stray = out.match(/\[\[[#/][^\]]*\]\]/);
  if (stray) fail(`${file}: unbalanced block tag ${stray[0]}`);
  // 2. placeholders
  out = out.replace(/\[\[([A-Za-z][A-Za-z0-9.]*)\]\]/g, (m, key) => {
    const v = lookup(ctx, key);
    if (v === undefined || typeof v === "object") fail(`${file}: unknown placeholder ${m}`);
    return String(v);
  });
  const left = out.match(/\[\[[^\]]*\]\]/);
  if (left) fail(`${file}: unrendered token ${left[0]}`);
  return out;
}

/** Every file under dir, as posix paths relative to dir. */
function walk(dir, prefix = "") {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    return d.isDirectory() ? walk(path.join(dir, d.name), rel) : [rel];
  });
}

/** [{ dest, body }] — every kit-owned file for this config, repo-relative posix dest. */
function renderKit(ctx) {
  const outputs = [];
  for (const rel of walk(path.join(KIT_DIR, "skills")).filter((f) => f.endsWith("/SKILL.md"))) {
    const body = render(fs.readFileSync(path.join(KIT_DIR, "skills", rel), "utf8"), ctx, rel);
    for (const dir of SKILL_DIRS) outputs.push({ dest: `${dir}/${rel}`, body });
  }
  for (const root of ["files", `files.${ctx.runner}`]) {
    for (const rel of walk(path.join(KIT_DIR, root))) {
      const src = `${root}/${rel}`;
      const dest = render(rel, ctx, `${src} (path)`);
      outputs.push({
        dest,
        body: render(fs.readFileSync(path.join(KIT_DIR, src), "utf8"), ctx, src),
      });
    }
  }
  const dests = outputs.map((o) => o.dest);
  const dup = dests.find((d, i) => dests.indexOf(d) !== i);
  if (dup) fail(`two kit files render to the same path: ${dup}`);
  return outputs.sort((a, b) => a.dest.localeCompare(b.dest));
}

const normalize = (s) => s.replace(/\r\n/g, "\n");

function write(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

/**
 * The repo's copies of retired kit skills: `<skills dir>/<old name>/SKILL.md` whose frontmatter
 * `name:` is that old name. A repo's own skill under another name is never matched.
 */
function retiredSkillFiles(root) {
  const found = [];
  for (const dir of SKILL_DIRS) {
    for (const name of RETIRED_SKILLS) {
      const rel = `${dir}/${name}/SKILL.md`;
      const file = path.join(root, rel);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
      const head = normalize(fs.readFileSync(file, "utf8")).split("\n", 4).join("\n");
      if (new RegExp(`^---\\nname: ${name}\\n`).test(head)) found.push(rel);
    }
  }
  return found;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.config)) fail(`config not found: ${args.config}`);
  const cfg = JSON.parse(fs.readFileSync(args.config, "utf8"));
  validateConfig(cfg);
  const outputs = renderKit(context(cfg));

  if (args.list) {
    for (const { dest } of outputs) console.log(dest);
    return;
  }

  if (args.out) {
    for (const { dest, body } of outputs) write(path.join(path.resolve(args.out), dest), body);
    console.log(`✅ rendered ${outputs.length} kit files for ${cfg.repoName} → ${args.out}`);
    return;
  }

  // The master prompt and test-data strategy are kit-owned (mobile decision E2): the kit's tests
  // check the prompt against kit/master-prompt.json, and a local edit shows below as DIFFERS.
  let drift = 0;
  for (const { dest, body } of outputs) {
    const file = path.join(args.target, dest);
    const current = fs.existsSync(file) ? normalize(fs.readFileSync(file, "utf8")) : null;
    if (current === body) continue;
    if (args.check) {
      drift++;
      console.log(`${current === null ? "MISSING" : "DIFFERS"}  ${dest}`);
    } else {
      // A repo's own copy of a now-shared doc (mobile E2) is replaced once: say so, so its
      // app-specific content is moved to app-knowledge.md §5 / tech-stack.md (git keeps the old).
      const shared = [cfg.masterPrompt, cfg.testDataStrategyDoc].includes(dest);
      if (shared && current !== null && !current.includes(SHARED_DOC_MARKER)) {
        console.error(
          `⚠ ${dest}: replacing this repo's own copy with the kit's shared standard — move any ` +
            "app-specific content to apps/<App>/app-knowledge.md §5 or tech-stack.md (old copy: git history).",
        );
      }
      write(file, body);
      console.log(`wrote    ${dest}`);
    }
  }
  for (const rel of retiredSkillFiles(args.target)) {
    if (args.check) {
      drift++;
      console.log(`STALE    ${rel}`);
    } else {
      const file = path.join(args.target, rel);
      fs.rmSync(file);
      const dir = path.dirname(file);
      if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
      console.log(`removed  ${rel} (renamed to igs-*)`);
    }
  }
  if (args.check) {
    if (drift) {
      console.error(
        `❌ ${drift}/${outputs.length} kit files drift from the kit — run \`npx sync-kit\` and commit.`,
      );
    }
    if (drift) process.exit(1);
    console.log(`✅ ${outputs.length} kit files match the kit (${cfg.repoName}).`);
  }
}

main();

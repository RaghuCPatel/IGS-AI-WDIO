// igs-usage's commands that need nothing of the CLI's own state but what they are given:
// the current branch, install-hook, and story-total with its formatters. Used by igs-usage.mjs;
// moved out of it for its size (IGS review AR-165, AR165-029), unchanged apart from
// runStoryTotal's parameter (the parsed options and the usage text it reads).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { findStoryDir, totalAllStoriesUsage, totalStoryUsage } from "../dist/index.mjs";

/** The branch checked out in the current directory, or undefined (detached head, not a repo). */
export function currentBranch() {
  try {
    const b = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return b === "" || b === "HEAD" ? undefined : b;
  } catch {
    return undefined;
  }
}

/** `install-hook`: adds (or with `--remove`, takes out) the pre-commit step; safe to repeat. */
export function installHook(remove) {
  const HOOK_START = "# >>> igs-usage snapshot (managed by igs-usage install-hook) >>>";
  const HOOK_END = "# <<< igs-usage snapshot <<<";
  const HOOK_BLOCK = [
    HOOK_START,
    'if [ "$IGS_USAGE_SNAPSHOT" != "off" ]; then',
    "  npx --no-install igs-usage snapshot --from-branch --import --quiet --stage || true",
    "fi",
    HOOK_END,
  ].join("\n");
  const husky = path.resolve(".husky");
  let file;
  if (fs.existsSync(husky) && fs.statSync(husky).isDirectory()) {
    file = path.join(husky, "pre-commit");
  } else {
    try {
      file = path.resolve(
        execFileSync("git", ["rev-parse", "--git-path", "hooks/pre-commit"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim(),
      );
    } catch {
      console.error("install-hook: not in a git repository");
      process.exit(1);
    }
  }
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
  const start = existing.indexOf(HOOK_START);
  const end = existing.indexOf(HOOK_END);
  const has = start !== -1 && end > start;
  const without = has
    ? (existing.slice(0, start) + existing.slice(end + HOOK_END.length)).replace(/\n{3,}/g, "\n\n")
    : existing;
  let next;
  if (remove) {
    if (!has) {
      console.log(`install-hook: no igs-usage step in ${file}`);
      return;
    }
    next = without.replace(/\n+$/, "\n");
  } else {
    const base =
      without === "" && !file.includes(`${path.sep}.husky${path.sep}`) ? "#!/bin/sh\n" : without;
    // Kept where it was when it already exists, otherwise added at the end (after lint-staged).
    next = has
      ? existing.slice(0, start) + HOOK_BLOCK + existing.slice(end + HOOK_END.length)
      : `${base.replace(/\n*$/, base === "" ? "" : "\n")}${HOOK_BLOCK}\n`;
  }
  if (next === existing) {
    console.log(`install-hook: ${file} is already up to date`);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  try {
    fs.chmodSync(file, 0o755);
  } catch {
    // Not every file system has an execute bit (Windows); git records it from the index there.
  }
  console.log(`install-hook: ${remove ? "removed the step from" : "wrote the step to"} ${file}`);
}

/** `story-total`: one story's total, or with `--all` every story's row and the grand total. */
export function runStoryTotal({ values, USAGE }) {
  const FORMATS = ["json", "table", "csv"];
  const format = values.format ?? "json";
  if (!FORMATS.includes(format)) {
    console.error(`story-total: --format must be one of ${FORMATS.join(", ")}, got "${format}"`);
    process.exit(2);
  }
  if (values.all === true) {
    if (values.story !== undefined || values.dir !== undefined) {
      console.error(`story-total: --all can't be combined with --story or --dir\n\n${USAGE}`);
      process.exit(2);
    }
    const all = totalAllStoriesUsage(process.cwd());
    if (format === "json") console.log(JSON.stringify(all, null, 2));
    else console.log(formatAllStories(all, format));
    return;
  }
  const story = values.story?.trim();
  if (!story) {
    console.error(`story-total needs --story or --all\n\n${USAGE}`);
    process.exit(2);
  }
  if (format !== "json") {
    console.error("story-total: --format table|csv is for --all; one story prints JSON");
    process.exit(2);
  }
  const dir = values.dir ?? findStoryDir(process.cwd(), story);
  if (!dir) {
    console.error(`story-total: no folder for ${story} under apps/*/test-artifacts (give --dir)`);
    process.exit(1);
  }
  console.log(JSON.stringify(totalStoryUsage(dir, story), null, 2));
}

function hours(ms) {
  return `${(ms / 3600000).toFixed(1)} h`;
}
function dollars(n) {
  return `$${n.toFixed(2)}`;
}
function day(ts) {
  return ts ? ts.slice(0, 10) : "";
}

/** The all-stories list as a fixed-width table or CSV; a cost with unpriced records reads `≥`. */
function formatAllStories(all, format) {
  const rows = all.stories.map((s) => [
    s.story,
    s.app,
    String(s.people),
    s.users.join("; "),
    (s.unknown_cost_calls > 0 ? "≥" : "") + dollars(s.cost),
    hours(s.active_ms),
    day(s.first_ts),
    day(s.last_ts),
  ]);
  rows.push([
    "TOTAL",
    "",
    String(all.people),
    "",
    (all.totals.unknown_cost_calls > 0 ? "≥" : "") + dollars(all.totals.cost),
    hours(all.active_ms),
    "",
    "",
  ]);
  const head = ["Story", "App", "People", "Who", "Cost", "Active time", "From", "To"];
  if (format === "csv") {
    const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  }
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r) =>
    r
      .map((v, i) => v.padEnd(widths[i]))
      .join("  ")
      .trimEnd();
  return [line(head), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

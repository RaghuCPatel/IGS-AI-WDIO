#!/usr/bin/env node
// Waits by name only (IGS review AR-165, AR165-018; utilities/config/waits.ts).
//
//   node scripts/check-waits.mjs   (npm run check:waits, a PR check) fails on a wait of 1 s or more
//   written as a number of milliseconds in a .ts file under apps/ or utilities/, in web/ too:
//     - `timeout: 15000`, `timeoutMs = 15000`, `input.timeoutMs ?? 15000`, `waitMs: 15000`
//     - a wait constant: `const ERROR_WAIT_MS = 2000` (a name with WAIT or TIMEOUT)
//     - a number passed to a wait or read method: `waitForShown(15000)`, `isShownWithin(2000)`,
//       `readErrorBanner(15000)`, `genericIsDisplayedWithin(el, 3000, "…")`, `Math.max(t, 180000)`
//     - a number alone on a line (an argument of a call split over lines): `      10000,`
//   Use waitTimeout("<tier>"), APP_WAITS.<name> or PROBE.<name>. Polling intervals, retry counts
//   and character limits are not waits and are not checked; comments are skipped.
//
// Repo-owned on purpose: the audit/ gate is a kit file shared by every app repo (sync-kit).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const N = "\\d{1,3}(?:_?\\d{3})+"; // 1000 and more, with or without _ separators
const CHECKS = [
  [
    new RegExp(`\\b\\w*(timeout|Timeout|waitMs|withinMs)\\w*\\??\\s*(?::|=|\\?\\?)\\s*${N}\\b`),
    "a wait as a number",
  ],
  [
    new RegExp(`\\b[A-Z][A-Z0-9_]*(WAIT|TIMEOUT)[A-Z0-9_]*_MS\\s*=\\s*${N}\\b`),
    "a wait constant as a number",
  ],
  [
    new RegExp(
      `\\b(wait\\w*|genericWait\\w*|genericIsDisplayedWithin|is\\w*(Shown|Hidden|Displayed|Within)\\w*|read\\w*)\\((?:[^()]*?,\\s*)?${N}\\s*[,)]`,
    ),
    "a number passed to a wait method",
  ],
  [new RegExp(`\\bMath\\.max\\([^()]*\\b${N}\\s*\\)`), "a wait as a number"],
  [new RegExp(`^\\s*${N},?\\s*$`), "a number as a call argument"],
];

const files = execFileSync(
  "git",
  [
    ...["ls-files", "--cached", "--others", "--exclude-standard", "--"],
    ...["apps", "utilities", "web/apps", "web/utilities"],
  ],
  { cwd: root, encoding: "utf8" },
)
  .split("\n")
  .filter((f) => f.endsWith(".ts"));

const hits = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(join(root, file), "utf8");
  } catch {
    continue; // deleted in the working tree
  }
  text.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    const code = line.replace(/\s\/\/\s.*$/, ""); // a trailing comment is not code
    for (const [re, what] of CHECKS) {
      if (re.test(code)) {
        hits.push(`${file}:${i + 1}: ${what} — ${line.trim().slice(0, 100)}`);
        return;
      }
    }
  });
}

if (hits.length > 0) {
  process.stderr.write(
    "❌ Waits must be named (utilities/config/waits.ts: waitTimeout(tier), APP_WAITS, PROBE):\n",
  );
  for (const h of hits) process.stderr.write(`   ${h}\n`);
  process.exit(1);
}
process.stdout.write(
  `✅ check-waits: every wait of 1 s or more is named (${files.length} files)\n`,
);

#!/usr/bin/env node
// Ported from the web framework's utilities/tools/sync-manifest.ts by stripping the types with TypeScript.
// Only the command name in the help text changed. Run from the repo root.
/**
 * Manifest Sync Script — Full Sync Tool
 * Ensures manifest.yaml has exactly ONE entry per .ts file in businessFunction/.
 *
 * Usage: npx igs-sync-manifest <APP> [--write | --add-only] [--strict]
 *
 * What it does:
 * 1. Counts actual .ts files in businessFunction/ (the source of truth)
 * 2. Reads manifest.yaml entries
 * 3. Deduplicates (removes entries pointing to same file, case-insensitive)
 * 4. Removes stale entries (file no longer exists)
 * 5. Adds missing files (file exists but not in manifest)
 * 6. Updates changed entries (export signature differs from file)
 * 7. Ensures final manifest count === actual file count
 *
 * Modes:
 *   (no flag): Dry run — report only, no changes
 *   --write: Full sync — dedup + remove stale + add missing + update changed
 *   --add-only: Only add missing entries (safe mode)
 *   --strict:   (tooling >= 0.15.0) a manifest that is not valid YAML fails: status NOT VALID YAML,
 *               nothing written, exit 1. Without it, the report warns and exits 0 as before.
 *
 * The entries are read line by line, so the report alone cannot see a YAML error (an unquoted
 * value holding ": "). The file is also parsed with js-yaml and a parse error is reported.
 */
import * as fs from "fs";
import * as path from "path";
import { log } from "@igs/mobile-core/log";
import yaml from "js-yaml";
const APP = process.argv[2];
const WRITE_MODE = process.argv.includes("--write");
const ADD_ONLY = process.argv.includes("--add-only");
const STRICT = process.argv.includes("--strict");
if (!APP) {
  log.error("❌ Usage: npx igs-sync-manifest <APP> [--write | --add-only] [--strict]");
  log.error("   Modes:");
  log.error("     (default)   Dry run — report only, no changes");
  log.error("     --write     Full sync — dedup + remove stale + add missing + update changed");
  log.error("     --add-only  Only add missing entries (safe mode)");
  log.error("     --strict    Fail (exit 1, nothing written) when manifest.yaml is not valid YAML");
  log.error("");
  log.error("   Example: npx igs-sync-manifest <APP>");
  log.error("   Example: npx igs-sync-manifest <APP> --write");
  process.exit(1);
}
const appsDir = path.join(process.cwd(), "apps", APP);
const manifestPath = path.join(appsDir, "manifest.yaml");
const bfDir = path.join(appsDir, "businessFunction");
if (!fs.existsSync(bfDir)) {
  log.error(`❌ Business Function directory not found: ${bfDir}`);
  process.exit(1);
}
// ============================================================
// STEP 1: Count actual .ts files (source of truth)
// ============================================================
function getAllBFFiles() {
  const files = [];
  const walk = (dir) => {
    for (const item of fs.readdirSync(dir)) {
      const full = path.join(dir, item);
      if (fs.statSync(full).isDirectory()) {
        walk(full);
      } else if (item.endsWith(".ts") && !item.endsWith(".spec.ts") && !item.endsWith(".d.ts")) {
        files.push(path.relative(appsDir, full).replace(/\\/g, "/"));
      }
    }
  };
  walk(bfDir);
  return files;
}
function parseManifest() {
  if (!fs.existsSync(manifestPath)) {
    return { header: [`app: ${APP}`, `version: '1.0'`, "businessFunctions:"], entries: [] };
  }
  const content = fs.readFileSync(manifestPath, "utf-8");
  const lines = content.split("\n");
  const header = [];
  const entries = [];
  let current = null;
  let inHeader = true;
  for (const line of lines) {
    if (/^\s+- id:\s+/.exec(line)) {
      inHeader = false;
      if (current?.id) entries.push(current);
      current = {
        id: line.replace(/^\s+- id:\s+/, "").trim(),
        lines: [line],
        path: "",
        export: "",
        inputType: "",
        outputType: "",
      };
    } else if (current) {
      current.lines.push(line);
      const pathMatch = /^\s+path:\s+(.+)/.exec(line);
      const exportMatch = /^\s+export:\s+(.+)/.exec(line);
      const inputMatch = /^\s+inputType:\s+(.+)/.exec(line);
      const outputMatch = /^\s+outputType:\s+(.+)/.exec(line);
      if (pathMatch) current.path = pathMatch[1].trim();
      if (exportMatch) current.export = exportMatch[1].trim();
      if (inputMatch) current.inputType = inputMatch[1].trim();
      if (outputMatch) current.outputType = outputMatch[1].trim();
    } else if (inHeader) {
      header.push(line);
    }
  }
  if (current?.id) entries.push(current);
  return { header, entries };
}
function scanFileExport(filePath) {
  const fullPath = path.join(appsDir, filePath);
  if (!fs.existsSync(fullPath)) return null;
  const content = fs.readFileSync(fullPath, "utf-8");
  // Pattern 1: export async function NAME(page: Page, input/_ input: TYPE): Promise<TYPE>
  const strictRegex =
    /export\s+async\s+function\s+(\w+)\s*\(\s*(?:page:\s*Page\s*,\s*)?(?:_?input:\s*(\w+))?\s*\):\s*Promise<(\w+)>/;
  const strictMatch = strictRegex.exec(content);
  if (strictMatch) {
    return {
      exportName: strictMatch[1],
      inputType: strictMatch[2] || "unknown",
      outputType: strictMatch[3] || "unknown",
    };
  }
  // Pattern 2: export async function NAME (any signature) - just get the name
  const asyncRegex = /export\s+async\s+function\s+(\w+)/;
  const asyncMatch = asyncRegex.exec(content);
  if (asyncMatch) {
    const fnName = asyncMatch[1];
    // Try to extract types from nearby context
    const typeRegex = new RegExp(`${fnName}[^{]*?(?:input|_input):\\s*(\\w+)[^{]*?Promise<(\\w+)>`);
    const types = content.match(typeRegex);
    return {
      exportName: fnName,
      inputType: types?.[1] || "unknown",
      outputType: types?.[2] || "unknown",
    };
  }
  // Pattern 3: export function NAME (non-async)
  const syncRegex = /export\s+function\s+(\w+)/;
  const syncMatch = syncRegex.exec(content);
  if (syncMatch) {
    return { exportName: syncMatch[1], inputType: "unknown", outputType: "unknown" };
  }
  return null;
}
// ============================================================
// STEP 4: Generate YAML entry for a file
// ============================================================
function generateEntry(filePath, exported) {
  const id = path.basename(filePath, ".ts");
  const name = `${APP} ${exported.exportName
    .replace(/^execute/, "")
    .replace(/([A-Z])/g, " $1")
    .trim()}`;
  return [
    `  - id: ${id}`,
    `    name: ${name}`,
    `    path: ${filePath}`,
    `    export: ${exported.exportName}`,
    `    inputType: ${exported.inputType}`,
    `    outputType: ${exported.outputType}`,
    `    dependsOn: []`,
  ].join("\n");
}
// ============================================================
// MAIN EXECUTION
// ============================================================
const mode = WRITE_MODE ? "WRITE (full sync)" : ADD_ONLY ? "ADD-ONLY" : "DRY RUN";
log.info(`🔍 Syncing manifest for: ${APP}`);
log.info(`   Manifest: ${manifestPath}`);
log.info(`   BF Dir: ${bfDir}`);
log.info(`   Mode: ${mode}`);
log.info("");
// Get actual files (source of truth)
const allFiles = getAllBFFiles();
log.info(`📁 Actual .ts files in businessFunction/: ${allFiles.length}`);
// Parse manifest
const { header, entries } = parseManifest();
log.info(`📋 Manifest entries (before): ${entries.length}`);
log.info("");
// STEP A: Deduplicate — keep first entry per path (case-insensitive)
const seenPaths = new Set();
const deduped = [];
let dupeCount = 0;
for (const entry of entries) {
  if (!entry.path) {
    deduped.push(entry);
    continue;
  }
  const normalized = entry.path.toLowerCase();
  if (seenPaths.has(normalized)) {
    dupeCount++;
  } else {
    seenPaths.add(normalized);
    deduped.push(entry);
  }
}
if (dupeCount > 0) log.info(`🗑️  Duplicates found: ${dupeCount}`);
// STEP B: Remove stale — entries whose file doesn't exist
const valid = [];
let staleCount = 0;
for (const entry of deduped) {
  if (!entry.path) {
    valid.push(entry);
    continue;
  }
  const fullPath = path.join(appsDir, entry.path);
  if (fs.existsSync(fullPath)) {
    valid.push(entry);
  } else {
    staleCount++;
  }
}
if (staleCount > 0) log.info(`🗑️  Stale entries: ${staleCount}`);
// STEP C: Find missing files — exist on disk but not in manifest
const manifestPathsLower = new Set(valid.map((e) => e.path.toLowerCase()));
const missingFiles = allFiles.filter((f) => !manifestPathsLower.has(f.toLowerCase()));
if (missingFiles.length > 0) {
  log.info(`➕ Missing from manifest: ${missingFiles.length}`);
  missingFiles.forEach((f, i) => {
    const exported = scanFileExport(f);
    log.info(`   ${i + 1}. ${exported?.exportName || "(no export)"} → ${f}`);
  });
}
// STEP D: Check for changed exports
const changed = [];
for (const entry of valid) {
  if (!entry.path || !entry.export) continue;
  const exported = scanFileExport(entry.path);
  if (exported && exported.exportName !== entry.export) {
    changed.push({ entry, newExport: exported });
  }
}
if (changed.length > 0) {
  log.info(`🔄 Changed: ${changed.length}`);
  changed.forEach((c) => {
    log.info(`   ${c.entry.id}: "${c.entry.export}" → "${c.newExport.exportName}"`);
  });
}
// STEP E: Is the file valid YAML? The line parser above cannot tell.
let yamlError = null;
if (fs.existsSync(manifestPath)) {
  try {
    yaml.load(fs.readFileSync(manifestPath, "utf-8"));
  } catch (e) {
    const where = e.mark ? ` (line ${e.mark.line + 1}:${e.mark.column + 1})` : "";
    const first = (e.reason ?? String(e.message)).split("\n")[0];
    yamlError = `manifest.yaml is not valid YAML${where}: ${first}`;
  }
}
if (yamlError) {
  log.warn(`⚠️ ${yamlError} — run npx igs-validate-manifest ${APP}`);
}
const strictFail = STRICT && yamlError !== null;
// Summary
const expectedFinal = valid.length + missingFiles.length;
const inSync =
  expectedFinal === allFiles.length &&
  dupeCount === 0 &&
  staleCount === 0 &&
  missingFiles.length === 0;
log.info("");
log.info("═══════════════════════════════════════════════════════════");
log.info(`📊 MANIFEST HEALTH REPORT — ${APP}`);
log.info("═══════════════════════════════════════════════════════════");
log.info(`   Business Functions on disk:  ${allFiles.length}`);
log.info(`   Manifest entries:            ${entries.length}`);
log.info("───────────────────────────────────────────────────────────");
if (strictFail) {
  log.info(`   Status: ❌ NOT VALID YAML — fix the line above, then run again`);
} else if (inSync) {
  log.info(`   Status: ✅ IN SYNC — manifest matches files perfectly`);
} else {
  if (missingFiles.length > 0)
    log.info(`   ➕ Not in manifest (need to add):  ${missingFiles.length}`);
  if (dupeCount > 0) log.info(`   📋 Duplicate entries (to remove):  ${dupeCount}`);
  if (staleCount > 0) log.info(`   🗑️  Stale entries (file deleted):   ${staleCount}`);
  if (changed.length > 0) log.info(`   🔄 Outdated exports (to update):   ${changed.length}`);
  log.info("───────────────────────────────────────────────────────────");
  log.info(`   After fix: ${expectedFinal} entries = ${allFiles.length} files → ✅ 1:1`);
}
log.info("═══════════════════════════════════════════════════════════");
// Apply changes
if (strictFail) {
  log.error(`❌ --strict: manifest.yaml is not valid YAML; nothing written`);
  process.exit(1);
}
if (WRITE_MODE || ADD_ONLY) {
  log.info(`\n📝 Applying changes...`);
  const finalEntries = [...valid];
  // Update changed exports (only in --write mode)
  if (WRITE_MODE && changed.length > 0) {
    for (const c of changed) {
      const entry = finalEntries.find((e) => e.id === c.entry.id);
      if (entry) {
        entry.lines = entry.lines.map((line) => {
          if (/^\s+export:\s+/.exec(line)) return `    export: ${c.newExport.exportName}`;
          if (/^\s+inputType:\s+/.exec(line) && c.newExport.inputType !== "unknown")
            return `    inputType: ${c.newExport.inputType}`;
          if (/^\s+outputType:\s+/.exec(line) && c.newExport.outputType !== "unknown")
            return `    outputType: ${c.newExport.outputType}`;
          return line;
        });
      }
    }
    log.info(`   🔄 Updated ${changed.length} changed entries`);
  }
  // Add missing files
  const newEntries = [];
  if (missingFiles.length > 0) {
    for (const filePath of missingFiles) {
      const exported = scanFileExport(filePath);
      if (exported) {
        newEntries.push(generateEntry(filePath, exported));
      } else {
        // File has no recognizable export — add with placeholder
        const id = path.basename(filePath, ".ts");
        newEntries.push(
          [
            `  - id: ${id}`,
            `    name: ${APP} ${id}`,
            `    path: ${filePath}`,
            `    export: unknown`,
            `    inputType: unknown`,
            `    outputType: unknown`,
            `    dependsOn: []`,
          ].join("\n"),
        );
      }
    }
    log.info(`   ➕ Added ${newEntries.length} missing entries`);
  }
  if (WRITE_MODE && (dupeCount > 0 || staleCount > 0)) {
    log.info(`   🗑️  Removed ${dupeCount} duplicates + ${staleCount} stale`);
  }
  // Write final manifest
  // Decision A10 (STATUS.md): the list key must match what follows it. `businessFunctions: []`
  // followed by entries is invalid YAML, and a bare `businessFunctions:` with no entries is null,
  // not a list; the original copied the header as-is, so adding the first BF to an empty
  // manifest (or removing the last) broke it.
  // Only a wrong key line is touched, and only its value: comments and line endings are kept.
  const hasEntries = finalEntries.length + newEntries.length > 0;
  for (let i = 0; i < header.length; i++) {
    header[i] = hasEntries
      ? header[i].replace(/^businessFunctions:[ \t]*\[[ \t]*\]/, "businessFunctions:")
      : header[i].replace(/^businessFunctions:(?![ \t]*\[)/, "businessFunctions: []");
  }
  const output =
    header.join("\n") +
    "\n" +
    finalEntries.map((e) => e.lines.join("\n")).join("\n") +
    (newEntries.length > 0 ? "\n" + newEntries.join("\n") : "") +
    "\n";
  fs.writeFileSync(manifestPath, output, "utf-8");
  // Final verification
  const finalContent = fs.readFileSync(manifestPath, "utf-8");
  const finalCount = (finalContent.match(/^\s+- id:/gm) || []).length;
  log.info("");
  log.info("═══════════════════════════════════════");
  log.info(`✅ RESULT`);
  log.info("═══════════════════════════════════════");
  log.info(`   Manifest entries: ${finalCount}`);
  log.info(`   BF files on disk: ${allFiles.length}`);
  log.info(
    `   Status:           ${finalCount === allFiles.length ? "✅ PERFECT 1:1 MATCH" : `⚠️ ${finalCount} vs ${allFiles.length}`}`,
  );
  log.info("═══════════════════════════════════════");
} else {
  log.info(`\n💡 To apply changes:`);
  log.info(`   Full sync:  npx igs-sync-manifest ${APP} --write`);
  log.info(`   Add only:   npx igs-sync-manifest ${APP} --add-only`);
}

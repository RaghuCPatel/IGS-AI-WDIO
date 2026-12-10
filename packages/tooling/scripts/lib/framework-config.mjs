// Reads the repo's framework.config.json (the process-kit settings file) from the current
// directory. A missing file or key is a setup error, not a pass: it exits 2 with the reason.
import fs from "node:fs";
import path from "node:path";

/**
 * Read `framework.config.json` from the current directory and return it, checking that every
 * key in `required` is a non-empty string. Exits the process with code 2 if not.
 * @param {string[]} required
 * @returns {Record<string, unknown>}
 */
export function readFrameworkConfig(required) {
  const file = path.resolve("framework.config.json");
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    console.error(`❌ Cannot read ${file}: ${e instanceof Error ? e.message : e}`);
    console.error("   Run from the repo root; the file is the process-kit settings file.");
    process.exit(2);
  }
  const missing = required.filter((k) => typeof config[k] !== "string" || config[k] === "");
  if (missing.length) {
    console.error(`❌ ${file} is missing: ${missing.join(", ")}`);
    process.exit(2);
  }
  return config;
}

/**
 * The app folder names from framework.config.json (`apps[].name`), in file order. Exits the
 * process with code 2 if the file or a non-empty `apps` list is missing.
 * @returns {string[]}
 */
export function readFrameworkApps() {
  const { apps } = readFrameworkConfig([]);
  const names = Array.isArray(apps) ? apps.map((a) => a?.name).filter(Boolean) : [];
  if (!names.length || names.length !== apps.length) {
    console.error(`❌ framework.config.json needs "apps": [{ "name": "<App>" }, ...]`);
    process.exit(2);
  }
  return names;
}

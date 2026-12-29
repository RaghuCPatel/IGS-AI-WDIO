/**
 * Where generated values are kept: the generated-data folder and the JSON files under it.
 * Part of `@igs/mobile-core/generateAndStore` (split out of it for CW-020; import from there).
 */
import fs from "fs";
import path from "path";
import { log } from "../log";

// Folder holding generated-value JSON files. In the consumer repos this was resolved from the
// module's own location (`<utilities>/web/../data`); a package can't do that, so the consumer's
// re-export shim sets it once: setGeneratedDataDir(path.join(__dirname, "..", "data")).
// Kept on a process-wide key, not a module variable: the CJS build bundles each entry point
// separately and a process may load both the CJS and ESM builds — every copy must see one value.
const DATA_DIR_KEY = Symbol.for("@igs-mobile/core/generatedDataDir");
const sharedState = globalThis as unknown as Record<symbol, string | undefined>;

/**
 * Sets the folder that the default generated-data paths resolve under
 * (`<dir>/generated/generate.json`, `<dir>/<module>/<module>-generate.json`).
 * Calls that pass an explicit `jsonFilePath` do not need it.
 * @param dir - Absolute path, e.g. the consumer's `<utilities>/data`
 */
export function setGeneratedDataDir(dir: string): void {
  sharedState[DATA_DIR_KEY] = dir;
}

function requireGeneratedDataDir(): string {
  const generatedDataDir = sharedState[DATA_DIR_KEY];
  if (!generatedDataDir) {
    throw new Error(
      "@igs/mobile-core: no generated-data folder set — call setGeneratedDataDir(<utilities>/data) " +
        "before using a default generated-data path, or pass jsonFilePath explicitly.",
    );
  }
  return generatedDataDir;
}

const defaultBasePath = (): string =>
  path.join(requireGeneratedDataDir(), "generated", "generate.json");

/**
 * Saves a key-value pair into the specified JSON file.
 * @param key - The key to save
 * @param value - The value to save
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export function saveToJson(key: string, value: string, jsonFilePath?: string): void {
  const basePath = jsonFilePath || defaultBasePath();

  // Ensure the directory exists
  fs.mkdirSync(path.dirname(basePath), { recursive: true });

  let data: Record<string, string> = {};
  if (fs.existsSync(basePath)) {
    try {
      data = JSON.parse(fs.readFileSync(basePath, "utf-8"));
    } catch {
      data = {};
    }
  }
  data[key] = value;
  fs.writeFileSync(basePath, JSON.stringify(data, null, 2));
  log.info(`[GEN] ${key}: ${value} -> ${basePath}`);
}

/**
 * Retrieves a previously generated value from the JSON file.
 * @param key - Key to retrieve
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 * @returns The stored value or null if not found
 */
export function getStoredValue(key: string, jsonFilePath?: string): string | null {
  const basePath = jsonFilePath || defaultBasePath();

  if (!fs.existsSync(basePath)) {
    return null;
  }

  try {
    const data = JSON.parse(fs.readFileSync(basePath, "utf-8"));
    return data[key] || null;
  } catch {
    return null;
  }
}

/**
 * Clears all stored values in the JSON file.
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 */
export function clearStoredValues(jsonFilePath?: string): void {
  const basePath = jsonFilePath || defaultBasePath();

  if (fs.existsSync(basePath)) {
    fs.writeFileSync(basePath, "{}");
    log.info(`[GEN] All stored values cleared from ${basePath}`);
  }
}

/**
 * Gets all stored values from the JSON file.
 * @param jsonFilePath - Optional custom JSON file path (defaults to generated/generate.json)
 * @returns Object containing all stored key-value pairs
 */
export function getAllStoredValues(jsonFilePath?: string): Record<string, string> {
  const basePath = jsonFilePath || defaultBasePath();

  if (!fs.existsSync(basePath)) {
    return {};
  }

  try {
    return JSON.parse(fs.readFileSync(basePath, "utf-8"));
  } catch {
    return {};
  }
}

/**
 * Creates a custom JSON file path for specific test modules.
 * @param module - Module name (e.g., 'visits', 'users', 'studies')
 * @param subModule - Optional sub-module (e.g., 'create', 'edit', 'delete')
 * @returns Formatted JSON file path
 */
export function createCustomJsonPath(module: string, subModule?: string): string {
  const fileName = subModule ? `${module}-${subModule}-generate.json` : `${module}-generate.json`;
  return path.join(requireGeneratedDataDir(), module, fileName);
}

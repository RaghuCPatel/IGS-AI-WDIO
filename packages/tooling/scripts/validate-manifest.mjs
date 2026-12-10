#!/usr/bin/env node
/**
 * Manifest Validator
 * Checks apps/<App>/manifest.yaml against the shared Business Function manifest schema
 * (@igs/mobile-tooling/schemas/bf-manifest.schema.json — the web framework's contract, used by every
 * repo). Nothing enforced the schema before, so manifests drifted (STATUS.md decision A10).
 *
 * Usage: npx igs-validate-manifest [App ...]
 *   (no App)  every apps/<App>/manifest.yaml under the current directory
 *   App ...   only those apps
 * Exit: 0 all valid · 1 a manifest is invalid (or not YAML) · 2 nothing to check / unknown app.
 * Not wired into any gate: where it runs (CI, pre-commit) is part of decision A9.
 */
import fs from "node:fs";
import path from "node:path";

import Ajv from "ajv";
import yaml from "js-yaml";

const schema = JSON.parse(
  fs.readFileSync(new URL("../schemas/bf-manifest.schema.json", import.meta.url), "utf8"),
);
const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);

const appsDir = path.resolve("apps");
const requested = process.argv.slice(2);
const apps = requested.length
  ? requested
  : fs.existsSync(appsDir)
    ? fs
        .readdirSync(appsDir, { withFileTypes: true })
        .filter(
          (d) => d.isDirectory() && fs.existsSync(path.join(appsDir, d.name, "manifest.yaml")),
        )
        .map((d) => d.name)
        .sort()
    : [];
if (apps.length === 0) {
  console.error("❌ No apps/<App>/manifest.yaml found. Run from the repo root.");
  process.exit(2);
}

let invalid = 0;
for (const app of apps) {
  const file = `apps/${app}/manifest.yaml`;
  if (!fs.existsSync(file)) {
    console.error(`❌ ${file} not found`);
    process.exit(2);
  }
  let doc;
  try {
    doc = yaml.load(fs.readFileSync(file, "utf8"));
  } catch (e) {
    invalid++;
    console.log(`✗ ${file}: not valid YAML — ${e.message.split("\n")[0]}`);
    continue;
  }
  const count = Array.isArray(doc?.businessFunctions) ? doc.businessFunctions.length : 0;
  if (validate(doc)) {
    console.log(`✓ ${file} (${count} business functions)`);
    continue;
  }
  invalid++;
  console.log(`✗ ${file} (${count} business functions):`);
  for (const e of validate.errors) {
    const entry = /^\/businessFunctions\/(\d+)/.exec(e.instancePath);
    const id = entry ? doc.businessFunctions[Number(entry[1])]?.id : undefined;
    console.log(`    ${e.instancePath || "(root)"}${id ? ` (${id})` : ""}: ${e.message}`);
  }
}
console.log(`${apps.length - invalid}/${apps.length} manifests valid`);
process.exit(invalid ? 1 : 0);

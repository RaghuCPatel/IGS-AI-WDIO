// One TypeScript program over the app repos and the shared-package src/ they depend on. Module
// resolution is our own: a shared-package import goes to its src/ file (not the compiled dist/), an
// app import follows the app's tsconfig `paths`, and anything else (WebdriverIO, Node) is left
// unresolved — the map only needs symbols declared in these files, and skipping external type
// declarations keeps the build fast. A bare import that is no `paths` match but names a file
// under the app's tsconfig `baseUrl` (`utilities/web/uiCommands`) resolves there, as the TypeScript
// compiler would.
import fs from "node:fs";
import path from "node:path";

import ts from "typescript";

import { entryFile } from "./sources.mjs";

const tryFiles = (base) =>
  [`${base}.ts`, path.join(base, "index.ts")].find((f) => fs.existsSync(f)) ?? null;

/**
 * @param {import("./sources.mjs").WcPackage[]} packages
 * @param {import("./sources.mjs").AppRepo[]} apps
 * @param {string[]} wcFiles web-common source files
 */
export function createProgram(packages, apps, wcFiles) {
  const byName = [...packages].sort((a, b) => b.name.length - a.name.length);
  const cache = new Map();

  /** Resolve `spec` imported from `from` to a .ts file we read, or null. */
  const resolve = (spec, fromFile) => {
    const from = path.resolve(fromFile);
    const key = `${spec}\0${path.dirname(from)}`;
    if (cache.has(key)) return cache.get(key);
    let out = null;
    const pkg = byName.find((p) => spec === p.name || spec.startsWith(`${p.name}/`));
    if (pkg) out = entryFile(pkg, spec.slice(pkg.name.length + 1));
    else if (spec.startsWith(".")) out = tryFiles(path.resolve(path.dirname(from), spec));
    else {
      const app = apps.find((a) => from.startsWith(a.dir + path.sep));
      for (const [pattern, targets] of Object.entries(app?.paths ?? {})) {
        const star = pattern.endsWith("/*");
        const prefix = star ? pattern.slice(0, -1) : pattern;
        if (star ? !spec.startsWith(prefix) : spec !== pattern) continue;
        for (const t of targets) {
          out = tryFiles(path.resolve(app.baseUrl, t.replace("*", spec.slice(prefix.length))));
          if (out) break;
        }
        if (out) break;
      }
      // baseUrl: only a file inside the app repo counts, so a bare package name never resolves
      // to a stray folder of the same name.
      if (!out && app && !spec.startsWith("@")) {
        const file = tryFiles(path.resolve(app.baseUrl, spec));
        if (file && file.startsWith(app.dir + path.sep)) out = file;
      }
    }
    cache.set(key, out);
    return out;
  };

  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2022.d.ts"],
    types: [],
    noEmit: true,
    skipLibCheck: true,
    allowJs: false,
  };
  const host = ts.createCompilerHost(options, true);
  host.resolveModuleNameLiterals = (literals, containingFile) =>
    literals.map((lit) => {
      const file = resolve(lit.text, containingFile);
      return {
        resolvedModule: file
          ? { resolvedFileName: file, extension: ts.Extension.Ts, isExternalLibraryImport: false }
          : undefined,
      };
    });
  const roots = [...wcFiles, ...apps.flatMap((a) => a.files)];
  const program = ts.createProgram({ rootNames: roots, options, host });
  return { program, checker: program.getTypeChecker(), resolve };
}

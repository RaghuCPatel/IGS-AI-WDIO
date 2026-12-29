// Finds what the impact map reads: the shared (mobile-common) packages an app depends on (and their src/
// files), and the app's own layout from its framework.config.json. No package scope is assumed:
// a shared package is one whose package.json names the same repository as this tool's.
import fs from "node:fs";
import path from "node:path";

/** Read and parse a JSON file. */
export const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Forward-slash path of `file` relative to `dir`. */
export const rel = (dir, file) => path.relative(dir, file).split(path.sep).join("/");

const toolPkg = readJson(new URL("../../package.json", import.meta.url));

/**
 * A package's repository, normalised for comparison: the repository name only ("" when it names
 * none), so a move to another host or org (old and new tarballs side by side) keeps one set.
 */
const repoKey = (pkg) =>
  (typeof pkg.repository === "string" ? pkg.repository : (pkg.repository?.url ?? ""))
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .split(/[/:]/)
    .pop()
    .toLowerCase();

/**
 * The repository names this tool's packages have shipped under: its own, plus any former ones
 * (`formerRepositoryNames` in its package.json), so packages from before a rename still count.
 */
const toolRepoKeys = new Set([
  repoKey(toolPkg),
  ...(toolPkg.formerRepositoryNames ?? []).map((n) => n.toLowerCase()),
]);

/** Display name of a package: its folder in the repo ("core"), else the name after the scope. */
const shortName = (pkg) =>
  pkg.repository?.directory ? path.basename(pkg.repository.directory) : pkg.name.split("/").pop();

/** `fs.realpathSync` of `p`; for a path that is gone, of its nearest existing folder. */
function realPath(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    const parent = path.dirname(p);
    return parent === p ? p : path.join(realPath(parent), path.basename(p));
  }
}

/**
 * `file` as printed: forward-slash and relative to `cwd`. When the two are spelled through
 * different links (macOS `/var` → `/private/var`, a junction, an 8.3 name) the plain relative
 * path climbs out and back in; the resolved one is used then, if it is shorter. A file really
 * outside `cwd` keeps its `../` path.
 */
export function displayPath(cwd, file) {
  let shown = path.relative(cwd, file);
  if (shown === ".." || shown.startsWith(`..${path.sep}`) || path.isAbsolute(shown)) {
    const resolved = path.relative(realPath(cwd), realPath(file));
    if (resolved.length < shown.length) shown = resolved;
  }
  return shown.split(path.sep).join("/");
}

/** Every `.ts` file under `dir` (recursive), `.d.ts` excluded, sorted. */
export function tsFiles(dir, skip = () => false) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".") && !skip(p)) walk(p);
      } else if (e.name.endsWith(".ts") && !e.name.endsWith(".d.ts")) out.push(p);
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  // Forward-slash order, so files (and which duplicate MTC-ID comes first) sort the same on
  // Windows and Linux.
  const key = (f) => f.split(path.sep).join("/");
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** The installed folder of package `name` as Node would find it from `fromDir`, or null. */
function installedDir(name, fromDir) {
  for (let d = path.resolve(fromDir); ; d = path.dirname(d)) {
    const p = path.join(d, "node_modules", ...name.split("/"));
    if (fs.existsSync(path.join(p, "package.json"))) return fs.realpathSync(p);
    if (path.dirname(d) === d) return null;
  }
}

/**
 * @typedef {{ name: string, short: string, dir: string, src: string, entries: Map<string, string> }} WcPackage
 *   `entries`: each package.json `exports` subpath ("" for the root entry) → its src file.
 */

/**
 * The shared packages to read for one app.
 * - default: the app's dependencies whose package.json names this tool's repository, read from
 *   the app's node_modules (their `src/` ships in the package);
 * - `webCommon`: a mobile-common checkout instead — its `packages/*` that the app depends on;
 * - `packages`: an explicit list of package names (overrides the dependency scan).
 * Throws when a package has compiled output but no `src/` (installed before src was shipped).
 * @returns {WcPackage[]}
 */
export function findPackages(appDir, { webCommon, packages } = {}) {
  const appPkgFile = path.join(appDir, "package.json");
  if (!fs.existsSync(appPkgFile)) throw new Error(`no package.json in ${appDir}`);
  const app = readJson(appPkgFile);
  const deps = Object.keys({ ...app.dependencies, ...app.devDependencies });
  const wanted = (pkg) =>
    packages
      ? packages.includes(pkg.name)
      : deps.includes(pkg.name) && toolRepoKeys.has(repoKey(pkg));

  const dirs = webCommon
    ? fs
        .readdirSync(path.join(webCommon, "packages"), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => path.resolve(webCommon, "packages", d.name))
    : (packages ?? deps).map((n) => installedDir(n, appDir)).filter(Boolean);

  const found = [];
  const missingSrc = [];
  for (const dir of dirs) {
    const pkgFile = path.join(dir, "package.json");
    if (!fs.existsSync(pkgFile)) continue;
    const pkg = readJson(pkgFile);
    if (!wanted(pkg)) continue;
    const src = path.join(dir, "src");
    if (!fs.existsSync(src)) {
      // tooling and the process kit ship no TypeScript; a package with dist/ and no src/ is an
      // install from before src/ was shipped, so the map would silently miss its code.
      if (fs.existsSync(path.join(dir, "dist"))) missingSrc.push(`${pkg.name}@${pkg.version}`);
      continue;
    }
    const exportMap = pkg.exports && typeof pkg.exports === "object" ? pkg.exports : { ".": {} };
    const entries = new Map();
    for (const [key, target] of Object.entries(exportMap)) {
      if (key.endsWith(".json")) continue;
      const sub = key === "." ? "" : key.replace(/^\.\//, "");
      const file = srcOfTarget(dir, target) ?? fallbackEntry(src, sub);
      if (file) entries.set(sub, file);
    }
    found.push({ name: pkg.name, short: shortName(pkg), dir, src, entries });
  }
  if (missingSrc.length) {
    throw new Error(
      `${missingSrc.join(", ")} ship no src/ folder — upgrade to a release that does, or pass --common <checkout>`,
    );
  }
  if (packages) {
    const unknown = packages.filter((n) => !found.some((p) => p.name === n));
    if (unknown.length) throw new Error(`--packages: not found or no src/: ${unknown.join(", ")}`);
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

const tsOf = (base) =>
  [`${base}.ts`, path.join(base, "index.ts")].find((f) => fs.existsSync(f)) ?? null;

/** `src/<sub>.ts` or `src/<sub>/index.ts` ("" = the package root), or null. */
const fallbackEntry = (src, sub) => tsOf(path.join(src, sub || "index"));

/**
 * The src file behind an `exports` target: its compiled path (`./dist/patterns/x.mjs`) with
 * `dist/` read as `src/` and the extension dropped. Null when the target names no dist/ file.
 */
function srcOfTarget(dir, target) {
  const strings = [];
  const collect = (t) => {
    if (typeof t === "string") strings.push(t);
    else if (t && typeof t === "object") Object.values(t).forEach(collect);
  };
  collect(target);
  for (const s of strings) {
    const m = /^\.\/dist\/(.+?)(\.d)?\.(m|c)?(js|ts)$/.exec(s);
    const file = m && tsOf(path.join(dir, "src", m[1]));
    if (file) return file;
  }
  return null;
}

/** The src file behind `<pkg>/<sub>` ("" = the package root), or null. */
export const entryFile = (pkg, sub) => pkg.entries.get(sub) ?? fallbackEntry(pkg.src, sub);

/**
 * @typedef {{ dir: string, name: string, utilitiesDir: string, appNames: string[],
 *   paths: Record<string, string[]>, baseUrl: string, files: string[] }} AppRepo
 */

/**
 * One app repo: its framework.config.json layout (`utilitiesDir`, `apps[].name`), tsconfig
 * `paths`, and the TypeScript files the map reads (apps/<App>/** and the utilities folder).
 * @returns {AppRepo}
 */
export function readApp(appDir) {
  const dir = path.resolve(appDir);
  const cfgFile = path.join(dir, "framework.config.json");
  if (!fs.existsSync(cfgFile)) throw new Error(`no framework.config.json in ${dir}`);
  const cfg = readJson(cfgFile);
  if (typeof cfg.utilitiesDir !== "string" || !cfg.utilitiesDir) {
    throw new Error(`${cfgFile} is missing utilitiesDir`);
  }
  const appNames = Array.isArray(cfg.apps) ? cfg.apps.map((a) => a?.name).filter(Boolean) : [];
  if (!appNames.length) throw new Error(`${cfgFile} needs "apps": [{ "name": "<App>" }, ...]`);

  let paths = {};
  let baseUrl = dir;
  const tsconfig = path.join(dir, "tsconfig.json");
  if (fs.existsSync(tsconfig)) {
    const ts = readJson(tsconfig);
    paths = ts.compilerOptions?.paths ?? {};
    baseUrl = path.resolve(dir, ts.compilerOptions?.baseUrl ?? ".");
  }
  const utilitiesDir = cfg.utilitiesDir.replace(/\/+$/, "");
  const files = [
    ...appNames.flatMap((a) => tsFiles(path.join(dir, "apps", a))),
    ...tsFiles(path.join(dir, utilitiesDir)),
  ];
  // The repo's name: its package.json name (a CI checkout folder can be called anything).
  const pkgFile = path.join(dir, "package.json");
  const name = (fs.existsSync(pkgFile) && readJson(pkgFile).name) || path.basename(dir);
  return { dir, name, utilitiesDir, appNames, paths, baseUrl, files };
}

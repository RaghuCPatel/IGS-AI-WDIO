// ESLint config from the shared tooling preset (WDIO globals, import order, Prettier as a rule).
import { buildEslintConfig as buildSharedEslintConfig } from "@igs/mobile-tooling/eslint";

// The shared framework packages in packages/ have their own tsconfig, build and tests
// (npm run typecheck:packages / test:packages); the app lint covers the test project only.
// The web project (web/) has its own config, web/eslint.config.mjs, over its own tsconfig: from
// the repo root it is ignored, from web/ (eslint run there) the pattern matches nothing.
const ROOT_IGNORES = ["packages/**", "web/**"];

// Everything writes through `log` (@igs/mobile-core/log: level, time, test context and
// masked secrets), never console (IGS review AR-165, AR165-021). Repo-owned: the shared preset
// has no such rule. A progress line that rewrites itself uses process.stdout.write.
const NO_CONSOLE = {
  files: ["**/*.ts"],
  rules: { "no-console": "error" },
};

// The audit's size budget (C10.1: a spec over 300 lines, any other source over 400) as a lint
// error, so a PR that crosses it fails (IGS review AR-165, AR165-028; the kit's audit only warns).
// Every line counts, as in the audit. Split a file that grows past it; never raise the number.
const SIZE_BUDGET = [
  {
    files: ["**/*.ts"],
    ignores: ["**/*.spec.ts"],
    rules: { "max-lines": ["error", { max: 400, skipBlankLines: false, skipComments: false }] },
  },
  {
    files: ["**/*.spec.ts"],
    rules: { "max-lines": ["error", { max: 300, skipBlankLines: false, skipComments: false }] },
  },
];

/**
 * The repo's ESLint config: the shared preset plus the folders to ignore (default: the root
 * project's). web/eslint.config.mjs passes its own list, without "web/**" (lint-staged runs it
 * from the repo root, where ESLint reads ignore patterns relative to the working directory).
 */
export const buildEslintConfig = (options = {}, ignores = ROOT_IGNORES) => [
  { ignores },
  ...buildSharedEslintConfig({ preset: "webdriverio", ...options }),
  NO_CONSOLE,
  ...SIZE_BUDGET,
];

export default buildEslintConfig({ tsconfigRootDir: import.meta.dirname });

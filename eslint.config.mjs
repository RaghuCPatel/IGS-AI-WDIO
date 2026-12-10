// ESLint config from the shared tooling preset (WDIO globals, import order, Prettier as a rule).
import { buildEslintConfig as buildSharedEslintConfig } from "@igs/mobile-tooling/eslint";

// The shared framework packages in packages/ have their own tsconfig, build and tests
// (npm run typecheck:packages / test:packages); the app lint covers the test project only.
// The web project (web/) has its own config, web/eslint.config.mjs, over its own tsconfig: from
// the repo root it is ignored, from web/ (eslint run there) the pattern matches nothing.
const ROOT_IGNORES = ["packages/**", "web/**"];

/**
 * The repo's ESLint config: the shared preset plus the folders to ignore (default: the root
 * project's). web/eslint.config.mjs passes its own list, without "web/**" (lint-staged runs it
 * from the repo root, where ESLint reads ignore patterns relative to the working directory).
 */
export const buildEslintConfig = (options = {}, ignores = ROOT_IGNORES) => [
  { ignores },
  ...buildSharedEslintConfig({ preset: "webdriverio", ...options }),
];

export default buildEslintConfig({ tsconfigRootDir: import.meta.dirname });

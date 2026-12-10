// Pre-commit lint-staged steps from the shared tooling preset (zero-warning lint with autofix,
// then Prettier). The audit review runs in .husky/pre-commit after lint-staged.
//
// This repo also holds the shared packages (packages/), which the app ESLint config ignores
// (they have their own build, typecheck and tests). Passing their files to ESLint would only
// print "file ignored" warnings and fail the zero-warning gate, so the lint step gets the
// test-project files only; Prettier still formats everything staged.
import path from "node:path";

import { buildLintStagedConfig } from "@igs/mobile-tooling/lint-staged";

const preset = buildLintStagedConfig({ preset: "webdriverio" });
const CODE = "*.{ts,tsx,js,mjs,cjs}";
const [lintCommand, formatCommand] = preset[CODE];

const quote = (files) => files.map((f) => JSON.stringify(f)).join(" ");
const topFolder = (f) => path.relative(process.cwd(), f).split(path.sep)[0];
const isPackageFile = (f) => topFolder(f) === "packages";
// The web project lints with its own config (web/eslint.config.mjs, over web/tsconfig.json).
const isWebFile = (f) => topFolder(f) === "web";

export default {
  ...preset,
  [CODE]: (files) => {
    const appFiles = files.filter((f) => !isPackageFile(f) && !isWebFile(f));
    const webFiles = files.filter(isWebFile);
    return [
      ...(appFiles.length ? [`${lintCommand} ${quote(appFiles)}`] : []),
      ...(webFiles.length
        ? [`eslint -c web/eslint.config.mjs --fix --max-warnings 0 ${quote(webFiles)}`]
        : []),
      `${formatCommand} ${quote(files)}`,
    ];
  },
};

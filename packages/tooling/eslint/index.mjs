// Shared ESLint flat-config builder. Baseline rules: the web repos' `eslint.config.mjs`; the
// `webdriverio` preset (the original mobile framework's config) adds three named options: WDIO/node/mocha globals,
// an `import-x/order` rule, and Prettier run as an ESLint rule.
// Formatting options (quotes etc.) are never set here: `prettier/prettier` reads the repo's own
// `.prettierrc`.
import eslint from "@eslint/js";
import eslintPluginImportX from "eslint-plugin-import-x";
import eslintConfigPrettierFlat from "eslint-config-prettier/flat";
import eslintPluginPrettierRule from "eslint-plugin-prettier";
import eslintTypescript from "typescript-eslint";
import eslintTypescriptParser from "@typescript-eslint/parser";
import eslintPluginJson from "eslint-plugin-json";
import globals from "globals";

import * as eslintConfig from "eslint/config";

/** What each preset turns on. Every entry can be overridden by the matching option. */
const presets = {
  webdriverio: { wdioGlobals: true, importOrder: true, prettierRule: true },
};

const eslintConfigBase = {
  extends: [eslint.configs.recommended],
};

// WDIO ambient globals — `browser`/`driver`/`$`/`$$` are injected at runtime by
// @wdio/globals, not imported, so ESLint needs to know about them explicitly.
const eslintConfigWdioGlobals = {
  files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs", "**/*.cjs"],
  languageOptions: {
    globals: {
      ...globals.node,
      ...globals.mocha,
      WebdriverIO: "readonly",
      browser: "readonly",
      driver: "readonly",
      $: "readonly",
      $$: "readonly",
    },
  },
};

const eslintConfigJson = {
  ...eslintPluginJson.configs["recommended"],
  files: ["**/*.json"],
};

const buildEslintConfigTypescript = ({ tsconfigRootDir }) => ({
  extends: [eslintTypescript.configs.recommended, eslintTypescript.configs.stylisticTypeChecked],
  files: ["**/*.ts", "**/*.tsx"],
  languageOptions: {
    parser: eslintTypescriptParser,
    parserOptions: {
      projectService: true,
      tsconfigRootDir: tsconfigRootDir,
      ecmaVersion: "latest",
      sourceType: "module",
    },
  },
  rules: {
    // Prefer `type` over `interface`. Types are more powerful and can do everything
    // interfaces can, except for declaration merging, which is a relatively uncommon need.
    "@typescript-eslint/consistent-type-definitions": ["error", "type"],

    // These rules are stylistic/debatable, but relatively unimportant.
    "@typescript-eslint/array-type": "off",
    "@typescript-eslint/consistent-indexed-object-style": "off",
    "@typescript-eslint/no-inferrable-types": "off",

    // Sometimes it is necessary to use `||` instead of `??`
    "@typescript-eslint/prefer-nullish-coalescing": "off",

    // Throw an error on unused variables, except for those that start with an underscore.
    // Settings taken from here:
    // https://typescript-eslint.io/rules/no-unused-vars
    "@typescript-eslint/no-unused-vars": [
      "error",
      {
        args: "all",
        argsIgnorePattern: "^_",
        caughtErrors: "all",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],

    // Ensure optional parameters are after required parameters.
    "default-param-last": "off",
    "@typescript-eslint/default-param-last": "error",

    // Return values, instead of promise-wrapped values, to improve error handling/stack traces.
    "@typescript-eslint/return-await": ["error", "always"],
  },
});

// Shared by both the heavy (CI) and light (local) import configs below.
const importOrderRule = {
  "import-x/order": [
    "warn",
    {
      groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
      "newlines-between": "always",
      alphabetize: { order: "asc", caseInsensitive: true },
    },
  ],
};

const buildEslintConfigImport = ({ importOrder }) => ({
  extends: [
    eslintPluginImportX.flatConfigs.recommended,
    eslintPluginImportX.flatConfigs.typescript,
  ],
  files: ["**/*.ts", "**/*.tsx"],
  rules: {
    "import-x/no-cycle": ["error", { maxDepth: "∞" }],
    "import-x/namespace": "error",
    ...(importOrder ? importOrderRule : {}),
  },
});

/**
 *
 * A lightweight version for local development.
 *
 * `import/no-cycle`, `import-x/no-cycle` and `import-x/namespace` drastically increase linting time:
 *
 * Rule                                | Time (ms) | Relative
 * :-----------------------------------|----------:|--------:
 * import/no-cycle                     | 76044.586 |    68.2%
 * import-x/no-cycle                   | 29179.629 |    26.2%
 * import-x/namespace                  |  4919.800 |     4.4%
 * import-x/no-unresolved              |   583.108 |     0.5%
 * @typescript-eslint/no-unused-vars   |   139.679 |     0.1%
 * jsx-a11y/interactive-supports-focus |    94.902 |     0.1%
 * import-x/export                     |    68.199 |     0.1%
 * import-x/no-named-as-default        |    23.602 |     0.0%
 * react-hooks/rules-of-hooks          |    22.799 |     0.0%
 * import-x/default                    |    19.518 |     0.0%
 *
 * @see https://www.npmjs.com/package/eslint-plugin-import-x
 */
const buildEslintConfigImportLight = ({ importOrder }) => [
  {
    extends: [eslintPluginImportX.flatConfigs.recommended],
    files: ["**/*.js", "**/*.jsx"],
    rules: {
      "import-x/no-cycle": "off",
      "import-x/namespace": "off",
      ...(importOrder ? importOrderRule : {}),
    },
  },
  {
    extends: [
      eslintPluginImportX.flatConfigs.recommended,
      eslintPluginImportX.flatConfigs.typescript,
    ],
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "import-x/no-cycle": "off",
      "import-x/namespace": "off",
      ...(importOrder ? importOrderRule : {}),
    },
  },
];

const eslintConfigPrettierDisable = {
  extends: [eslintConfigPrettierFlat],
};

// Runs Prettier as an ESLint rule so `eslint --fix` also reformats — this is
// what makes `prettier/prettier` show up in `npm run lint` output.
const eslintConfigPrettierRule = {
  files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs", "**/*.cjs"],
  plugins: {
    prettier: eslintPluginPrettierRule,
  },
  rules: {
    "prettier/prettier": "error",
  },
};

/**
 * Folders no consumer lints, at any depth: run outputs (Allure results and report, WDIO reports
 * and logs) and the gitignored `jiraupdate/` scratch folders (Jira / Zephyr scripts, probes).
 * A global ignore, so `npm run lint` (the builder alone) skips them as well as the pre-commit gate.
 */
const IGNORED_FOLDERS = [
  "**/allure-results/",
  "**/allure-report/",
  "**/.allure/",
  "**/reports/",
  "**/log/",
  "**/logs/",
  "**/node_modules/",
  "**/jiraupdate/",
];

/** @type {import("eslint").Linter.Config} */
const eslintConfigIgnores = { ignores: IGNORED_FOLDERS };

/**
 * Build the shared ESLint flat config.
 *
 * @param {object} options
 * @param {"webdriverio"} options.preset - Required. WDIO globals, `import-x/order` and
 *   `prettier/prettier` on top of the baseline rules.
 * @param {boolean} [options.isCI] - Enables heavy rules (`import-x/no-cycle`, `import-x/namespace`).
 * @param {boolean} [options.isReportUnusedDisableDirectivesEnabled] - Warn on unused
 *   `eslint-disable` comments.
 * @param {string} [options.tsconfigRootDir] - TS project root (pass `import.meta.dirname`).
 * @param {boolean} [options.wdioGlobals] - Override the preset: WDIO + node + mocha globals.
 * @param {boolean} [options.importOrder] - Override the preset: `import-x/order` as a warning.
 * @param {boolean} [options.prettierRule] - Override the preset: run Prettier as the
 *   `prettier/prettier` ESLint rule (needs `prettier` installed).
 * @returns {import("eslint").Linter.Config[]}
 */
export function buildEslintConfig({
  preset,
  isCI = false,
  isReportUnusedDisableDirectivesEnabled = false,
  tsconfigRootDir = "./",
  ...overrides
} = {}) {
  if (!Object.hasOwn(presets, preset)) {
    throw new Error(
      `buildEslintConfig: "preset" is required, one of ${Object.keys(presets)
        .map((p) => `"${p}"`)
        .join(", ")} (got ${JSON.stringify(preset)})`,
    );
  }
  const unknown = Object.keys(overrides).filter((k) => !Object.hasOwn(presets[preset], k));
  if (unknown.length) throw new Error(`buildEslintConfig: unknown option(s) ${unknown.join(", ")}`);
  const { wdioGlobals, importOrder, prettierRule } = { ...presets[preset], ...overrides };

  return eslintConfig.defineConfig([
    eslintConfigIgnores,
    eslintConfigBase,
    eslintConfigJson,
    ...(wdioGlobals ? [eslintConfigWdioGlobals] : []),

    buildEslintConfigTypescript({
      tsconfigRootDir,
    }),

    ...(isCI
      ? [buildEslintConfigImport({ importOrder })]
      : buildEslintConfigImportLight({ importOrder })),

    eslintConfigPrettierDisable,
    ...(prettierRule ? [eslintConfigPrettierRule] : []),

    [
      {
        linterOptions: {
          /**
           *
           * Since there are differences between CI and local configs, some supressed rules will produce warnings.
           * When using ESLint with the --fix flag, these warnings (comments) will be fixed/removed causing the CI to throw;
           *
           */
          reportUnusedDisableDirectives: isReportUnusedDisableDirectivesEnabled ? "warn" : "off",
        },
      },
    ],
  ]);
}

/**
 * The overrides every consumer layers on top for the pre-commit gate: ignore run outputs, and
 * downgrade `no-require-imports`, `no-unused-vars` and `no-explicit-any` to warnings.
 * @type {import("eslint").Linter.Config[]}
 */
export const eslintOverrides = [
  {
    ignores: IGNORED_FOLDERS,
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "@typescript-eslint/no-require-imports": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
];

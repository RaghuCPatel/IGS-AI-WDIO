import eslintConfig from "eslint/config";
import overridesConfig from "./eslint.config.overrides.mjs";

import * as sharedLinters from "./eslint.config.mjs";

export default eslintConfig.defineConfig([
  sharedLinters.buildEslintConfig({
    /**
     * Have to enable this flag to make sure the pre-commit --fix command
     * doesn't remove the `import-x/no-cycle`. Without them, the CI will throw import-related lint errors
     *
     * It will terribly affect the performance, but it is what it is
     */
    isCI: true,
    isReportUnusedDisableDirectivesEnabled: false,
    tsconfigRootDir: import.meta.dirname,
  }),
  overridesConfig,
]);

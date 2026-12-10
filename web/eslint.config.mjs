// The web project's ESLint config: the repo's shared preset (WDIO globals, import order, Prettier
// as a rule), with type information from this folder's tsconfig.json.
import { buildEslintConfig } from "../eslint.config.mjs";

export default buildEslintConfig({ tsconfigRootDir: import.meta.dirname }, ["packages/**"]);

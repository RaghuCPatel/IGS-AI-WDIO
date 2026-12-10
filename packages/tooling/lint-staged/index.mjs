// Shared lint-staged config builder (the pre-commit step `.husky/pre-commit` runs): the repo's
// zero-warning `npm run lint:pre-commit` gate (decision A9b) with autofix, then format. The
// audit review runs in `.husky/pre-commit` itself, after lint-staged, not here.

/** What each preset builds. */
const presets = {
  // the original mobile framework's config (package.json "lint-staged").
  webdriverio: () => ({
    "*.{ts,tsx,js,mjs,cjs}": ["npm run lint:pre-commit -- --fix", "prettier --write"],
    "*.{json,md,yml,yaml}": ["prettier --write"],
  }),
};

/**
 * Build the lint-staged config for a repo.
 *
 * @param {object} options
 * @param {"webdriverio"} options.preset - Required.
 * @returns {Record<string, string[]>}
 */
export function buildLintStagedConfig({ preset, ...rest } = {}) {
  if (!Object.hasOwn(presets, preset)) {
    throw new Error(
      `buildLintStagedConfig: "preset" is required, one of ${Object.keys(presets)
        .map((p) => `"${p}"`)
        .join(", ")} (got ${JSON.stringify(preset)})`,
    );
  }
  const unknown = Object.keys(rest);
  if (unknown.length) {
    throw new Error(`buildLintStagedConfig: unknown option(s) ${unknown.join(", ")}`);
  }
  return presets[preset]();
}

// Test case IDs - no TypeScript import, so the CLI can load it before it checks for typescript.

/**
 * The test case ID and description of a test title, or null. Accepted forms, all with an optional
 * colon: `[ST-1-TC01]: …` (story-scoped MTC-ID), the same after the case's Zephyr key without its
 * project prefix, `[T1234] [ST-1-TC01]: …` (the Zephyr reporter reads the key from the first
 * brackets; the ID is still the MTC-ID), `[TC001] …` / `[T2113] …` (the token WebdriverIO's
 * `testId` matches), and `T2113: …` (the master prompt's own example). The ID is the manual test
 * case's file name and its JSON scenario `id`.
 */
export function testIdOf(title) {
  const m =
    /^(?:\[T\d+\]\s+)?\[([A-Z][A-Z0-9]*-\d+-TC\d+)\]:?\s*([\s\S]*)$/.exec(title) ??
    /^\[((?:T|TC)\d+)\]:?\s*([\s\S]*)$/.exec(title) ??
    /^((?:T|TC)\d+):\s*([\s\S]*)$/.exec(title);
  return m ? { id: m[1], description: m[2] } : null;
}

/**
 * Test Data Resolver — this web project's configuration of @igs/mobile-core's resolver engine over
 * its catalog (testEnvironment.ts).
 *
 * Resolves @references and {{RANDOM}} / {{EMAIL_DOMAIN}} placeholders in scenario data. Call it
 * once per scenario at the data-load boundary (before / beforeEach), then use the result:
 *
 *   import { resolveTestData, getProfile, getUserCredential } from "../../../../../utilities/config/resolveTestData";
 *   const data = await resolveTestData(rawScenario);
 *
 * Behaviour settings (stated, not defaulted):
 * - `wholeValueRefs: "typed"` — a token that is a whole JSON value ("@app.roles") keeps its type.
 * - `blankCredentials: "throw"` — an unset login or password fails loudly, naming only the env var:
 *   a blank credential typed into a login page could make a negative test pass for the wrong reason.
 * - `unresolvedRefs: "throw"` — an unresolved token fails in every resolving function, naming
 *   every such token.
 * - No `platform` and no PINs: a web profile's `userKey` is one key.
 *
 * `@users.<key>` resolves to the env-var NAME holding that login (test-data-strategy.md §6.2),
 * never the login itself — read the value with getUserCredential(key). The password map is
 * deliberately not a catalog root: reach it only through getUserPassword.
 *
 * TRUST BOUNDARY: tech-stack.md §3 lists this file as Tier-1-only.
 */
import { createTestDataResolver } from "@igs/mobile-core/resolveTestData";

import {
  APP_REFERENCE,
  EMAIL_DOMAIN,
  TEST_PROFILES,
  TEST_USER_PASSWORDS,
  TEST_USERS,
} from "./testEnvironment.js";

export type { PlaceholderConfig } from "@igs/mobile-core/resolveTestData";

/**
 * Every resolvable @reference starts with one of these roots. No `env` root: it would expose the
 * password env-var map to scenario JSON.
 */
const CATALOG: Record<string, unknown> = {
  app: APP_REFERENCE,
  roles: APP_REFERENCE.roles,
  users: TEST_USERS,
  profiles: TEST_PROFILES,
};

export const {
  resolveTestData,
  resolveRef,
  resolveRefs,
  getProfile,
  getUserCredential,
  getUserPassword,
  // A profile's user key. Call it inside the runner (a hook, a test, or a describe body).
  getProfileUserKey,
  resolveRandomPlaceholders,
  resolveNamedPlaceholders,
} = createTestDataResolver({
  catalog: CATALOG,
  profiles: TEST_PROFILES,
  users: TEST_USERS,
  userPasswords: TEST_USER_PASSWORDS,
  emailDomain: EMAIL_DOMAIN,
  wholeValueRefs: "typed",
  blankCredentials: "throw",
  unresolvedRefs: "throw",
});

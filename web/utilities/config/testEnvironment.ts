/**
 * Test Environment Catalog — the single source of truth for Environment and Reference data
 * (audit/test-data-strategy.md §5–§7). Scenario JSON refers to it with @tokens
 * (e.g. "@app.roles.siteUser"); `resolveTestData()` swaps them at load time.
 *
 * Rules:
 * - One canonical spelling per entity — the catalog is the authority.
 * - Secrets never enter the catalog — only env-var KEY names (values live in .env).
 * - Add a new entity here FIRST, then reference it from JSON.
 * - Selected by the TEST_ENV env var (default "qa"); an unknown TEST_ENV fails loudly, never
 *   falls back to another environment.
 * - Each environment names the env var holding its base URL (never a URL literal here, R9);
 *   config/wdio.conf.ts passes BASE_URL to the factory, which fails on a blank or relative one.
 *
 * STATUS: placeholder structure. Roles are empty on purpose: no real value is confirmed yet, and an
 * invented one would be fabricated reference data. Fill them in as pages are discovered (master
 * prompt §6 — Discovery First). A scenario that references a slot that is still empty fails at
 * load time (resolveTestData.ts).
 *
 * TRUST BOUNDARY: tech-stack.md §3 lists this file as Tier-1-only. Any edit needs a frontier-tier
 * session with a named reason plus independent review — never routine Tier-2/3 authoring.
 */
import "dotenv/config";

// ============================================================
// App reference data
// ============================================================
const APP_DATA = {
  roles: {
    // TODO: real role names as the app spells them, e.g. adminUser: "Admin User" — none confirmed yet.
  },
} as const;

// ============================================================
// Users — key → the env-var NAME holding that account's LOGIN (no secrets here).
// getUserCredential(key) reads the named var at runtime and throws if it is blank.
// ============================================================
const USERS = {
  validUser: "VALID_USERNAME",
} as const;

// ============================================================
// Passwords — key → the env-var NAME holding that account's PASSWORD. One key per role as roles
// are added: a single shared password key means one leak compromises every account.
// ============================================================
const USER_PASSWORDS = {
  validUser: "VALID_PASSWORD",
} as const;

// ============================================================
// Selection profiles — named bundles a scenario selects with { "profile": "<name>" }
// (getProfile()). Credential members are catalog KEYS, never values. On web a profile's
// userKey is one key (no per-platform keys).
// ============================================================
const PROFILES = {
  /** The default test account. */
  validUser: {
    userKey: "validUser",
  },
} as const;

// ============================================================
// Environment definitions — TEST_ENV picks one. Add an entry (e.g. staging) only when it is real.
// ============================================================
const ENVIRONMENTS = {
  qa: {
    baseUrlEnv: "QA_BASE_URL",
    app: APP_DATA,
    users: USERS,
    userPasswords: USER_PASSWORDS,
    profiles: PROFILES,
  },
} as const;

// ============================================================
// Exports
// ============================================================
export type EnvironmentKey = keyof typeof ENVIRONMENTS;
export type ProfileKey = keyof typeof PROFILES;

const ENV = process.env.TEST_ENV ?? "qa";
if (!(ENV in ENVIRONMENTS)) {
  throw new Error(
    `TEST_ENV "${ENV}" is not in the catalog (utilities/config/testEnvironment.ts). ` +
      `Known: ${Object.keys(ENVIRONMENTS).join(", ")}`,
  );
}

/** Domain for {{EMAIL_DOMAIN}} in scenario data. TODO: set the product's test email domain. */
export const EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "@example.com";

export const TEST_ENV = ENVIRONMENTS[ENV as EnvironmentKey];
/** The selected environment's base URL, read from the env var the catalog names ("" when unset). */
export const BASE_URL = process.env[TEST_ENV.baseUrlEnv] ?? "";
export const TEST_PROFILES = TEST_ENV.profiles;
export const TEST_USERS = TEST_ENV.users;
export const TEST_USER_PASSWORDS = TEST_ENV.userPasswords;
export const APP_REFERENCE = TEST_ENV.app;

/**
 * Okta access token for API calls (runs on plain Node; no test-runner
 * import).
 *
 * A sign-in step (the app repo's own: a browser signs the API user in to the web app) reads the
 * `okta-token-storage` value the web app keeps in `localStorage` and saves it, through
 * `readOktaTokens` + `saveApiToken`, to a gitignored file. `createOktaTokenSource` reads that
 * file, keeps the token in memory per process, and refreshes it with the refresh token shortly
 * before it expires.
 *
 * Okta rotates refresh tokens: a used one is replaced, and re-using an old one can end the whole
 * session. So only one process refreshes at a time (a lock folder next to the file), and it writes
 * the new tokens back to the file for the others to read.
 *
 * The token is a secret: it is never logged, printed or put in an error message.
 *
 * @module @igs/mobile-core/api
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { log } from "../log";

/** What the sign-in step saves and the token source reads. */
export type SavedApiToken = {
  accessToken: string;
  /** Expiry of the access token, in seconds since 1970 (Okta's `expiresAt`). */
  expiresAt: number;
  refreshToken?: string;
  /** Okta's token endpoint, used for the refresh. */
  tokenUrl?: string;
  /** The Okta app (client) that issued the tokens; the refresh must name the same one. */
  clientId?: string;
  scopes: string[];
  /** The web app's origin the tokens were issued to; sent as `Origin` on the refresh. */
  origin: string;
};

/** The part of `fetch` the refresh uses (tests supply their own). */
export type TokenFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type OktaTokenSourceOptions = {
  /** Default: the global `fetch` (Node 20+). */
  fetch?: TokenFetch;
  /** What to tell the operator when the saved sign-in can't be used (e.g. the setup command). */
  signInAgain?: string;
};

type OktaTokenStorage = {
  accessToken?: {
    accessToken?: string;
    expiresAt?: number;
    scopes?: string[];
    claims?: { cid?: string };
  };
  idToken?: { clientId?: string };
  refreshToken?: { refreshToken?: string; tokenUrl?: string };
};

const REFRESH_MARGIN_SECONDS = 300; // refresh when less than 5 minutes are left
const LOCK_WAIT_MS = 30000;
const LOCK_STALE_MS = 60000;
const LOCK_RETRY_MS = 200;
const SIGN_IN_AGAIN = "Sign the API user in again (the repo's API sign-in step).";

/**
 * Reads the Okta tokens from the web app's `okta-token-storage` value.
 * @param oktaTokenStorage - `localStorage.getItem("okta-token-storage")` in the signed-in browser
 * @param origin - the web app's origin the tokens were issued to
 * @returns The tokens to save; throws when the access token is missing
 */
export function readOktaTokens(
  oktaTokenStorage: string | null | undefined,
  origin: string,
): SavedApiToken {
  if (!oktaTokenStorage) {
    throw new Error(`No okta-token-storage in the browser for ${origin} after the sign-in`);
  }
  const storage = JSON.parse(oktaTokenStorage) as OktaTokenStorage;
  const access = storage.accessToken;
  if (!access?.accessToken || typeof access.expiresAt !== "number") {
    throw new Error(`okta-token-storage for ${origin} holds no access token after the sign-in`);
  }
  return {
    accessToken: access.accessToken,
    expiresAt: access.expiresAt,
    refreshToken: storage.refreshToken?.refreshToken,
    tokenUrl: storage.refreshToken?.tokenUrl,
    clientId: storage.idToken?.clientId ?? access.claims?.cid,
    scopes: access.scopes ?? [],
    origin,
  };
}

/**
 * Saves the tokens. Written to a temporary name and then renamed, so a parallel process never
 * reads half a file. The file is readable by its owner only (mode 0600).
 * @param file - the gitignored token file
 * @param token - the tokens to save
 */
export function saveApiToken(file: string, token: SavedApiToken): void {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  // Owner-only: the file holds the access token and the rotating refresh token. The folder mode
  // applies only to a folder created here; Windows ignores both.
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(temp, JSON.stringify(token), { mode: 0o600 });
  fs.renameSync(temp, file);
}

const warned = new Set<string>();

/** Warns, once per file, when other users of the machine can read the token file (POSIX). */
function warnIfShared(file: string): void {
  if (process.platform === "win32" || warned.has(file)) return;
  if ((fs.statSync(file).mode & 0o077) === 0) return;
  warned.add(file);
  log.warn(`The API token file is readable by other users. Run: chmod 600 "${file}"`);
}

function readSaved(file: string): SavedApiToken | undefined {
  if (!fs.existsSync(file)) return undefined;
  warnIfShared(file);
  return JSON.parse(fs.readFileSync(file, "utf8")) as SavedApiToken;
}

function isFresh(token: SavedApiToken | undefined): token is SavedApiToken {
  return token !== undefined && token.expiresAt - Date.now() / 1000 > REFRESH_MARGIN_SECONDS;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withLock<T>(file: string, again: string, work: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  const started = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
      break;
    } catch {
      const age = fs.existsSync(lock) ? Date.now() - fs.statSync(lock).mtimeMs : 0;
      if (age > LOCK_STALE_MS) fs.rmSync(lock, { recursive: true, force: true });
      else if (Date.now() - started > LOCK_WAIT_MS) {
        throw new Error(`Timed out waiting for another process to refresh the API token. ${again}`);
      } else await pause(LOCK_RETRY_MS);
    }
  }
  try {
    return await work();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

async function refresh(
  saved: SavedApiToken,
  fetchFn: TokenFetch,
  again: string,
): Promise<SavedApiToken> {
  if (!saved.refreshToken || !saved.tokenUrl || !saved.clientId) {
    throw new Error(
      `The API token has expired and the saved sign-in has no refresh token. ${again}`,
    );
  }
  const response = await fetchFn(saved.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      Origin: saved.origin,
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: saved.clientId,
      refresh_token: saved.refreshToken,
      scope: saved.scopes.join(" "),
    }).toString(),
  });
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    error?: string;
  };
  if (!response.ok || !body.access_token || typeof body.expires_in !== "number") {
    // Only Okta's error code is reported: the body of a successful answer holds tokens.
    throw new Error(
      `Refreshing the API token failed (HTTP ${response.status}, ${body.error ?? "no error code"}). ${again}`,
    );
  }
  return {
    ...saved,
    accessToken: body.access_token,
    expiresAt: Math.floor(Date.now() / 1000) + body.expires_in,
    refreshToken: body.refresh_token ?? saved.refreshToken,
  };
}

/**
 * A token function for `GraphQLClient`: returns the saved access token, refreshing it (once, for
 * all processes) when less than 5 minutes are left.
 * @param file - the token file the sign-in step wrote
 * @param options - `fetch` for the refresh; `signInAgain`, the operator's next step in errors
 * @returns A function that resolves to a valid access token, or throws (class ENVIRONMENT)
 */
export function createOktaTokenSource(
  file: string,
  options: OktaTokenSourceOptions = {},
): () => Promise<string> {
  const again = `${options.signInAgain ?? SIGN_IN_AGAIN} Failure class ENVIRONMENT.`;
  const fetchFn = options.fetch ?? (globalThis.fetch as unknown as TokenFetch);
  let cached: SavedApiToken | undefined;
  return async () => {
    if (isFresh(cached)) return cached.accessToken;
    const saved = readSaved(file);
    if (!saved) throw new Error(`No saved API token at ${file}. ${again}`);
    if (isFresh(saved)) {
      cached = saved;
      return saved.accessToken;
    }
    cached = await withLock(file, again, async () => {
      const current = readSaved(file) ?? saved; // another process may have refreshed it already
      if (isFresh(current)) return current;
      const renewed = await refresh(current, fetchFn, again);
      saveApiToken(file, renewed);
      return renewed;
    });
    return cached.accessToken;
  };
}

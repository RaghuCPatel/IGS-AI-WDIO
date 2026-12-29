/**
 * GraphQL client on `fetch` — runner-neutral, so it runs in a WebdriverIO test, a WDIO hook or a
 * plain Node setup script. The mobile twin of the web playwright package's client (parity M18):
 * the same rules, without Playwright's `APIRequestContext`.
 *
 * - The access token is sent as a bearer token and is never logged or reported: every occurrence
 *   of it in a report attachment, a log line or an error message becomes `[REDACTED]`.
 * - A GraphQL `errors[]` entry or a non-2xx status is **returned**, never thrown, so the caller
 *   decides; only a request that cannot be sent (network, timeout) throws.
 * - A body that is not JSON (e.g. a 502 HTML page) keeps its status and raw text.
 * - One call = one report step when a `report` hook is given (wdio supplies an Allure one);
 *   setup code runs without one and only logs.
 *
 * @module @igs/mobile-core/api
 */
import { log } from "../log";

/** Variables sent with a GraphQL operation. */
export type GraphQLVariables = Record<string, unknown>;

/** One entry of a GraphQL response's `errors` array. */
export type GraphQLError = {
  message: string;
  path?: Array<string | number>;
  extensions?: { code?: string; [key: string]: unknown };
  [key: string]: unknown;
};

/** A GraphQL response body; `{}` when the HTTP body was not JSON. */
export type GraphQLResponseBody<TData> = {
  data?: TData | null;
  errors?: GraphQLError[];
  [key: string]: unknown;
};

/** What one call returns: exactly what the server answered, plus timing. */
export type GraphQLResult<TData> = {
  /** The operation name sent (or read from the document), used in steps and logs. */
  operationName: string;
  statusCode: number;
  body: GraphQLResponseBody<TData>;
  /** The raw response text (redacted), kept for non-JSON bodies. */
  rawText: string;
  /** False when the body could not be parsed as JSON; `body` is then `{}`. */
  isJson: boolean;
  durationMs: number;
};

/** A fixed token, or a function that returns one (e.g. `createOktaTokenSource`). Omit for none. */
export type TokenSource = string | (() => string | Promise<string>);

/** Where a call is reported: a step around it and attachments inside the step. */
export type GraphQLReport = {
  step<T>(name: string, body: () => Promise<T>): Promise<T>;
  attach(name: string, content: string, type: "application/json" | "text/plain"): void;
};

/** The part of `fetch` the client uses, so tests (or a proxy-aware caller) can supply their own. */
export type GraphQLFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ status: number; text(): Promise<string> }>;

/** Settings for {@link GraphQLClient}. Endpoint, token and headers come from the repo's catalog. */
export type GraphQLClientOptions = {
  endpoint: string;
  token?: TokenSource;
  /**
   * Extra request headers (never put the token here — use `token`). A getter is read on every
   * call, so a header such as a per-request id can change each time.
   */
  headers?: Record<string, string>;
  /** Per-request timeout in ms. Default 30 000. A request is never retried. */
  timeoutMs?: number;
  report?: GraphQLReport;
  /** Default: the global `fetch` (Node 20+). */
  fetch?: GraphQLFetch;
};

const DEFAULT_TIMEOUT_MS = 30_000;
const REDACTED = "[REDACTED]";

/**
 * Replace every occurrence of `secret` in `text` with `[REDACTED]`.
 * @param text - text that may contain the secret
 * @param secret - the value to hide; nothing is replaced when empty
 * @returns the redacted text
 */
export function redactSecret(text: string, secret: string | undefined): string {
  return secret ? text.split(secret).join(REDACTED) : text;
}

/**
 * The `errors[].message` values of a response, in order (`[]` when there are none).
 * @param body - a GraphQL response body
 * @returns the error messages
 */
export function graphQLErrorMessages(body: GraphQLResponseBody<unknown>): string[] {
  return (body.errors ?? []).map((e) => String(e.message));
}

/**
 * The `errors[].extensions.code` values of a response, skipping errors without a code.
 * @param body - a GraphQL response body
 * @returns the error codes
 */
export function graphQLErrorCodes(body: GraphQLResponseBody<unknown>): string[] {
  return (body.errors ?? [])
    .map((e) => e.extensions?.code)
    .filter((c): c is string => typeof c === "string");
}

/** The operation name declared in a document (`mutation CreateStudy(...)` → `CreateStudy`). */
function nameFromDocument(document: string): string | undefined {
  return /\b(?:query|mutation|subscription)\s+([A-Za-z_]\w*)/.exec(document)?.[1];
}

async function resolveToken(token: TokenSource | undefined): Promise<string | undefined> {
  if (token === undefined) return undefined;
  const value = typeof token === "function" ? await token() : token;
  if (!value) throw new Error("GraphQLClient: the token source returned an empty token");
  return value;
}

function parseBody<TData>(rawText: string): { body: GraphQLResponseBody<TData>; isJson: boolean } {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { body: parsed as GraphQLResponseBody<TData>, isJson: true };
    }
  } catch {
    // not JSON — fall through
  }
  return { body: {}, isJson: false };
}

/** No report hook: run the call, attach nothing. */
const NO_REPORT: GraphQLReport = { step: (_name, body) => body(), attach: () => undefined };

/** Sends GraphQL operations; see the module header for the logging and error rules. */
export class GraphQLClient {
  private readonly fetch: GraphQLFetch;

  /** @param options - endpoint, token source, extra headers, timeout, report hook, fetch */
  public constructor(private readonly options: GraphQLClientOptions) {
    if (!options.endpoint) throw new Error("GraphQLClient: endpoint is required");
    const fetchFn = options.fetch ?? (globalThis.fetch as GraphQLFetch | undefined);
    if (!fetchFn) throw new Error("GraphQLClient: no fetch available (Node 20+ or options.fetch)");
    this.fetch = fetchFn;
  }

  /**
   * Send one GraphQL operation and return what the server answered.
   * @param document - the GraphQL document (query or mutation, with fragments)
   * @param variables - the operation variables
   * @param operationName - the operation name; read from the document when omitted
   * @returns status, parsed body (or `{}`), raw text, JSON flag and duration
   */
  public async execute<TData>(
    document: string,
    variables: GraphQLVariables = {},
    operationName?: string,
  ): Promise<GraphQLResult<TData>> {
    const name = operationName ?? nameFromDocument(document) ?? "anonymous";
    const token = await resolveToken(this.options.token);
    const hide = (text: string) => redactSecret(text, token);
    const report = this.options.report ?? NO_REPORT;

    return report.step(`GraphQL ${name}`, async () => {
      report.attach(
        `${name} variables`,
        hide(JSON.stringify(variables, null, 2)),
        "application/json",
      );
      const started = Date.now();
      const timeout = AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      let response;
      try {
        response = await this.fetch(this.options.endpoint, {
          method: "POST",
          headers: {
            ...this.options.headers,
            "Content-Type": "application/json",
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ operationName, query: document, variables }),
          signal: timeout,
        });
      } catch (error) {
        const reason = hide(error instanceof Error ? error.message : String(error));
        log.error(`GraphQL ${name}: request failed`, { reason });
        // No `cause`: the original error can hold the token, which `hide` masks in `reason`.
        // eslint-disable-next-line preserve-caught-error
        throw new Error(`GraphQL ${name}: request failed — ${reason}`);
      }
      const durationMs = Date.now() - started;
      const rawText = hide(await response.text());
      const { body, isJson } = parseBody<TData>(rawText);
      const result: GraphQLResult<TData> = {
        operationName: name,
        statusCode: response.status,
        body,
        rawText,
        isJson,
        durationMs,
      };
      report.attach(
        `${name} response ${result.statusCode}`,
        isJson ? JSON.stringify(body, null, 2) : rawText,
        isJson ? "application/json" : "text/plain",
      );
      const errors = graphQLErrorMessages(body);
      log.info(`GraphQL ${name} → ${result.statusCode} in ${durationMs}ms`, {
        ...(errors.length ? { errors } : {}),
        ...(isJson ? {} : { nonJsonBody: true }),
      });
      return result;
    });
  }
}

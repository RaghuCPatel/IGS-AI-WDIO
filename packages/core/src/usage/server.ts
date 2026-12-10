/**
 * Usage server — serves the aggregation endpoint and the dashboard.
 *
 *   GET /                    the dashboard page
 *   GET /usage/summary          totals, the breakdowns, the runs, the work items and the recent
 *                               records (JSON). Query: limit, runs, story, branch_name, since,
 *                               until; a bad filter is a 400 with the reason. Raw `branch`
 *                               patterns are CLI-only (`branch_name` is an exact, escaped name).
 *
 * Uses only `node:http`. Binds to 127.0.0.1 by default: the log can name operations and error
 * messages, so exposing it beyond the machine is an explicit choice (`host`).
 *
 * @module @igs/mobile-core/usage
 */
import http from "node:http";
import path from "node:path";

import { defaultUsageLogFile } from "./record";
import { resolveSummaryFilters, summarizeUsage } from "./summary";
import { USAGE_DASHBOARD_HTML } from "./ui";

/** Options for the usage server. */
export interface UsageServerOptions {
  /** Log file to summarize. Default: {@link defaultUsageLogFile}. */
  logFile?: string;
  /** Port. Default 4319; 0 picks a free port. */
  port?: number;
  /** Interface to bind. Default `127.0.0.1` (this machine only). */
  host?: string;
}

/** Default port of the usage server. */
export const DEFAULT_USAGE_PORT = 4319;

/** Creates (but does not start) the usage HTTP server. */
export function createUsageServer(options: Pick<UsageServerOptions, "logFile"> = {}): http.Server {
  const logFile = path.resolve(options.logFile ?? defaultUsageLogFile());
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const send = (status: number, type: string, body: string): void => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      send(405, "application/json", JSON.stringify({ error: "Method not allowed" }));
      return;
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      send(200, "text/html; charset=utf-8", USAGE_DASHBOARD_HTML);
      return;
    }
    if (url.pathname === "/usage/summary") {
      const q = (name: string): string | undefined => {
        const v = url.searchParams.get(name);
        return v === null || v.trim() === "" ? undefined : v.trim();
      };
      const options = {
        limit: q("limit") === undefined ? undefined : Number(q("limit")),
        runsLimit: q("runs") === undefined ? undefined : Number(q("runs")),
        story: q("story"),
        branchName: q("branch_name"),
        since: q("since"),
        until: q("until"),
      };
      // A bad filter is the caller's mistake (400); anything else is the server's (500).
      try {
        // No raw `branch` pattern over HTTP: any page can send this server a request, and a
        // hostile regex could stall it. A story key is escaped before it becomes a pattern.
        if (url.searchParams.has("branch")) {
          throw new Error("branch patterns are not accepted here; use story=<KEY> (or the CLI)");
        }
        if (options.story !== undefined && options.story.length > 100) {
          throw new Error("story must be at most 100 characters");
        }
        if (options.branchName !== undefined && options.branchName.length > 200) {
          throw new Error("branch_name must be at most 200 characters");
        }
        resolveSummaryFilters(options);
      } catch (e) {
        send(400, "application/json", JSON.stringify({ error: (e as Error).message }));
        return;
      }
      try {
        send(200, "application/json", JSON.stringify(summarizeUsage(logFile, options)));
      } catch (e) {
        send(500, "application/json", JSON.stringify({ error: (e as Error).message }));
      }
      return;
    }
    send(404, "application/json", JSON.stringify({ error: "Not found" }));
  });
}

/** Starts the usage server and resolves once it is listening, with its URL. */
export function startUsageServer(
  options: UsageServerOptions = {},
): Promise<{ server: http.Server; url: string }> {
  const server = createUsageServer(options);
  const host = options.host ?? "127.0.0.1";
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? DEFAULT_USAGE_PORT, host, () => {
      server.off("error", reject);
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : options.port;
      const shownHost = host.includes(":") ? `[${host}]` : host;
      resolve({ server, url: `http://${shownHost}:${port}/` });
    });
  });
}

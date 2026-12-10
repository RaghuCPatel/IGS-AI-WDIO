/**
 * Records a worker's console output (which includes every `log.*` line) so each test's slice can
 * be attached to its Allure result. Output still reaches the terminal unchanged.
 */

/** Console methods the capture wraps, with the level written into each recorded line. */
const LEVELS = [
  ["log", "LOG"],
  ["info", "INFO"],
  ["warn", "WARN"],
  ["error", "ERROR"],
  ["debug", "DEBUG"],
] as const;

/** Formats console arguments the way the original config did: objects as JSON, the rest as text. */
export function formatConsoleArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (arg === null) return "null";
      if (arg === undefined) return "undefined";
      if (arg instanceof Error) return arg.stack ?? `${arg.name}: ${arg.message}`;
      if (typeof arg === "object") {
        try {
          return JSON.stringify(arg);
        } catch {
          return String(arg);
        }
      }
      return String(arg);
    })
    .join(" ");
}

/** A console recorder for one worker session. */
export type ConsoleCapture = {
  /** Start recording (idempotent). */
  start(): void;
  /** Stop recording and put the original console methods back. */
  stop(): void;
  /** Mark the start of a test: {@link sinceMark} returns the lines recorded after this. */
  mark(): void;
  /** Lines recorded since the last {@link mark} (all lines when never marked). */
  sinceMark(): string[];
};

/**
 * Create a recorder over `target` (the global console by default). Each recorded line is
 * `[<ISO time>] [<LEVEL>] <text>`. The session log is kept whole and sliced per test, as before.
 */
export function createConsoleCapture(
  target: Console = console,
  now: () => Date = () => new Date(),
): ConsoleCapture {
  const lines: string[] = [];
  const originals = new Map<string, (...args: unknown[]) => void>();
  let markIndex = 0;
  const methods = target as unknown as Record<string, (...args: unknown[]) => void>;

  return {
    start() {
      if (originals.size > 0) return;
      for (const [method, level] of LEVELS) {
        const original = methods[method];
        if (typeof original !== "function") continue;
        originals.set(method, original);
        methods[method] = (...args: unknown[]) => {
          original.apply(target, args);
          lines.push(`[${now().toISOString()}] [${level}] ${formatConsoleArgs(args)}`);
        };
      }
    },
    stop() {
      for (const [method, original] of originals) methods[method] = original;
      originals.clear();
    },
    mark() {
      markIndex = lines.length;
    },
    sinceMark() {
      return lines.slice(markIndex);
    },
  };
}

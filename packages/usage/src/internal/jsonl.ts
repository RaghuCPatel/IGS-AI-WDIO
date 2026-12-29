/**
 * JSON Lines append used by the usage tracker. Internal — not a package entry point.
 */
import fs from "node:fs";
import path from "node:path";

/**
 * Appends `value` as one JSON line, creating the folder if needed. If the file ends mid-line
 * (a crash during an earlier write), a newline is written first so the new record doesn't fuse
 * with the broken one.
 */
export function appendJsonLine(file: string, value: unknown): void {
  appendJsonLines(file, [value]);
}

/** Appends each of `values` as one JSON line in a single write (same mid-line repair as above). */
export function appendJsonLines(file: string, values: readonly unknown[]): void {
  if (values.length === 0) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let prefix = "";
  if (fs.existsSync(file)) {
    const { size } = fs.statSync(file);
    if (size > 0) {
      const fd = fs.openSync(file, "r");
      try {
        const last = Buffer.alloc(1);
        fs.readSync(fd, last, 0, 1, size - 1);
        if (last[0] !== 0x0a) prefix = "\n";
      } finally {
        fs.closeSync(fd);
      }
    }
  }
  const body = values.map((v) => `${JSON.stringify(v)}\n`).join("");
  fs.appendFileSync(file, `${prefix}${body}`, "utf8");
}

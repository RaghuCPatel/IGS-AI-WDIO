/**
 * Screenshot date-time stamp, runner-neutral: draws the date and time into a PNG as a dark strip
 * added below the image, so nothing on the screen is covered. Pure Node (zlib only, no image
 * library, no native code). Used by `@igs/mobile-wdio` for every UICommands and assertion
 * screenshot; exported for a repo's own screenshot code.
 */
import { deflateSync, inflateSync } from "node:zlib";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The stamp text for `now`: local time with its zone and UTC offset, then UTC, e.g.
 * `2026-11-30 16:22:41 Asia/Calcutta (UTC+05:30) | 2026-11-30 10:52:41 UTC`. On a machine whose
 * zone is UTC (most CI runners) only the UTC part is given.
 */
export function evidenceTimestamp(now: Date = new Date()): string {
  const utc =
    `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())} ` +
    `${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())} UTC`;
  const offset = -now.getTimezoneOffset();
  if (offset === 0) return utc;
  const local =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const abs = Math.abs(offset);
  const sign = offset > 0 ? "+" : "-";
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${local} ${zone} (UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}) | ${utc}`;
}

// 5x7 pixel font, one string per row ("#" = ink). Letters are drawn upper case.
const FONT: Record<string, string[]> = {
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["###..", "#..#.", "#...#", "#...#", "#...#", "#..#.", "###.."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  "(": ["...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."],
  ")": [".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  "|": ["..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  _: [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
};
const GLYPH_W = 5;
const GLYPH_H = 7;
const CELL_W = GLYPH_W + 1;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An image as 8-bit RGBA rows. */
type Rgba = { width: number; height: number; data: Buffer };

/** Decode an 8-bit, non-interlaced PNG to RGBA; `undefined` for anything else. */
function decodePng(png: Buffer): Rgba | undefined {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let palette: Buffer | undefined;
  let transparency: Buffer | undefined;
  const idat: Buffer[] = [];
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const bitDepth = body[8];
      colorType = body[9];
      const interlace = body[12];
      if (bitDepth !== 8 || interlace !== 0 || ![0, 2, 3, 4, 6].includes(colorType))
        return undefined;
    } else if (type === "PLTE") palette = body;
    else if (type === "tRNS") transparency = body;
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
  }
  if (!width || !height || !idat.length || (colorType === 3 && !palette)) return undefined;

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType]!;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length < height * (stride + 1)) return undefined;

  // Undo the per-row filters (PNG spec §9).
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[row + x - channels] : 0;
      const b = y > 0 ? pixels[prev + x] : 0;
      const c = y > 0 && x >= channels ? pixels[prev + x - channels] : 0;
      let value = raw[src + x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) return undefined;
      pixels[row + x] = value & 0xff;
    }
  }

  const data = Buffer.alloc(width * height * 4);
  for (let i = 0, o = 0; i < pixels.length; i += channels, o += 4) {
    if (colorType === 6) pixels.copy(data, o, i, i + 4);
    else if (colorType === 2) {
      data[o] = pixels[i];
      data[o + 1] = pixels[i + 1];
      data[o + 2] = pixels[i + 2];
      data[o + 3] = 255;
    } else if (colorType === 0 || colorType === 4) {
      data[o] = data[o + 1] = data[o + 2] = pixels[i];
      data[o + 3] = colorType === 4 ? pixels[i + 1] : 255;
    } else {
      const index = pixels[i];
      data[o] = palette![index * 3];
      data[o + 1] = palette![index * 3 + 1];
      data[o + 2] = palette![index * 3 + 2];
      data[o + 3] = transparency && index < transparency.length ? transparency[index] : 255;
    }
  }
  return { width, height, data };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** Encode RGBA as an 8-bit PNG (every row "Sub"-filtered, which keeps flat strips small). */
function encodePng({ width, height, data }: Rgba): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = 1;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? data[y * stride + x - 4] : 0;
      raw[o + 1 + x] = (data[y * stride + x] - left) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Return `png` with `text` drawn in light type on a dark strip added below it (the image grows by
 * the strip's height; the screen itself is not covered). The type scales with the image width. A
 * PNG this can't read (not 8-bit, interlaced, or not a PNG at all) is returned unchanged.
 */
export function stampPng(png: Buffer, text: string = evidenceTimestamp()): Buffer {
  let image: Rgba | undefined;
  try {
    image = decodePng(png);
  } catch {
    image = undefined;
  }
  if (!image) return png;

  const glyphs = [...text.toUpperCase()].map((ch) => FONT[ch] ?? FONT["?"]);
  const scale = Math.max(
    1,
    Math.min(6, Math.floor((image.width * 0.94) / (glyphs.length * CELL_W))),
  );
  const margin = 2 * scale;
  const stripHeight = GLYPH_H * scale + 2 * margin;
  const width = image.width;
  const height = image.height + stripHeight;
  const data = Buffer.alloc(width * height * 4);
  image.data.copy(data, 0);
  for (let i = image.data.length; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = 24;
    data[i + 3] = 255;
  }

  const left = Math.max(margin, Math.floor((width - glyphs.length * CELL_W * scale) / 2));
  const top = image.height + margin;
  glyphs.forEach((rows, index) => {
    const gx = left + index * CELL_W * scale;
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < GLYPH_W; rx++) {
        if (row[rx] !== "#") continue;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const x = gx + rx * scale + dx;
            if (x >= width) continue;
            const o = ((top + ry * scale + dy) * width + x) * 4;
            data[o] = data[o + 1] = data[o + 2] = 255;
          }
        }
      }
    });
  });
  return encodePng({ width, height, data });
}

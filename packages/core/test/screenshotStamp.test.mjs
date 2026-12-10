// Tests for the screenshot date-time stamp (core 0.16.0): the stamp text, and the strip drawn below
// a real PNG (Chrome's, RGB, rows filtered Sub / Up / Paeth) without changing the original pixels.
// Run: npm test -w @igs/mobile-core
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { inflateSync } from "node:zlib";

import { evidenceTimestamp, stampPng } from "../dist/screenshotStamp.mjs";

const fixture = fs.readFileSync(new URL("./fixtures/chrome-rgb-1000x600.png", import.meta.url));

/** Decode the stamper's own output (8-bit RGBA, every row Sub-filtered). */
function decodeOwn(png) {
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      assert.equal(body[8], 8);
      assert.equal(body[9], 6);
    }
    if (type === "IDAT") idat.push(body);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const data = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (stride + 1)], 1);
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? data[y * stride + x - 4] : 0;
      data[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + left) & 0xff;
    }
  }
  const at = (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
  return { width, height, at, data };
}

test("evidenceTimestamp: local with zone and offset, then UTC", () => {
  const text = evidenceTimestamp(new Date(Date.UTC(2026, 10, 30, 10, 52, 41)));
  assert.match(text, /2026-11-30 10:52:41 UTC$/);
  if (new Date().getTimezoneOffset() !== 0) {
    assert.match(text, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \S+ \(UTC[+-]\d\d:\d\d\) \| /);
  }
});

test("stampPng adds a strip below the image and keeps every original pixel", () => {
  const out = decodeOwn(
    stampPng(fixture, "2026-11-30 19:18:28 ASIA/CALCUTTA (UTC+05:30) | 2026-11-30 13:48:28 UTC"),
  );
  assert.equal(out.width, 1000);
  assert.ok(out.height > 600 && out.height < 700, `height ${out.height}`);
  // Known pixels of the fixture: white page, the blue box at x 40-340, y 200-260.
  assert.deepEqual(out.at(500, 100), [255, 255, 255, 255]);
  assert.deepEqual(out.at(100, 230), [0, 128, 255, 255]);
  assert.deepEqual(out.at(339, 259), [0, 128, 255, 255]);
  // The strip: dark background with white type.
  const strip = [];
  for (let y = 600; y < out.height; y++) for (let x = 0; x < 1000; x++) strip.push(out.at(x, y)[0]);
  assert.ok(strip.filter((v) => v === 24).length > strip.length / 2, "mostly dark");
  assert.ok(strip.filter((v) => v === 255).length > 500, "has type");
});

test("stampPng returns anything it can't read unchanged", () => {
  const notPng = Buffer.from("png");
  assert.equal(stampPng(notPng), notPng);
  const truncated = fixture.subarray(0, 100);
  assert.equal(stampPng(truncated), truncated);
});

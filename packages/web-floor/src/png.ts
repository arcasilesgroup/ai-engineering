// A PNG decoder small enough to read: what a Chromium screenshot emits, nothing more.
//
// The contrast pass needs the painted ground under a run of text, and the only honest
// source is the screenshot the browser just took. Decoding it here keeps the package
// free of an image library; the alternative — an `<img>` drawn onto a canvas inside the
// audited page — would be at the mercy of that page's content security policy.
//
// Supported: 8 bits per channel, RGB or RGBA, non-interlaced, which is exactly what
// `page.screenshot({ type: "png" })` produces. Anything else is refused by name rather
// than decoded into numbers nobody can trust.

import { inflateSync } from "node:zlib";

export interface Bitmap {
  readonly width: number;
  readonly height: number;
  /** Straight RGBA, four bytes per pixel, row-major. */
  readonly pixels: Uint8Array;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;
const CHANNELS_BY_COLOUR_TYPE: Readonly<Record<number, number>> = { 2: 3, 6: 4 };

interface Header {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
}

function readHeader(png: Buffer): Header {
  for (let index = 0; index < SIGNATURE.length; index += 1) {
    if (png[index] !== SIGNATURE[index]) throw new Error("the screenshot is not a PNG");
  }
  const bitDepth = png[24];
  const colourType = png[25];
  const interlace = png[28];
  if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${String(bitDepth)}`);
  if (interlace !== 0) throw new Error("unsupported interlaced PNG");
  const channels = CHANNELS_BY_COLOUR_TYPE[colourType ?? -1];
  if (channels === undefined) throw new Error(`unsupported PNG colour type ${String(colourType)}`);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), channels };
}

/** The concatenated payload of every `IDAT` chunk, inflated. */
function imageData(png: Buffer): Buffer {
  const parts: Buffer[] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    if (type === "IDAT") parts.push(png.subarray(offset + 8, offset + 8 + length));
    if (type === "IEND") break;
    offset += length + 12;
  }
  if (parts.length === 0) throw new Error("the PNG carries no image data");
  return inflateSync(Buffer.concat(parts));
}

/** Undo one scanline's filter, writing into `out` at `at`. See RFC 2083 §6. */
function unfilter(filter: number, raw: Buffer, previous: Buffer, out: Uint8Array, at: number, stride: number, bpp: number): void {
  for (let index = 0; index < stride; index += 1) {
    const value = raw[index] ?? 0;
    const left = index >= bpp ? (out[at + index - bpp] ?? 0) : 0;
    const up = previous[index] ?? 0;
    const upLeft = index >= bpp ? (previous[index - bpp] ?? 0) : 0;
    let result: number;
    if (filter === 0) result = value;
    else if (filter === 1) result = value + left;
    else if (filter === 2) result = value + up;
    else if (filter === 3) result = value + ((left + up) >> 1);
    else if (filter === 4) {
      // Paeth: the neighbour the gradient predicts, chosen out of three.
      const estimate = left + up - upLeft;
      const toLeft = Math.abs(estimate - left);
      const toUp = Math.abs(estimate - up);
      const toUpLeft = Math.abs(estimate - upLeft);
      result = value + (toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft);
    } else throw new Error(`unknown PNG filter ${filter}`);
    out[at + index] = result & 0xff;
  }
}

export function decodePng(png: Buffer): Bitmap {
  const { width, height, channels } = readHeader(png);
  const raw = imageData(png);
  const stride = width * channels;
  const pixels = new Uint8Array(width * height * 4);
  const previous = Buffer.alloc(stride);
  const row = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    unfilter(filter, line, previous, row, 0, stride, channels);
    previous.set(row);
    for (let x = 0; x < width; x += 1) {
      const target = (y * width + x) * 4;
      const source = x * channels;
      pixels[target] = row[source] ?? 0;
      pixels[target + 1] = row[source + 1] ?? 0;
      pixels[target + 2] = row[source + 2] ?? 0;
      pixels[target + 3] = channels === 4 ? (row[source + 3] ?? 255) : 255;
    }
  }
  return { width, height, pixels };
}

/**
 * Alpha bleed for 8-bit RGBA PNGs: every fully transparent pixel takes the colour of the nearest
 * solid pixel, its alpha left at 0.
 *
 * A browser screenshot stores fully transparent pixels as black. Viewers that composite correctly
 * never show it, but a tool that resizes or filters without premultiplying alpha (LibreOffice's
 * PDF export, many image resizers) averages that black into the edges: white artwork thins and
 * the icon's white tile gets a grey rim. With the edge colour underneath, the same naive filter
 * blends edge colour with edge colour. Partly transparent pixels keep their own colour; only
 * pixels at least half opaque seed the fill, so faint anti-aliasing never spreads its rounding.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SEED_ALPHA = 128;

function readChunks(png) {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG file");
  const chunks = [];
  for (let p = 8; p < png.length;) {
    const length = png.readUInt32BE(p);
    chunks.push({
      type: png.toString("latin1", p + 4, p + 8),
      data: png.subarray(p + 8, p + 8 + length),
    });
    p += 12 + length;
  }
  return chunks;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

function unfilter(raw, width, height, bpp) {
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[row + i - bpp] : 0;
      const b = y > 0 ? out[row - stride + i] : 0;
      const c = i >= bpp && y > 0 ? out[row - stride + i - bpp] : 0;
      const x = raw[src + i];
      const predictor = [0, a, b, (a + b) >> 1, paeth(a, b, c)][type];
      if (predictor === undefined) throw new Error(`unknown PNG filter ${type}`);
      out[row + i] = (x + predictor) & 0xff;
    }
  }
  return out;
}

/** Each row with whichever of the five filters gives the smallest absolute sum. */
function filter(pixels, width, height, bpp) {
  const stride = width * bpp;
  const out = Buffer.alloc((stride + 1) * height);
  const line = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    let best = null;
    let bestScore = Infinity;
    for (let type = 0; type < 5; type++) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? pixels[row + i - bpp] : 0;
        const b = y > 0 ? pixels[row - stride + i] : 0;
        const c = i >= bpp && y > 0 ? pixels[row - stride + i - bpp] : 0;
        const v = (pixels[row + i] - [0, a, b, (a + b) >> 1, paeth(a, b, c)][type]) & 0xff;
        line[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        best = Buffer.concat([Buffer.from([type]), line]);
      }
    }
    best.copy(out, y * (stride + 1));
  }
  return out;
}

function bleed(pixels, width, height) {
  const count = width * height;
  // The seed each reached pixel takes its colour from; -1 while unreached.
  const source = new Int32Array(count).fill(-1);
  const queue = new Int32Array(count);
  let tail = 0;
  for (let i = 0; i < count; i++) {
    if (pixels[4 * i + 3] >= SEED_ALPHA) {
      source[i] = i;
      queue[tail++] = i;
    }
  }
  // Breadth-first from the seeds, so each pixel takes the colour of a nearest seed. Faint edge
  // pixels keep their own colour and pass their seed's colour on.
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % width;
    const y = (i - x) / width;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (source[j] !== -1) continue;
        source[j] = source[i];
        queue[tail++] = j;
        if (pixels[4 * j + 3] === 0) pixels.copy(pixels, 4 * j, 4 * source[i], 4 * source[i] + 3);
      }
    }
  }
}

/** The PNG with alpha bled under its transparent pixels; other PNGs come back unchanged. */
export function alphaBleedPng(png) {
  const chunks = readChunks(png);
  const ihdr = chunks.find((c) => c.type === "IHDR").data;
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const [depth, colourType, , , interlace] = ihdr.subarray(8, 13);
  if (depth !== 8 || colourType !== 6 || interlace !== 0) return png;
  const pixels = unfilter(
    inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data))),
    width,
    height,
    4,
  );
  bleed(pixels, width, height);
  const kept = chunks.filter((c) => !["IHDR", "IDAT", "IEND"].includes(c.type));
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", ihdr),
    ...kept.map((c) => chunk(c.type, c.data)),
    chunk("IDAT", deflateSync(filter(pixels, width, height, 4), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

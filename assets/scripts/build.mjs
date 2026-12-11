#!/usr/bin/env node
/**
 * Builds assets/logo/ from the product icon and the site header's lockup.
 *
 *   node assets/scripts/build.mjs --font <path to Inter-SemiBold.ttf>
 *
 * The icon is packages/landing/public/penguin-logo.svg, copied byte for byte; the monochrome
 * icons keep its shapes and flatten every colour into one ink, with the white tile left out. The
 * lockup is laid out the way the public site's header lays out its brand link (see
 * packages/ui/src/components/site/site-header.tsx and .site-ui-brand in packages/ui/src/site.css):
 * a 28 px icon, an 8 px gap, then the name at 15 px, weight 600, letter-spacing -0.025em. Headless
 * Chromium sets the name in the given font so the glyph positions (advances, kerning, tracking) and
 * the baseline are the browser's own; the glyph outlines are then read from the font file and
 * written as one <path>, so no SVG depends on a font. Every SVG is rasterised to transparent PNGs
 * at a few sizes by the same Chromium, with the edge colour bled under their transparent pixels
 * (png-alpha-bleed.mjs), plus the README's preview images in assets/previews/.
 *
 * Playwright comes from packages/web's devDependencies; run `pnpm install` first.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { alphaBleedPng } from "./png-alpha-bleed.mjs";

const kit = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(kit, "..");
const out = join(kit, "logo");
const ICON_SOURCE = join(repo, "packages/landing/public/penguin-logo.svg");

// The site header's brand link, in CSS pixels, drawn here at SCALE times that size.
const HEADER = { icon: 28, gap: 8, fontSize: 15, weight: 600, tracking: -0.025, lineHeight: 1.5 };
const SCALE = 10;

const INK = {
  // The deep navy stop of the icon's own swoosh gradient, so the name shares the mark's palette
  // (the site's near-black --site-ink read as plain black beside the icon).
  onLight: "#0b2963",
  onDark: "#f0f0f0", // --site-ink in the dark theme
  dark: "#0b2963", // one-colour dark: the same navy as the name on light backgrounds
  white: "#ffffff",
};
const ICON_PNG_HEIGHTS = [256, 512, 1024];
const LOGO_PNG_WIDTHS = [600, 1200, 2400];

// The README's preview images: each file on the background it is made for, the site's canvases.
const previews = join(kit, "previews");
const PREVIEW_LIGHT = "#ffffff";
const PREVIEW_DARK = "#141414";
const PREVIEWS = [
  ["penguinharness-logo-on-light.svg", PREVIEW_LIGHT],
  ["penguinharness-logo-mono-dark.svg", PREVIEW_LIGHT],
  ["penguinharness-icon.svg", PREVIEW_LIGHT],
  ["penguinharness-icon-mono-dark.svg", PREVIEW_LIGHT],
  ["penguinharness-logo-on-dark.svg", PREVIEW_DARK],
  ["penguinharness-logo-mono-white.svg", PREVIEW_DARK],
  ["penguinharness-icon.svg", PREVIEW_DARK],
  ["penguinharness-icon-mono-white.svg", PREVIEW_DARK],
];

function parseArgs(argv) {
  const at = argv.indexOf("--font");
  if (at < 0 || !argv[at + 1]) {
    console.error("usage: node assets/scripts/build.mjs --font <Inter-SemiBold.ttf>");
    process.exit(2);
  }
  return { font: resolve(argv[at + 1]) };
}

// --- TrueType reading: just enough of cmap, loca and glyf to get one glyph's contours ---------

function parseFont(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tables = {};
  for (let i = 0; i < dv.getUint16(4); i++) {
    const p = 12 + 16 * i;
    tables[String.fromCharCode(...buf.subarray(p, p + 4))] = dv.getUint32(p + 8);
  }
  const table = (tag) => {
    if (tables[tag] === undefined) {
      throw new Error(`the font has no ${tag} table; a TrueType-outline .ttf is required`);
    }
    return tables[tag];
  };
  const head = table("head");
  const unitsPerEm = dv.getUint16(head + 18);
  const longLoca = dv.getInt16(head + 50) === 1;
  const loca = table("loca");
  const glyf = table("glyf");
  const glyphStart = (id) =>
    glyf + (longLoca ? dv.getUint32(loca + 4 * id) : dv.getUint16(loca + 2 * id) * 2);

  const cmap = table("cmap");
  let segments = -1;
  for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
    const platform = dv.getUint16(cmap + 4 + 8 * i);
    const encoding = dv.getUint16(cmap + 6 + 8 * i);
    const sub = cmap + dv.getUint32(cmap + 8 + 8 * i);
    if ((platform === 0 || (platform === 3 && encoding === 1)) && dv.getUint16(sub) === 4) {
      segments = sub;
      break;
    }
  }
  if (segments < 0) throw new Error("the font has no format-4 Unicode cmap");

  const glyphId = (code) => {
    const segX2 = dv.getUint16(segments + 6);
    const ends = segments + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let i = 0; i < segX2; i += 2) {
      if (code > dv.getUint16(ends + i)) continue;
      const start = dv.getUint16(starts + i);
      if (code < start) return 0;
      const delta = dv.getUint16(deltas + i);
      const rangeOffset = dv.getUint16(ranges + i);
      if (rangeOffset === 0) return (code + delta) & 0xffff;
      const id = dv.getUint16(ranges + i + rangeOffset + 2 * (code - start));
      return id === 0 ? 0 : (id + delta) & 0xffff;
    }
    return 0;
  };

  // m = [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const compose = (m, l) => [
    m[0] * l[0] + m[2] * l[1],
    m[1] * l[0] + m[3] * l[1],
    m[0] * l[2] + m[2] * l[3],
    m[1] * l[2] + m[3] * l[3],
    m[0] * l[4] + m[2] * l[5] + m[4],
    m[1] * l[4] + m[3] * l[5] + m[5],
  ];

  const contours = (id, m = [1, 0, 0, 1, 0, 0]) => {
    const start = glyphStart(id);
    if (glyphStart(id + 1) === start) return [];
    const count = dv.getInt16(start);
    let p = start + 10;
    if (count < 0) {
      const result = [];
      for (let more = true; more;) {
        const flags = dv.getUint16(p);
        const child = dv.getUint16(p + 2);
        p += 4;
        let dx;
        let dy;
        if (flags & 0x1) {
          dx = dv.getInt16(p);
          dy = dv.getInt16(p + 2);
          p += 4;
        } else {
          dx = dv.getInt8(p);
          dy = dv.getInt8(p + 1);
          p += 2;
        }
        if (!(flags & 0x2)) throw new Error("point-matched composite glyphs are not supported");
        const f2dot14 = (o) => dv.getInt16(o) / 16384;
        let local = [1, 0, 0, 1, dx, dy];
        if (flags & 0x8) {
          local = [f2dot14(p), 0, 0, f2dot14(p), dx, dy];
          p += 2;
        } else if (flags & 0x40) {
          local = [f2dot14(p), 0, 0, f2dot14(p + 2), dx, dy];
          p += 4;
        } else if (flags & 0x80) {
          local = [f2dot14(p), f2dot14(p + 2), f2dot14(p + 4), f2dot14(p + 6), dx, dy];
          p += 8;
        }
        result.push(...contours(child, compose(m, local)));
        more = (flags & 0x20) !== 0;
      }
      return result;
    }
    const ends = [];
    for (let i = 0; i < count; i++, p += 2) ends.push(dv.getUint16(p));
    const total = ends[count - 1] + 1;
    p += 2 + dv.getUint16(p);
    const flags = [];
    while (flags.length < total) {
      const flag = buf[p++];
      flags.push(flag);
      if (flag & 0x8) for (let r = buf[p++]; r > 0; r--) flags.push(flag);
    }
    const coords = (shortBit, sameBit) => {
      const values = [];
      let v = 0;
      for (const flag of flags.slice(0, total)) {
        if (flag & shortBit) {
          const d = buf[p++];
          v += flag & sameBit ? d : -d;
        } else if (!(flag & sameBit)) {
          v += dv.getInt16(p);
          p += 2;
        }
        values.push(v);
      }
      return values;
    };
    const xs = coords(0x2, 0x10);
    const ys = coords(0x4, 0x20);
    const result = [];
    let first = 0;
    for (const end of ends) {
      const points = [];
      for (let k = first; k <= end; k++) {
        const [x, y] = apply(m, xs[k], ys[k]);
        points.push({ x, y, on: (flags[k] & 0x1) === 1 });
      }
      result.push(points);
      first = end + 1;
    }
    return result;
  };

  return { unitsPerEm, glyphId, contours, name: fontName(buf, dv, tables.name) };
}

function fontName(buf, dv, name) {
  if (name === undefined) return {};
  const found = {};
  const strings = name + dv.getUint16(name + 4);
  for (let i = 0; i < dv.getUint16(name + 2); i++) {
    const r = name + 6 + 12 * i;
    const [platform, , , id, length, offset] = [0, 2, 4, 6, 8, 10].map((o) => dv.getUint16(r + o));
    if (platform !== 3 || (id !== 4 && id !== 5) || found[id]) continue;
    let text = "";
    for (let k = 0; k < length; k += 2)
      text += String.fromCharCode(dv.getUint16(strings + offset + k));
    found[id] = text;
  }
  return { fullName: found[4], version: found[5] };
}

// --- SVG path writing ------------------------------------------------------------------------

const num = (v) => String(Math.round(v * 100) / 100);

/** One TrueType contour (quadratic, implied on-curve midpoints) as an SVG subpath. */
function contourPath(points, place) {
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
  const firstOn = points.findIndex((pt) => pt.on);
  const seq =
    firstOn < 0
      ? [mid(points[points.length - 1], points[0]), ...points]
      : [...points.slice(firstOn), ...points.slice(0, firstOn)];
  const xy = (pt) => place(pt.x, pt.y).map(num).join(" ");
  let d = `M${xy(seq[0])}`;
  let control = null;
  for (let k = 1; k <= seq.length; k++) {
    const pt = seq[k % seq.length];
    if (pt.on) {
      if (control) d += `Q${xy(control)} ${xy(pt)}`;
      else if (k < seq.length) d += `L${xy(pt)}`;
      control = null;
    } else {
      if (control) d += `Q${xy(control)} ${xy(mid(control, pt))}`;
      control = pt;
    }
  }
  return `${d}Z`;
}

// --- layout in Chromium ----------------------------------------------------------------------

async function measureLockup(page, fontBase64, text) {
  const s = SCALE;
  await page.setContent(`<!doctype html><html><head><style>
@font-face { font-family: "MediaKitWordmark"; src: url(data:font/ttf;base64,${fontBase64}) format("truetype"); font-weight: ${HEADER.weight}; }
html, body { margin: 0; }
.brand { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: ${HEADER.gap * s}px;
  font-family: "MediaKitWordmark"; font-size: ${16 * s}px; line-height: ${HEADER.lineHeight}; }
.icon { display: block; width: ${HEADER.icon * s}px; height: ${HEADER.icon * s}px; }
.name { font-size: ${HEADER.fontSize * s}px; font-weight: ${HEADER.weight}; letter-spacing: ${HEADER.tracking}em; white-space: nowrap; }
.baseline { display: inline-block; width: 0; height: 0; }
</style></head><body><div class="brand"><div class="icon"></div><span class="name">${text}<span class="baseline"></span></span></div></body></html>`);
  return page.evaluate(
    async (fontSpec) => {
      await document.fonts.load(fontSpec);
      if (!document.fonts.check(fontSpec)) throw new Error("the wordmark font did not load");
      const icon = document.querySelector(".icon").getBoundingClientRect();
      const name = document.querySelector(".name");
      const node = name.firstChild;
      const range = document.createRange();
      const pens = [];
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        pens.push(range.getBoundingClientRect().left);
      }
      const baseline = document.querySelector(".baseline").getBoundingClientRect().top;
      return { icon: { x: icon.left, y: icon.top, size: icon.width }, pens, baseline };
    },
    `${HEADER.weight} ${HEADER.fontSize * s}px "MediaKitWordmark"`,
  );
}

// --- SVG documents ---------------------------------------------------------------------------

function readIcon() {
  const svg = readFileSync(ICON_SOURCE, "utf8").trim();
  const viewBox = /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);
  const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  const clip = /<clipPath id="rounded">.*?<\/clipPath>/.exec(inner)[0];
  const shapes = [...inner.matchAll(/<path fill="([^"]+)" d="([^"]+)"\/>/g)]
    .filter(([, fill]) => fill.toLowerCase() !== "#fefefe")
    .map(([, , d]) => `<path d="${d}"/>`);
  return { svg, viewBox, inner, clip, shapes };
}

const XMLNS = 'xmlns="http://www.w3.org/2000/svg"';

/** The icon's shapes in one ink, without the white tile: the same footprint as the colour icon. */
function monoIconBody(icon, ink) {
  return `<defs>${icon.clip}</defs><g clip-path="url(#rounded)" fill="${ink}">${icon.shapes.join("")}</g>`;
}

function monoIconSvg(icon, ink) {
  return `<svg ${XMLNS} viewBox="${icon.viewBox.join(" ")}">${monoIconBody(icon, ink)}</svg>\n`;
}

function lockupSvg(icon, layout, { iconBody, ink, xlink }) {
  const [vx, vy, vw] = icon.viewBox;
  const k = layout.icon.size / vw;
  const place = `translate(${num(layout.icon.x)} ${num(layout.icon.y)}) scale(${k}) translate(${-vx} ${-vy})`;
  const ns = xlink ? `${XMLNS} xmlns:xlink="http://www.w3.org/1999/xlink"` : XMLNS;
  return `<svg ${ns} viewBox="0 0 ${num(layout.width)} ${num(layout.height)}"><g transform="${place}">${iconBody}</g><path fill="${ink}" d="${layout.wordmark}"/></svg>\n`;
}

// --- main ------------------------------------------------------------------------------------

async function main() {
  const { font: fontPath } = parseArgs(process.argv.slice(2));
  const fontBytes = readFileSync(fontPath);
  const font = parseFont(new Uint8Array(fontBytes));
  const icon = readIcon();
  const text = "PenguinHarness";

  const requireFromWeb = createRequire(join(repo, "packages/web/package.json"));
  const { chromium } = requireFromWeb("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 2400, height: 600 } });
    const measured = await measureLockup(page, fontBytes.toString("base64"), text);

    // Wordmark outlines at the browser's pen positions; the lockup's box runs from the icon's
    // top-left corner to the icon's bottom and the last glyph's rightmost outline point.
    const k = (HEADER.fontSize * SCALE) / font.unitsPerEm;
    let right = measured.icon.x + measured.icon.size;
    const subpaths = [];
    [...text].forEach((char, i) => {
      const pen = measured.pens[i] - measured.icon.x;
      const base = measured.baseline - measured.icon.y;
      const place = (x, y) => {
        right = Math.max(right, measured.icon.x + pen + x * k);
        return [pen + x * k, base - y * k];
      };
      for (const contour of font.contours(font.glyphId(char.codePointAt(0)))) {
        subpaths.push(contourPath(contour, place));
      }
    });
    const layout = {
      icon: { x: 0, y: 0, size: measured.icon.size },
      width: Math.ceil((right - measured.icon.x) * 100) / 100,
      height: measured.icon.size,
      wordmark: subpaths.join(""),
    };

    const files = {
      "penguinharness-icon.svg": `${icon.svg}\n`,
      "penguinharness-icon-mono-dark.svg": monoIconSvg(icon, INK.dark),
      "penguinharness-icon-mono-white.svg": monoIconSvg(icon, INK.white),
      "penguinharness-logo-on-light.svg": lockupSvg(icon, layout, {
        iconBody: icon.inner,
        ink: INK.onLight,
        xlink: true,
      }),
      "penguinharness-logo-on-dark.svg": lockupSvg(icon, layout, {
        iconBody: icon.inner,
        ink: INK.onDark,
        xlink: true,
      }),
      "penguinharness-logo-mono-dark.svg": lockupSvg(icon, layout, {
        iconBody: monoIconBody(icon, INK.dark),
        ink: INK.dark,
      }),
      "penguinharness-logo-mono-white.svg": lockupSvg(icon, layout, {
        iconBody: monoIconBody(icon, INK.white),
        ink: INK.white,
      }),
    };
    mkdirSync(out, { recursive: true });
    for (const [file, svg] of Object.entries(files)) writeFileSync(join(out, file), svg);

    for (const [file, svg] of Object.entries(files)) {
      const isIcon = file.includes("-icon");
      const sizes = isIcon
        ? ICON_PNG_HEIGHTS.map((h) => ({ w: h, h, suffix: `${h}` }))
        : LOGO_PNG_WIDTHS.map((w) => ({
            w,
            h: Math.round((w * layout.height) / layout.width),
            suffix: `${w}w`,
          }));
      for (const { w, h, suffix } of sizes) {
        await page.setViewportSize({ width: w, height: h });
        const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
        await page.setContent(
          `<!doctype html><html><body style="margin:0;background:transparent"><img src="${src}" style="display:block;width:${w}px;height:${h}px"></body></html>`,
        );
        await page.evaluate(() => document.images[0].decode());
        const png = await page.screenshot({
          omitBackground: true,
          clip: { x: 0, y: 0, width: w, height: h },
        });
        writeFileSync(join(out, file.replace(/\.svg$/, `-${suffix}.png`)), alphaBleedPng(png));
      }
    }

    // README previews: each file on the background it is made for (white-on-transparent art would
    // vanish on GitHub's light page otherwise), at 2x for sharp display.
    const previewPage = await browser.newPage({ deviceScaleFactor: 2 });
    for (const [file, background] of PREVIEWS) {
      const isIcon = file.includes("-icon");
      const h = isIcon ? 64 : 48;
      const w = isIcon ? h : Math.round((h * layout.width) / layout.height);
      const pad = 24;
      await previewPage.setViewportSize({ width: w + 2 * pad, height: h + 2 * pad });
      const src = `data:image/svg+xml;base64,${Buffer.from(files[file]).toString("base64")}`;
      await previewPage.setContent(
        `<!doctype html><html><body style="margin:0;padding:${pad}px;background:${background}"><img src="${src}" style="display:block;width:${w}px;height:${h}px"></body></html>`,
      );
      await previewPage.evaluate(() => document.images[0].decode());
      const dir = join(previews, background === PREVIEW_DARK ? "dark" : "light");
      mkdirSync(dir, { recursive: true });
      await previewPage.screenshot({ path: join(dir, file.replace(/\.svg$/, ".png")) });
    }

    console.log(`font: ${font.name.fullName ?? "?"} (${font.name.version ?? "?"})`);
    console.log(`lockup viewBox: 0 0 ${num(layout.width)} ${num(layout.height)}`);
    console.log(`wrote ${Object.keys(files).length} SVGs and their PNGs to ${out}`);
  } finally {
    await browser.close();
  }
}

await main();

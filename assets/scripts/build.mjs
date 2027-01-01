#!/usr/bin/env node
/**
 * Builds assets/logo/ from the product icon and two fonts.
 *
 *   node assets/scripts/build.mjs --name-font <AleoBrand.ttf> --line-font <Roboto-Medium.ttf>
 *
 * The icon is packages/landing/public/penguin-logo.svg, copied byte for byte, and every lockup
 * embeds it with its colours unchanged. On light backgrounds the icon's white tile (#fefefe) is
 * left out, so the background shows through; on dark backgrounds the tile stays, because the
 * penguin's dark body needs it. Only the ink of the text differs per background. Two lockups:
 *
 * - The logo (HEADER): the icon, then the name, laid out the way the public sites' header lays out
 *   its brand link (packages/ui/src/components/site/site-header.tsx and .site-ui-brand in
 *   packages/ui/src/site.css).
 * - The full logo (FULL): the icon standing taller than the name; on its right the name, a thin
 *   rule as wide as the name, and the line of small text, which starts with the name.
 *
 * The name is set in the brand face, Aleo Regular with a thin round-joined stroke merged into its
 * outlines (packages/ui/scripts/build-aleo-brand.py --ttf), the line in Roboto Medium;
 * assets/README.md says where both come from and how to make them. Headless Chromium sets the text
 * so the glyph positions (advances, kerning) are the browser's own; the glyph outlines are then
 * read from the font file and written as one <path>, so no SVG depends on a font. Every SVG is
 * rasterised to transparent PNGs at a few sizes by the same Chromium, with the edge colour bled
 * under their transparent pixels (png-alpha-bleed.mjs), plus the README's preview images in
 * assets/previews/.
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

const NAME = "PenguinHarness";
const LINE = "Open RSI Harness for Everyone";

// The site header's brand link, in CSS pixels, drawn here at `scale` times that size.
const HEADER = { icon: 28, gap: 8, fontSize: 16, tracking: 0.02, scale: 10 };

// The full logo, in units of the name's cap height, which is drawn CAP units tall.
const CAP = 100;
const FULL = {
  tracking: 0.025, // of the name, in em
  // The penguin and its swooshes (their ink, on light) or the tile (on dark): one height, so both
  // files are equally tall and set the text at the same size and place.
  mark: 2.7,
  // How far the mark stands above the capitals of the name.
  above: 0.4,
  gap: 0.55,
  // From the foot of the name's capitals to the top of the rule; the rule's thickness; from the rule to the
  // top of the line's capitals.
  rule: 0.44,
  ruleThickness: 0.055,
  line: 0.2,
  // The line's font size, in cap heights of the name, and its tracking in em. It starts with the name.
  lineSize: 0.5,
  lineTracking: 0.04,
};

const INK = {
  // The deep navy stop of the icon's own swoosh gradient, so the name shares the mark's palette
  // (the site's near-black --site-ink read as plain black beside the icon). The rule takes the
  // swooshes' blue.
  onLight: { text: "#0b2963", rule: "#015dfc" },
  onDark: { text: "#f0f0f0", rule: "#5b94fd" }, // --site-ink in the dark theme
};
const ICON_PNG_HEIGHTS = [256, 512, 1024];
const LOGO_PNG_WIDTHS = [600, 1200, 2400];

// The boards of the two logos the repository's README shows, in GitHub's page colours.
const BOARD = { pad: 30, radius: 24, light: "#ffffff", dark: "#0d1117" };

// The README's preview images: each file on the background it is made for, the site's canvases.
const previews = join(kit, "previews");
const PREVIEW_LIGHT = "#ffffff";
const PREVIEW_DARK = "#141414";
const PREVIEWS = [
  ["penguinharness-logo-full-on-light.svg", PREVIEW_LIGHT, 96],
  ["penguinharness-logo-on-light.svg", PREVIEW_LIGHT, 48],
  ["penguinharness-icon-on-light.svg", PREVIEW_LIGHT, 64],
  ["penguinharness-logo-full-on-dark.svg", PREVIEW_DARK, 96],
  ["penguinharness-logo-on-dark.svg", PREVIEW_DARK, 48],
  ["penguinharness-icon.svg", PREVIEW_DARK, 64],
];

function parseArgs(argv) {
  const value = (flag) => {
    const at = argv.indexOf(flag);
    if (at < 0 || !argv[at + 1]) {
      console.error(
        "usage: node assets/scripts/build.mjs --name-font <AleoBrand.ttf> --line-font <Roboto-Medium.ttf>",
      );
      process.exit(2);
    }
    return resolve(argv[at + 1]);
  };
  return { nameFont: value("--name-font"), lineFont: value("--line-font") };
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

// --- text as outlines ------------------------------------------------------------------------

function loadFont(path) {
  const bytes = readFileSync(path);
  return { ...parseFont(new Uint8Array(bytes)), base64: bytes.toString("base64") };
}

/** Chromium's pen position of every character of `text`, in em, with kerning and no tracking. */
async function measurePens(page, font, text) {
  const size = 1000;
  await page.setContent(`<!doctype html><html><head><style>
@font-face { font-family: "LogoText"; src: url(data:font/ttf;base64,${font.base64}) format("truetype"); }
html, body { margin: 0; }
#text { position: absolute; left: 0; top: 0; font: ${size}px "LogoText"; white-space: nowrap; }
</style></head><body><span id="text">${text}</span></body></html>`);
  const pens = await page.evaluate(async (spec) => {
    await document.fonts.load(spec);
    if (!document.fonts.check(spec)) throw new Error("the logo font did not load");
    const node = document.getElementById("text").firstChild;
    const range = document.createRange();
    return Array.from({ length: node.length }, (_, i) => {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      return range.getBoundingClientRect().left;
    });
  }, `${size}px "LogoText"`);
  return pens.map((pen) => pen / size);
}

/** Calls `visit(contour, at)` for every outline of the text; `at` maps font units to em, y up. */
function eachContour({ font, text, pens }, tracking, visit) {
  [...text].forEach((char, i) => {
    const at = (x, y) => [pens[i] + tracking * i + x / font.unitsPerEm, y / font.unitsPerEm];
    for (const contour of font.contours(font.glyphId(char.codePointAt(0)))) visit(contour, at);
  });
}

/** The box of the text's outline points in em, y up. */
function inkBox(run, tracking) {
  const box = { left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity };
  eachContour(run, tracking, (contour, at) => {
    for (const point of contour) {
      const [x, y] = at(point.x, point.y);
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.max(box.top, y);
      box.bottom = Math.min(box.bottom, y);
    }
  });
  return box;
}

/** The text as one path, its first pen position at (x, baseline). */
function textPath(run, { x, baseline, size, tracking }) {
  let d = "";
  eachContour(run, tracking, (contour, at) => {
    d += contourPath(contour, (px, py) => {
      const [ex, ey] = at(px, py);
      return [x + ex * size, baseline - ey * size];
    });
  });
  return d;
}

/** The box of a capital H in em: the name's stroke puts its foot a little below the baseline. */
const capitalBox = (font) => inkBox({ font, text: "H", pens: [0] }, 0);

// --- layouts ---------------------------------------------------------------------------------

/**
 * The logo: the icon's whole square, then the name with its capitals centred on it, as the
 * header shows it (the face's vertical metrics put them in the middle of the line).
 */
function headerLayout(name) {
  const { icon, gap, fontSize, tracking, scale } = HEADER;
  const size = fontSize * scale;
  const capital = capitalBox(name.font);
  const place = {
    x: (icon + gap) * scale,
    baseline: ((icon + (capital.top + capital.bottom) * fontSize) / 2) * scale,
    size,
    tracking,
  };
  return {
    icon: { x: 0, y: 0, size: icon * scale },
    width: place.x + inkBox(name, tracking).right * size,
    height: icon * scale,
    text: textPath(name, place),
  };
}

/** The full logo. `mark` is the part of the icon that shows, in fractions of the icon's square. */
function fullLayout(name, line, mark) {
  const capital = capitalBox(name.font);
  const size = CAP / (capital.top - capital.bottom);
  const box = inkBox(name, FULL.tracking);
  const width = (box.right - box.left) * size;

  const height = FULL.mark * CAP;
  const iconSize = height / (mark.bottom - mark.top);
  const left = (mark.right - mark.left) * iconSize + FULL.gap * CAP;
  const foot = (FULL.above + 1) * CAP;

  const lineSize = FULL.lineSize * CAP;
  const bare = inkBox(line, 0);
  const rule = { x: left, y: foot + FULL.rule * CAP, width, height: FULL.ruleThickness * CAP };
  const lineBaseline =
    rule.y + rule.height + FULL.line * CAP + capitalBox(line.font).top * lineSize;
  return {
    icon: { x: -mark.left * iconSize, y: -mark.top * iconSize, size: iconSize },
    width: left + width,
    height,
    rule,
    text:
      textPath(name, {
        x: left - box.left * size,
        baseline: foot + capital.bottom * size,
        size,
        tracking: FULL.tracking,
      }) +
      textPath(line, {
        x: left - bare.left * lineSize,
        baseline: lineBaseline,
        size: lineSize,
        tracking: FULL.lineTracking,
      }),
  };
}

// --- SVG documents ---------------------------------------------------------------------------

function readIcon() {
  const svg = readFileSync(ICON_SOURCE, "utf8").trim();
  const viewBox = /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);
  const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  // The same icon without its white tile, every other shape and colour as shipped.
  const tile = /<path fill="#fefefe" d="[^"]*"\/>/i;
  if (!tile.test(svg)) throw new Error("penguin-logo.svg: white tile path not found");
  return {
    svg,
    viewBox,
    inner,
    untiled: { svg: svg.replace(tile, ""), inner: inner.replace(tile, "") },
  };
}

const dataUrl = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

/** The box of the pixels an SVG paints, in fractions of its square. */
async function paintedBox(page, svg) {
  return page.evaluate(async (src) => {
    const size = 2000;
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    const box = { left: size, top: size, right: 0, bottom: 0 };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (data[4 * (y * size + x) + 3] < 128) continue;
        box.left = Math.min(box.left, x);
        box.top = Math.min(box.top, y);
        box.right = Math.max(box.right, x + 1);
        box.bottom = Math.max(box.bottom, y + 1);
      }
    }
    return Object.fromEntries(Object.entries(box).map(([side, at]) => [side, at / size]));
  }, dataUrl(svg));
}

const XMLNS = 'xmlns="http://www.w3.org/2000/svg"';

/** A lockup: the colour icon (`body` is its tiled or untiled markup), then the text in `ink`. */
function lockupSvg(icon, layout, body, ink) {
  const [vx, vy, vw] = icon.viewBox;
  const k = layout.icon.size / vw;
  const place = `translate(${num(layout.icon.x)} ${num(layout.icon.y)}) scale(${k}) translate(${-vx} ${-vy})`;
  const ns = `${XMLNS} xmlns:xlink="http://www.w3.org/1999/xlink"`;
  const { rule } = layout;
  const ruled = rule
    ? `<rect fill="${ink.rule}" x="${num(rule.x)}" y="${num(rule.y)}" width="${num(rule.width)}" height="${num(rule.height)}"/>`
    : "";
  return `<svg ${ns} viewBox="0 0 ${num(layout.width)} ${num(layout.height)}"><g transform="${place}">${body}</g><path fill="${ink.text}" d="${layout.text}"/>${ruled}</svg>\n`;
}

/**
 * The README's copy of the full logo, on a board of the page's own colour. A reader's system can be
 * dark while the page that shows the README is light, or the other way round; the picture then
 * follows the system, and its text would vanish on the page without the board.
 */
function boardedSvg(svg, { width, height }, colour) {
  const box = `${-BOARD.pad} ${-BOARD.pad} ${num(width + 2 * BOARD.pad)} ${num(height + 2 * BOARD.pad)}`;
  const [x, y, w, h] = box.split(" ");
  return svg
    .replace(/viewBox="[^"]*"/, `viewBox="${box}"`)
    .replace(
      /^<svg[^>]*>/,
      (open) =>
        `${open}<rect fill="${colour}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${BOARD.radius}"/>`,
    );
}

// --- main ------------------------------------------------------------------------------------

async function main() {
  const { nameFont, lineFont } = parseArgs(process.argv.slice(2));
  const fonts = { name: loadFont(nameFont), line: loadFont(lineFont) };
  const icon = readIcon();

  const requireFromWeb = createRequire(join(repo, "packages/web/package.json"));
  const { chromium } = requireFromWeb("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 2400, height: 600 } });
    const run = async (font, text) => ({ font, text, pens: await measurePens(page, font, text) });
    const name = await run(fonts.name, NAME);
    const line = await run(fonts.line, LINE);
    const header = headerLayout(name);
    const full = fullLayout(name, line, await paintedBox(page, icon.untiled.svg));
    const fullTiled = fullLayout(name, line, { left: 0, top: 0, right: 1, bottom: 1 });

    // Each file's markup, and the PNG sizes it is rasterised to.
    const square = ICON_PNG_HEIGHTS.map((h) => ({ w: h, h, suffix: `${h}` }));
    const wide = ({ width, height }) =>
      LOGO_PNG_WIDTHS.map((w) => ({ w, h: Math.round((w * height) / width), suffix: `${w}w` }));
    const { untiled } = icon;
    const lockup = (layout, body, ink) => ({
      svg: lockupSvg(icon, layout, body, ink),
      sizes: wide(layout),
      aspect: layout.width / layout.height,
    });
    const files = {
      "penguinharness-icon.svg": { svg: `${icon.svg}\n`, sizes: square, aspect: 1 },
      "penguinharness-icon-on-light.svg": { svg: `${untiled.svg}\n`, sizes: square, aspect: 1 },
      "penguinharness-logo-on-light.svg": lockup(header, untiled.inner, INK.onLight),
      "penguinharness-logo-on-dark.svg": lockup(header, icon.inner, INK.onDark),
      "penguinharness-logo-full-on-light.svg": lockup(full, untiled.inner, INK.onLight),
      "penguinharness-logo-full-on-dark.svg": lockup(fullTiled, icon.inner, INK.onDark),
    };
    mkdirSync(out, { recursive: true });
    for (const [file, { svg, sizes }] of Object.entries(files)) {
      writeFileSync(join(out, file), svg);
      for (const { w, h, suffix } of sizes) {
        await page.setViewportSize({ width: w, height: h });
        await page.setContent(
          `<!doctype html><html><body style="margin:0;background:transparent"><img src="${dataUrl(svg)}" style="display:block;width:${w}px;height:${h}px"></body></html>`,
        );
        await page.evaluate(() => document.images[0].decode());
        const png = await page.screenshot({
          omitBackground: true,
          clip: { x: 0, y: 0, width: w, height: h },
        });
        writeFileSync(join(out, file.replace(/\.svg$/, `-${suffix}.png`)), alphaBleedPng(png));
      }
    }

    const readme = join(kit, "readme");
    for (const [theme, layout, side] of [
      ["light", full, "on-light"],
      ["dark", fullTiled, "on-dark"],
    ]) {
      const { svg } = files[`penguinharness-logo-full-${side}.svg`];
      writeFileSync(join(readme, `logo-${theme}.svg`), boardedSvg(svg, layout, BOARD[theme]));
    }

    // README previews: each file on the background it is made for (white-on-transparent art would
    // vanish on GitHub's light page otherwise), at 2x for sharp display.
    const previewPage = await browser.newPage({ deviceScaleFactor: 2 });
    for (const [file, background, h] of PREVIEWS) {
      const w = Math.round(h * files[file].aspect);
      const pad = 24;
      await previewPage.setViewportSize({ width: w + 2 * pad, height: h + 2 * pad });
      await previewPage.setContent(
        `<!doctype html><html><body style="margin:0;padding:${pad}px;background:${background}"><img src="${dataUrl(files[file].svg)}" style="display:block;width:${w}px;height:${h}px"></body></html>`,
      );
      await previewPage.evaluate(() => document.images[0].decode());
      const dir = join(previews, background === PREVIEW_DARK ? "dark" : "light");
      mkdirSync(dir, { recursive: true });
      await previewPage.screenshot({ path: join(dir, file.replace(/\.svg$/, ".png")) });
    }

    for (const font of Object.values(fonts)) {
      console.log(`font: ${font.name.fullName ?? "?"} (${font.name.version ?? "?"})`);
    }
    console.log(`logo: ${num(header.width)} x ${num(header.height)}`);
    console.log(`full logo: ${num(full.width)} x ${num(full.height)}`);
    console.log(`wrote ${Object.keys(files).length} SVGs and their PNGs to ${out}`);
  } finally {
    await browser.close();
  }
}

await main();

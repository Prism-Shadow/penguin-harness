#!/usr/bin/env node
/**
 * Generates the app icons' artwork as static SVG files (src/assets/app-icons/), the lazy assets
 * `AppIcon` draws with an <img>: the drawings never ship inside the kit's JavaScript.
 *
 * The source of every drawing is upstream main's one registry of crafted app icons
 * (packages/ui/src/components/icons/app-tile-icon/: `APP_ART` by app id, `PLUGIN_ART` by our
 * plugin's short name, `DEFAULT_APP_ART`, the fixed palette; `IDEA_ART`, the suggested schedules' and
 * AI examples' cards, is drawn beside them by the same rules), so a merge of upstream brings new and
 * redrawn icons here by re-running this script (`pnpm --filter @prismshadow/penguin-kit
 * gen:app-icons`; the kit's `test` fails while they are stale). Each drawing is written in main's
 * three forms (`AppIconFace`), its tile's name in the file name, so the kit can paint the tile while
 * the file loads:
 *
 *   <stem>.<tile>.svg        the tile from 28px up: the tile's fall of light, the artwork over its
 *                            middle four fifths, the object's soft shadow (drawn, never a live
 *                            blur: `shadow` below)
 *   <stem>.<tile>.flat.svg   the tile under 28px: the same drawing with no shadow
 *   <stem>.<tile>.disc.svg   the round mark: the artwork's `mark`, else its layers without the
 *                            `fine` ones, over 84% of the box, with no shadow
 *
 * A stem is an app id or a plugin's scoped package name (`/` is `--`: `models`,
 * `use-bento-slides--slides`, `@penguinharness--goal`), `idea--<name>` (the tile form only), or
 * `default`. The tiles' own
 * colours go to tokens.css (`--app-tile-<hue>`): the tile a drawing stands on while it loads, and
 * the tile a third party's monochrome mark wears.
 *
 *   node scripts/gen-app-icons.mjs           write the files
 *   node scripts/gen-app-icons.mjs --check   fail when they are stale
 */
import { build } from "esbuild";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const kitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const artDir = path.resolve(kitRoot, "../ui/src/components/icons/app-tile-icon");
const outDir = path.join(kitRoot, "src/assets/app-icons");
const check = process.argv.includes("--check");

const entry = `
export { APP_ART } from "./app-art-registry";
export { PLUGIN_ART } from "./app-art-plugins";
export { DEFAULT_APP_ART } from "./default-app-icon";
export { IDEA_ART } from "./app-art-ideas";
export { APP_TILES, APP_TILE_SHADOWS } from "./app-art-palette";
`;
const { outputFiles } = await build({
  stdin: { contents: entry, resolveDir: artDir, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "error",
});
const tmp = path.join(tmpdir(), `pk-app-art-${process.pid}.mjs`);
writeFileSync(tmp, outputFiles[0].text);
const art = await import(pathToFileURL(tmp).href);
rmSync(tmp);

const GRID = 48;
const num = (n) => String(Math.round(n * 1000) / 1000);

function gradient(id, paint) {
  if (paint.radial) {
    const [inner, outer] = paint.radial;
    return `<radialGradient id="${id}" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="${inner}"/><stop offset="1" stop-color="${outer}"/></radialGradient>`;
  }
  const [top, bottom] = paint;
  return `<linearGradient id="${id}" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;
}

/**
 * The object's soft shadow on its tile, drawn. Main's is a live filter (`feDropShadow`: down 1.1
 * units, a blur of 1.15, the tile's own shade), which the graphics process computes again each time
 * the icon is painted, as when the card behind it changes colour. This lays the same fall-off with
 * plain paths: the object's outline moved down 1.1 and stroked five times, each wider and fainter
 * (`half`: how far past the outline, `share`: how much of the shade's strength the strokes reach
 * there together, half of it at the outline itself), and once filled a little higher, for the
 * darker rim right under the object. Against main's blur it is off by about 2 of 255 where the
 * shadow falls. Only the outside shows, so finishing marks and veils cast none.
 */
const FALL = [
  { half: 2.163, share: 0.06 },
  { half: 1.442, share: 0.15 },
  { half: 0.947, share: 0.26 },
  { half: 0.538, share: 0.38 },
  { half: 0.174, share: 0.5 },
];
const RIM = { up: 0.491, share: 0.33 };
const ROUND = 'stroke-linecap="round" stroke-linejoin="round"';

function shadow(drawing, defs) {
  const [, r, g, b, strength] = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(
    art.APP_TILE_SHADOWS[drawing.tile],
  );
  const shade = `rgb(${r},${g},${b})`;
  // The object's outlines, by the width they are stroked with (0: a filled shape), so shapes of one
  // width cast one shadow where they meet.
  const outlines = new Map();
  for (const layer of drawing.layers) {
    if (layer.fine || (layer.opacity ?? 1) < 0.9) continue;
    const width = layer.stroke ?? 0;
    outlines.set(width, (outlines.get(width) ?? "") + layer.d);
  }
  const uses = (paint) =>
    [...outlines.keys()].map((width, i) => `<use href="#s${i}" ${paint(width)}/>`).join("");
  [...outlines.values()].forEach((d, i) => defs.push(`<path id="s${i}" d="${d}"/>`));
  let under = 0;
  const fall = FALL.map(({ half, share }) => {
    const reached = strength * share;
    const alpha = num((reached - under) / (1 - under));
    under = reached;
    return uses((width) => `stroke-width="${num(width + 2 * half)}" stroke-opacity="${alpha}"`);
  });
  const rim = num((strength * RIM.share) / (1 - 0.35 * strength));
  fall.push(
    uses((width) =>
      width === 0
        ? `y="-${RIM.up}" fill="${shade}" fill-opacity="${rim}" stroke="none"`
        : `y="-${RIM.up}" stroke-width="${width}" stroke-opacity="${rim}"`,
    ),
  );
  return `<g id="shadow" fill="none" stroke="${shade}" ${ROUND} transform="translate(0 1.1)">${fall.join("")}</g>`;
}

/** One drawing on its tile, as main's `AppArtSvg` paints it over `AppTileIcon`'s material. */
function svg(drawing, { compact, lift: liftable }) {
  const fraction = compact ? 0.84 : 0.8;
  const pad = (GRID / fraction - GRID) / 2;
  const span = GRID + 2 * pad;
  const layers = compact
    ? (drawing.mark ?? drawing.layers.filter((layer) => !layer.fine))
    : drawing.layers;
  const lift = liftable && drawing.flat !== true;
  const [top, bottom] = art.APP_TILES[drawing.tile];
  const defs = [gradient("t", [top, bottom])];
  const paths = layers.map((layer, i) => {
    let paint = layer.fill;
    if (typeof paint !== "string") {
      if (layer.stroke !== undefined) paint = paint.radial ? paint.radial[1] : paint[1];
      else {
        defs.push(gradient(`g${i}`, paint));
        paint = `url(#g${i})`;
      }
    }
    const opacity = layer.opacity === undefined ? "" : ` opacity="${layer.opacity}"`;
    return layer.stroke === undefined
      ? `<path d="${layer.d}" fill="${paint}"${opacity}/>`
      : `<path d="${layer.d}" fill="none" stroke="${paint}" stroke-width="${layer.stroke}" ${ROUND}${opacity}/>`;
  });
  const cast = lift ? shadow(drawing, defs) : "";
  const box = `${num(-pad)} ${num(-pad)} ${num(span)} ${num(span)}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><defs>${defs.join("")}</defs>` +
    `<rect x="${num(-pad)}" y="${num(-pad)}" width="${num(span)}" height="${num(span)}" fill="url(#t)"/>` +
    `${cast}${paths.join("")}</svg>\n`
  );
}

const files = new Map();
const add = (name, drawing) => {
  files.set(`${name}.${drawing.tile}.svg`, svg(drawing, { compact: false, lift: true }));
  files.set(`${name}.${drawing.tile}.flat.svg`, svg(drawing, { compact: false, lift: false }));
  files.set(`${name}.${drawing.tile}.disc.svg`, svg(drawing, { compact: true, lift: false }));
};
for (const [id, drawing] of art.APP_ART) add(id.replaceAll("/", "--"), drawing);
for (const [name, drawing] of art.PLUGIN_ART) add(`@penguinharness--${name}`, drawing);
add("default", art.DEFAULT_APP_ART);
// An idea is only ever a card's tile, so it has that form alone.
for (const [name, drawing] of art.IDEA_ART)
  files.set(`idea--${name}.${drawing.tile}.svg`, svg(drawing, { compact: false, lift: true }));

// The tiles' colours, as tokens the kit paints a tile with while its drawing loads.
const tokensPath = path.join(kitRoot, "src/styles/tokens.css");
const tokens = readFileSync(tokensPath, "utf8");
const BEGIN = "/* app-icons:tiles:begin (generated by scripts/gen-app-icons.mjs; do not edit) */";
const END = "/* app-icons:tiles:end */";
const block = [
  BEGIN,
  ":root {",
  ...Object.entries(art.APP_TILES).map(
    ([hue, [top, bottom]]) => `  --app-tile-${hue}: linear-gradient(${top}, ${bottom});`,
  ),
  "}",
  END,
].join("\n");
const tokensNext = tokens.replace(
  new RegExp(`${BEGIN.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[\\s\\S]*?${END.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`),
  block,
);
if (!tokensNext.includes(BEGIN)) throw new Error("tokens.css has no app-icons:tiles block");

let existing = [];
try {
  existing = readdirSync(outDir).filter((file) => file.endsWith(".svg"));
} catch {}
const stale = [
  ...[...files].filter(([file, text]) => {
    try {
      return readFileSync(path.join(outDir, file), "utf8") !== text;
    } catch {
      return true;
    }
  }).map(([file]) => file),
  ...existing.filter((file) => !files.has(file)),
];
if (tokensNext !== tokens) stale.push("tokens.css (app-icons:tiles)");
if (check) {
  if (stale.length > 0) {
    console.error(
      `gen-app-icons: ${stale.length} app icon file(s) are stale (${stale.slice(0, 5).join(", ")}…); run node scripts/gen-app-icons.mjs`,
    );
    process.exit(1);
  }
} else {
  mkdirSync(outDir, { recursive: true });
  for (const file of existing) if (!files.has(file)) rmSync(path.join(outDir, file));
  for (const [file, text] of files) writeFileSync(path.join(outDir, file), text);
  writeFileSync(tokensPath, tokensNext);
  const bytes = [...files.values()].reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  console.log(`gen-app-icons: ${files.size} files, ${bytes} bytes`);
}

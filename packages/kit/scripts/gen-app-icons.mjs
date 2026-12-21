#!/usr/bin/env node
/**
 * Generates the app icons' artwork as static SVG files (src/assets/app-icons/), the lazy assets
 * `AppIcon` draws with an <img>: the drawings never ship inside the kit's JavaScript.
 *
 * The source of every drawing is upstream main's one registry of crafted app icons
 * (packages/ui/src/components/icons/app-tile-icon/: `APP_ART` by app id, `PLUGIN_ART` by our
 * plugin's short name, `DEFAULT_APP_ART`, the fixed palette), so a merge of upstream brings new and
 * redrawn icons here by re-running this script (`pnpm --filter @prismshadow/penguin-kit
 * gen:app-icons`; the kit's `test` fails while they are stale). Each drawing is written in main's
 * three forms (`AppIconFace`), its tile's name in the file name, so the kit can paint the tile while
 * the file loads:
 *
 *   <stem>.<tile>.svg        the tile from 28px up: the tile's fall of light, the artwork over its
 *                            middle four fifths, the object's soft shadow
 *   <stem>.<tile>.flat.svg   the tile under 28px: the same drawing with no shadow
 *   <stem>.<tile>.disc.svg   the round mark: the artwork's `mark`, else its layers without the
 *                            `fine` ones, over 84% of the box, with no shadow
 *
 * A stem is an app id or a plugin's scoped package name (`/` is `--`: `models`,
 * `use-bento-slides--slides`, `@penguinharness--goal`), or `default`. The tiles' own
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
      : `<path d="${layer.d}" fill="none" stroke="${paint}" stroke-width="${layer.stroke}" stroke-linecap="round" stroke-linejoin="round"${opacity}/>`;
  });
  if (lift)
    defs.push(
      `<filter id="l" x="-25%" y="-25%" width="150%" height="160%"><feDropShadow dy="1.1" stdDeviation="1.15" flood-color="${art.APP_TILE_SHADOWS[drawing.tile]}"/></filter>`,
    );
  const box = `${num(-pad)} ${num(-pad)} ${num(span)} ${num(span)}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><defs>${defs.join("")}</defs>` +
    `<rect x="${num(-pad)}" y="${num(-pad)}" width="${num(span)}" height="${num(span)}" fill="url(#t)"/>` +
    `<g${lift ? ' filter="url(#l)"' : ""}>${paths.join("")}</g></svg>\n`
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

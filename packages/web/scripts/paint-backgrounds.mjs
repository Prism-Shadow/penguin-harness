/**
 * Paints the app's own background pictures into public/backgrounds: drawn here, from nothing but
 * this file, so they are ours to ship. Run it after changing a scene; it needs `rsvg-convert`
 * (librsvg) and `cwebp` on the PATH.
 *
 *   node packages/web/scripts/paint-backgrounds.mjs
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [W, H] = [2560, 1600];
/**
 * More sky above and more ground below a scene, up to a square: a window wider than it is high
 * crops only these, so what stands at the picture's side is never cut by the window's.
 */
const MORE = (W - H) / 2;

/** The same numbers every time: a scene painted again is the same file. */
function dice(seed) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
/** A land's edge at `y`, `rise` high, from here down to the picture's foot. */
function land(y, rise, seed, fill, waves = 5) {
  const next = dice(seed);
  const step = W / waves;
  let last = { x: 0, y: y + (next() - 0.5) * rise };
  let d = `M0 ${H + MORE} L0 ${last.y}`;
  for (let i = 1; i <= waves; i++) {
    const x = i * step;
    const to = y + (next() - 0.5) * 2 * rise;
    d += ` C${last.x + step / 2} ${last.y} ${x - step / 2} ${to} ${x} ${to}`;
    last = { x, y: to };
  }
  return `<path d="${d} L${W} ${H + MORE} Z" fill="${fill}"/>`;
}
const sky = (id, ...stops) =>
  `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${H}">${stops
    .map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`)
    .join(
      "",
    )}</linearGradient></defs><rect y="${-MORE}" width="${W}" height="${W}" fill="url(#${id})"/>`;
const stars = (count, seed, above, below) => {
  const next = dice(seed);
  return Array.from({ length: count }, () => {
    const r = 1.5 + next() * 3.5;
    return `<circle cx="${(next() * W).toFixed(0)}" cy="${(above + next() * (below - above)).toFixed(0)}" r="${r.toFixed(1)}" fill="#fff" opacity="${(0.35 + next() * 0.6).toFixed(2)}"/>`;
  }).join("");
};
/** A mountain with snow on its top. */
const peak = (x, y, w, h, rock, shade) =>
  `<path d="M${x - w} ${y + h} L${x} ${y} L${x + w} ${y + h} Z" fill="${rock}"/>` +
  `<path d="M${x} ${y} L${x + w} ${y + h} L${x + w * 0.12} ${y + h} L${x - w * 0.1} ${y + h * 0.45} Z" fill="${shade}"/>` +
  `<path d="M${x} ${y} L${x + w * 0.26} ${y + h * 0.26} L${x + w * 0.1} ${y + h * 0.21} L${x} ${y + h * 0.31} L${x - w * 0.12} ${y + h * 0.2} L${x - w * 0.25} ${y + h * 0.25} Z" fill="#fff"/>`;
const penguin = (x, y, s) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="74" rx="42" ry="7" fill="#9fc4d8"/>` +
  `<path d="M-22 72 h18 M6 72 h18" stroke="#f2a33c" stroke-width="9" stroke-linecap="round"/>` +
  `<path d="M0 -70 C28 -70 32 -44 32 -28 C44 6 40 70 0 70 C-40 70 -44 6 -32 -28 C-32 -44 -28 -70 0 -70 Z" fill="#22384c"/>` +
  `<path d="M0 -44 C16 -52 24 -40 20 -26 C32 8 26 60 0 60 C-26 60 -32 8 -20 -26 C-24 -40 -16 -52 0 -44 Z" fill="#fff"/>` +
  `<circle cx="-9" cy="-37" r="4" fill="#22384c"/><circle cx="9" cy="-37" r="4" fill="#22384c"/><path d="M-7 -28 L7 -28 L0 -18 Z" fill="#f2a33c"/></g>`;
const pine = (x, y, s, fill) =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -200 L46 -110 L26 -110 L66 -40 L40 -40 L86 40 L-86 40 L-40 -40 L-66 -40 L-26 -110 L-46 -110 Z M-10 38 h20 v40 h-20 Z" fill="${fill}"/>`;
const pines = (y, s, seed, fill, gap) => {
  const next = dice(seed);
  let out = "";
  for (let x = -40; x < W + 80; x += gap * (0.6 + next() * 0.8)) {
    out += pine(
      Math.round(x),
      Math.round(y + (next() - 0.5) * 60 * s),
      (s * (0.75 + next() * 0.5)).toFixed(2),
      fill,
    );
  }
  return out;
};

/**
 * What a scene is about stands at `x` 2250 to 2540: right of the conversation's column at the usual
 * window sizes, where neither the text nor the sidebar covers it, and outside what a phone shows.
 */
const SCENES = {
  ice:
    sky("s", [0, "#a9d8ec"], [0.7, "#e4f4f8"], [1, "#eef9fb"]) +
    `<circle cx="2400" cy="330" r="110" fill="#fff6d8"/>` +
    peak(560, 560, 560, 620, "#8fbdd3", "#7aabc4") +
    peak(1500, 480, 680, 700, "#86b6ce", "#719fba") +
    peak(2240, 660, 520, 520, "#98c4d8", "#82b1c9") +
    land(1080, 40, 11, "#c5e3ee", 4) +
    land(1200, 46, 23, "#dff1f6", 5) +
    land(1340, 40, 37, "#f7fcfd", 4) +
    penguin(2350, 1340, 1.25) +
    penguin(2462, 1368, 0.85),
  sail:
    sky("s", [0, "#101f45"], [0.55, "#243d70"], [0.72, "#40609a"]) +
    stars(130, 5, 0, 900) +
    stars(60, 71, -MORE, 0) +
    `<path transform="translate(1900 -10) scale(0.8)" d="M620 260 a165 165 0 1 0 170 236 a140 140 0 0 1 -170 -236 Z" fill="#fdf1c4"/>` +
    `<rect y="1080" width="${W}" height="${520 + MORE}" fill="#2b4f8c"/>` +
    `<g transform="translate(2395 1180) scale(0.62)"><path d="M-8 -390 L-8 -50 L-190 -50 Z" fill="#fff"/><path d="M14 -330 L14 -50 L165 -50 Z" fill="#e8eef9"/><rect x="-6" y="-410" width="12" height="380" fill="#6b4630"/><path d="M-230 -30 L230 -30 C205 40 165 70 130 70 L-130 70 C-170 70 -210 30 -230 -30 Z" fill="#e4704c"/><path d="M-222 -8 L222 -8 L215 12 L-212 12 Z" fill="#fff" opacity=".85"/></g>` +
    land(1210, 22, 41, "#34609f", 7) +
    land(1350, 26, 53, "#3f72b4", 6) +
    land(1490, 24, 67, "#4d85c6", 5),
  dunes:
    sky("s", [0, "#f6c98d"], [0.6, "#fbe3bd"], [1, "#fdeed3"]) +
    `<circle cx="2390" cy="520" r="145" fill="#ef8458"/>` +
    land(860, 90, 7, "#ebb377", 4) +
    land(1000, 100, 19, "#dc975a", 3) +
    land(1170, 90, 29, "#c57a45", 4) +
    land(1340, 80, 43, "#a95f39", 3) +
    land(1490, 50, 59, "#8b4a32", 4),
  forest:
    sky("s", [0, "#cfe3d6"], [0.6, "#eaf1df"], [1, "#eef2dc"]) +
    `<circle cx="2400" cy="380" r="115" fill="#fdf6d0"/>` +
    land(760, 120, 13, "#b4d2c0", 4) +
    land(900, 90, 31, "#93bda6", 5) +
    pines(1010, 0.75, 3, "#74a68d", 95) +
    land(1050, 30, 47, "#74a68d", 5) +
    pines(1210, 1.15, 9, "#4f8570", 150) +
    land(1260, 36, 61, "#4f8570", 4) +
    pines(1470, 1.8, 17, "#2f6153", 250) +
    land(1540, 30, 71, "#2f6153", 4),
};

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/backgrounds");
const work = mkdtempSync(path.join(tmpdir(), "penguin-backgrounds-"));
mkdirSync(out, { recursive: true });
for (const [name, scene] of Object.entries(SCENES)) {
  const [svg, png, webp] = [`${name}.svg`, `${name}.png`]
    .map((file) => path.join(work, file))
    .concat(path.join(out, `${name}.webp`));
  writeFileSync(
    svg,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-MORE} ${W} ${W}">${scene}</svg>`,
  );
  execFileSync("rsvg-convert", ["-w", String(W), svg, "-o", png]);
  execFileSync("cwebp", ["-quiet", "-q", "82", "-m", "6", "-metadata", "none", png, "-o", webp]);
  const small = path.join(out, `${name}-small.webp`);
  execFileSync("cwebp", [
    "-quiet",
    "-q",
    "82",
    "-m",
    "6",
    "-crop",
    "0",
    String(MORE),
    String(W),
    String(H),
    "-resize",
    "384",
    "0",
    "-metadata",
    "none",
    png,
    "-o",
    small,
  ]);
  console.log(name, statSync(webp).size, "bytes");
}
rmSync(work, { recursive: true });

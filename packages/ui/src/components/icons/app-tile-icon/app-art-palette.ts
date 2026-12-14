/**
 * The app icons' palette: the one set of colours every app icon is painted from, fixed rather
 * than themed. An app icon is the app's identity, the way a phone's home screen draws Photos or
 * Files the same in light and dark and under any wallpaper: the theme gives the icon its outline
 * (the corner, `AppIconShape`) and the shadow it casts on the page (`--ui-app-tile-shadow`), and
 * the icon brings its own colours. So the same drawing reads the same in the Web App, the
 * desktop shell, the landing site and the gallery, none of which has to define a token for it.
 *
 * Two parts:
 *
 * - **Tiles** (`APP_HUES`): the fields an icon sits on, each a top and a bottom stop of a soft
 *   vertical light falloff — a white porcelain, a graphite, and eight saturated hues. Most icons
 *   take white or one of the three main hues (blue, green, yellow), as a phone's system apps do;
 *   the others appear once or twice each, so a home screen reads varied but not loud.
 * - **Pigments** (`PIGMENTS`): the ramps an icon's object is painted with, each in six tones
 *   from a pale tint (100) through the hue (500) to a deep shade (900). A drawing names its tones
 *   from these ramps and nothing else, so two icons that both use "blue" use the same blue.
 *
 * These are the one place outside data where the product paints a gradient for its own sake: an
 * app icon is a crafted object (a material, one light from the top), and the rule that keeps
 * gradients to data elsewhere makes this exception and only this one.
 */

/** The ramps an icon's object is painted from. */
export const PIGMENT_NAMES = [
  "blue",
  "sky",
  "green",
  "teal",
  "yellow",
  "orange",
  "red",
  "pink",
  "purple",
  "graphite",
] as const;
export type AppPigment = (typeof PIGMENT_NAMES)[number];

/** A ramp's tones, pale to deep. */
export type PigmentTone = 100 | 200 | 300 | 500 | 700 | 900;

/** Every pigment's ramp: 100 a pale tint, 300 light, 500 the hue, 700 deep, 900 the darkest. */
export const PIGMENTS: Readonly<Record<AppPigment, Readonly<Record<PigmentTone, string>>>> = {
  blue: {
    100: "#e4f0ff",
    200: "#bcdcff",
    300: "#6db4ff",
    500: "#2e7ff6",
    700: "#1a5fd8",
    900: "#113f96",
  },
  sky: {
    100: "#e1f6ff",
    200: "#b3e6ff",
    300: "#60cefc",
    500: "#16a6f0",
    700: "#0a84d0",
    900: "#0a5888",
  },
  green: {
    100: "#e0f8e6",
    200: "#b2ecc0",
    300: "#5edc7c",
    500: "#22c148",
    700: "#129a36",
    900: "#0b6326",
  },
  teal: {
    100: "#dcf7f3",
    200: "#a8ede3",
    300: "#44dbc4",
    500: "#12b79f",
    700: "#0a8f7c",
    900: "#065c51",
  },
  yellow: {
    100: "#fff6d8",
    200: "#ffe8a0",
    300: "#ffd84a",
    500: "#ffbe12",
    700: "#f39a00",
    900: "#a46000",
  },
  orange: {
    100: "#ffeedd",
    200: "#ffd2a6",
    300: "#ffa858",
    500: "#ff861d",
    700: "#e86700",
    900: "#9a4300",
  },
  red: {
    100: "#ffe6e3",
    200: "#ffbdb6",
    300: "#ff7a6f",
    500: "#f4463b",
    700: "#d42b21",
    900: "#8e1a13",
  },
  pink: {
    100: "#ffe7f1",
    200: "#ffc0da",
    300: "#ff7fb0",
    500: "#f24b8b",
    700: "#d22a6c",
    900: "#8c1747",
  },
  purple: {
    100: "#efeaff",
    200: "#d5cbff",
    300: "#a895ff",
    500: "#7a60f2",
    700: "#5a40d6",
    900: "#392794",
  },
  graphite: {
    100: "#f0f2f5",
    200: "#d7dbe1",
    300: "#9ba2ac",
    500: "#5e656f",
    700: "#3a3f47",
    900: "#1e2227",
  },
};

/** Pure white: a face, a page, a highlight. */
export const ART_WHITE = "#ffffff";

/** The darkest planes, deeper than any ramp's 900: a visor, a screen, a pupil. */
export const ART_NIGHT = {
  visor: "#0a1d45",
  screenTop: "#2c3138",
  screenBottom: "#16191d",
  pupil: "#0b1730",
} as const;

/** A tone of a pigment. */
export function pigmentTone(pigment: AppPigment, t: PigmentTone): string {
  return PIGMENTS[pigment][t];
}

/**
 * The tiles an icon sits on. `white` is the porcelain most drawings stand on; `graphite` the
 * machine room's; the rest saturated.
 */
export const APP_HUES = [
  "white",
  "graphite",
  "blue",
  "sky",
  "green",
  "teal",
  "yellow",
  "orange",
  "red",
  "purple",
] as const;
export type AppHue = (typeof APP_HUES)[number];

/** Each tile's two stops, top and bottom: a soft fall of light from above. */
export const APP_TILES: Readonly<Record<AppHue, readonly [string, string]>> = {
  white: ["#ffffff", "#eceff3"],
  graphite: ["#6b727c", "#30353c"],
  blue: ["#56a6ff", "#1c6cf0"],
  sky: ["#62d0ff", "#169af0"],
  green: ["#5fe07e", "#16aa3f"],
  teal: ["#4adcc8", "#0ea38e"],
  yellow: ["#ffdb52", "#ffb000"],
  orange: ["#ffae58", "#ff7410"],
  red: ["#ff7d70", "#ea372b"],
  purple: ["#a08dff", "#6a4ef0"],
};

/**
 * The colour a drawing's soft shadow takes on each tile: a cool grey on the white tile, on a
 * saturated one the tile's own deep shade, so the shadow reads as the tile's and not as dirt.
 */
export const APP_TILE_SHADOWS: Readonly<Record<AppHue, string>> = {
  white: "rgb(28 38 56 / 0.24)",
  graphite: "rgb(0 0 0 / 0.42)",
  blue: "rgb(8 44 128 / 0.42)",
  sky: "rgb(4 64 120 / 0.38)",
  green: "rgb(4 80 26 / 0.38)",
  teal: "rgb(2 70 60 / 0.38)",
  yellow: "rgb(150 80 0 / 0.36)",
  orange: "rgb(140 52 0 / 0.38)",
  red: "rgb(130 20 12 / 0.38)",
  purple: "rgb(40 20 130 / 0.42)",
};

/** The tile's fill, as a CSS background. */
export function appTileBackground(hue: AppHue): string {
  const [top, bottom] = APP_TILES[hue];
  return `linear-gradient(180deg, ${top}, ${bottom})`;
}

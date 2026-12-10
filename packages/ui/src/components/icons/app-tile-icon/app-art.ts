/**
 * The app icon artwork: what an app's icon is made of, in one system shared by every app the
 * product ships, after a phone's home screen — every app its own designed, full-colour icon. An
 * icon is a tile (`tile`, from the palette's fields) and a crafted object drawn on it: a few
 * layers on one 48-unit grid, bottom to top, each a plain shape (`art-shapes.ts`) painted from
 * the palette's ramps (`app-art-palette.ts`).
 *
 * The rules every drawing keeps:
 *
 * - **One metaphor**, large and centred: the object's live area is the grid's 4–44 (the tile's
 *   edge is at -6 and 54, so a layer may bleed to the tile for a scene such as a landscape).
 * - **Two or three tones of one or two hues**, plus at most one small accent. A saturated tile
 *   carries a white object (lit white falling to a pale tint of the tile's hue); the white tile
 *   carries a vivid one.
 * - **One light, from above**: a filled layer's paint is a top-to-bottom pair of tones (`Paint`),
 *   lighter at the top; a sphere may take a radial light from its upper left. A highlight is a
 *   white layer at low opacity on the lit side, never a second light.
 * - **Soft depth**: the object casts one soft shadow on its tile (`lift`, on by default), in the
 *   tile's own shade (`APP_TILE_SHADOWS`).
 * - **No hairlines**: nothing thinner than 2 units, so nothing falls under a pixel at 20px.
 *
 * The same artwork is the icon's two coloured forms — the App Center's tile (`AppTileIcon`) and
 * the sidebar's round mark (`AppFaviconIcon`, which draws the artwork's own simpler `mark` when it
 * has one, else the layers without those marked `fine`, and no shadow) — while the bare form a
 * dock, a "+" menu or the floating launcher draws is the app's line glyph (`glyph`), the same
 * metaphor on the line icons' scale, among the line icons those surfaces also hold.
 */
import { PIGMENTS, type AppHue, type AppPigment } from "./app-art-palette";

/** Edge of the artwork's grid, in units. */
export const APP_ART_GRID = 48;

/**
 * A layer's paint: one colour; a pair, top to bottom (the light from above); or a radial pair,
 * lit centre to rim, its light at the upper left (a sphere, a lens).
 */
export type Paint =
  string | readonly [string, string] | { readonly radial: readonly [string, string] };

export interface AppArtLayer {
  /** The layer's shape: a path on the 48-unit grid (`art-shapes.ts`). */
  d: string;
  fill: Paint;
  /** Stroke the path this many units wide (round caps and joins) instead of filling it. */
  stroke?: number;
  /** The layer's opacity: a highlight's veil, a shadow's tint. */
  opacity?: number;
  /** A finishing mark the small round mark drops, where it would only blur. */
  fine?: true;
}

export interface AppArt {
  /** The tile it sits on. */
  tile: AppHue;
  /**
   * The icon's key colour, the hue it reads as from across a room: the tile's on a saturated
   * tile, the object's on the white one. A cover tints its field with it.
   */
  hue: AppPigment;
  /** The drawing, bottom to top. */
  layers: readonly AppArtLayer[];
  /**
   * The sidebar's round mark, where dropping the `fine` layers is not enough: the same metaphor
   * redrawn bolder and with fewer parts, so it still reads at a row's size (a 14px disc).
   */
  mark?: readonly AppArtLayer[];
  /** Cast no soft shadow: a scene that fills the tile has nothing to lift off it. */
  flat?: true;
  /**
   * The bare form's line glyph (an `ICONS` path): an app's; a plugin that is not itself an app
   * has none, as it is never drawn bare.
   */
  glyph?: string;
}

/** The pale tone of an icon's key colour: a cover's field around it. */
export function appArtTint(art: AppArt): string {
  return PIGMENTS[art.hue][100];
}

/** The key colour itself, for a field that mixes it into the page's own surface. */
export function appArtHue(art: AppArt): string {
  return PIGMENTS[art.hue][500];
}

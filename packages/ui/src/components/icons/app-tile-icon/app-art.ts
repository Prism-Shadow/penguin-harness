/**
 * The app icon artwork: what an app's icon is made of, in one system shared by every app the
 * product ships. An artwork is a few layers on one 48-unit grid, bottom to top, each a plain
 * shape (`art-shapes.ts`) painted by its role rather than by a colour, so every icon takes its
 * colours from the same rules and the theme's tokens:
 *
 * - `body` — the main shape, the one metaphor the icon stands for. On a light tile (white,
 *   silver) it is the app's ink, lit from above (a lighter top falling to the ink); on a graphite
 *   or saturated tile it is white, shading slightly into the tile's hue.
 * - `tint` — a lighter tone of the body, for a second plane of the same object (a cube's top, a
 *   second leaf) that must still show on a white tile.
 * - `face` — the plane set into the body in the contrasting tone: near-white on a light tile (a
 *   screen, a page, a clock face), the tile's deep tone on a dark or saturated one (a terminal's
 *   screen, a chip's die).
 * - `detail` — the small marks that finish the drawing (a pupil, a clock's hands), in the deep
 *   tone of the body's hue, or the tile's hue on a dark or saturated tile.
 * - `accent` — one small spot of a second hue (blue, green, amber or red): a sun, a spark, an LED.
 *
 * So an icon is one hue in three tones plus at most one accent, its light falls from the top, and
 * its shapes keep to the grid's live area (4–44; a square's edges near 6–42, a circle's reach to
 * 4–44): the artwork, not the tile, carries the app's identity.
 *
 * Amber is the one ink whose own token is too dark to draw with: held to 3:1 on a light tile for
 * the marks that need it, a darkened yellow reads as brown. Its large planes (body, tint) take
 * the clean amber of the amber tile's stops instead, and its detail the ink warmed toward the
 * tile's deep stop, never mixed toward black.
 *
 * The same artwork is the icon's two coloured forms — the App Center's tile (`AppTileIcon`) and
 * the sidebar's round mark (`AppFaviconIcon`, which draws the artwork's own simpler `mark` when it
 * has one, else the layers without those marked `fine`) — while the bare form a dock, a "+" menu or the floating launcher draws is the
 * app's line glyph (`glyph`), the same metaphor on the line icons' scale, among the line icons
 * those surfaces also hold. A session tool's or a system app's glyph is the one its contribution
 * declares (its dock panel, its page), which those surfaces read directly.
 */
import { NEUTRAL_APP_HUES, type AppHue } from "../../../tokens";

/** Edge of the artwork's grid, in units. */
export const APP_ART_GRID = 48;

/** The hue of an accent spot. */
export type AppArtAccent = "blue" | "green" | "amber" | "red";

/** The hue an artwork's body takes on a light tile (`--ui-app-ink-<ink>`). */
export type AppArtInk = "blue" | "green" | "amber" | "graphite";

/** What a layer is in the drawing, and so the colour it takes. */
export type AppArtRole = "body" | "tint" | "face" | "detail" | "accent";

export interface AppArtLayer {
  /** The layer's shape: a path on the 48-unit grid (`art-shapes.ts`). */
  d: string;
  role: AppArtRole;
  /** An accent layer's hue. */
  accent?: AppArtAccent;
  /** Stroke the path this many units wide (round caps and joins) instead of filling it. */
  stroke?: number;
  /** A finishing mark the small round mark drops, where it would only blur. */
  fine?: true;
}

export interface AppArt {
  /** The tile it sits on: a light neutral (white, silver), graphite, or one of three accents. */
  tile: AppHue;
  /** The body's hue on a light tile; on any other tile the body is white. */
  ink: AppArtInk;
  /** The drawing, bottom to top. */
  layers: readonly AppArtLayer[];
  /**
   * The sidebar's round mark, where dropping the `fine` layers is not enough: the same metaphor
   * redrawn bolder and with fewer parts, so it still reads at a row's size (a 14px disc).
   */
  mark?: readonly AppArtLayer[];
  /**
   * The bare form's line glyph (an `ICONS` path): an app's; a plugin that is not itself an app
   * has none, as it is never drawn bare.
   */
  glyph?: string;
}

/** Whether a tile is a light one, whose artwork is drawn in its ink rather than in white. */
export function isLightAppTile(tile: AppHue): boolean {
  return (NEUTRAL_APP_HUES as readonly AppHue[]).includes(tile);
}

/** A colour mixed from two, in oklab. */
const mix = (a: string, share: number, b: string) => `color-mix(in oklab, ${a} ${share}%, ${b})`;

/** The two stops of a role's fill, top and bottom: a flat colour repeats its one stop. */
export function artPaint(art: AppArt, layer: AppArtLayer): readonly [string, string] {
  if (layer.role === "accent") {
    const hue = layer.accent ?? "amber";
    const c = hue === "red" ? "var(--ui-app-ink-red)" : `var(--ui-app-hue-${hue}-top)`;
    return [c, c];
  }
  const white = "var(--ui-app-tile-ink)";
  if (isLightAppTile(art.tile)) {
    const ink = `var(--ui-app-ink-${art.ink})`;
    if (art.ink === "amber") {
      const top = "var(--ui-app-hue-amber-top)";
      const bottom = "var(--ui-app-hue-amber-bottom)";
      switch (layer.role) {
        case "body":
          return [top, mix(top, 40, bottom)];
        case "tint":
          return [mix(top, 40, white), mix(top, 62, white)];
        case "face":
          return [white, mix(white, 92, top)];
        case "detail": {
          const deep = mix(ink, 60, bottom);
          return [deep, deep];
        }
      }
    }
    switch (layer.role) {
      case "body":
        return [mix(ink, 74, white), ink];
      case "tint":
        return [mix(ink, 34, white), mix(ink, 48, white)];
      case "face":
        return [white, mix(white, 90, ink)];
      case "detail": {
        const deep = mix(ink, 72, "black");
        return [deep, deep];
      }
    }
  }
  const top = `var(--ui-app-hue-${art.tile}-top)`;
  const bottom = `var(--ui-app-hue-${art.tile}-bottom)`;
  switch (layer.role) {
    case "body":
      return [white, mix(white, 86, bottom)];
    case "tint":
      return [mix(white, 62, top), mix(white, 52, top)];
    case "face": {
      const deep = mix(bottom, 82, "black");
      return [deep, deep];
    }
    case "detail":
      return [bottom, bottom];
  }
}

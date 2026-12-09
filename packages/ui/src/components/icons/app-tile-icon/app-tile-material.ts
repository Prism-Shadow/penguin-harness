/**
 * The app icon's tile material, shared by its two tiled forms — the App Center's tile
 * (`AppTileIcon`) and the sidebar's round mark (`AppFaviconIcon`) — so one app is the same tile
 * on both: a soft top-to-bottom light falloff between the tile hue's two stops
 * (`--ui-app-hue-<hue>-top` into `-bottom`). The colour it sets is the ink a monochrome image
 * takes on that tile: an ink (`--ui-app-ink-<ink>`) on a light tile (white, silver), white
 * (`--ui-app-tile-ink`) on a graphite or saturated one; the artwork paints itself
 * (`artPaint`). The gradients are the one place outside data where the product draws one: a
 * material, kept to these icons.
 */
import { isLightAppTile } from "./app-art";
import type { AppHue, AppInk } from "../../../tokens";

/** The tile's fill and a monochrome mark's colour on it, as inline style values. */
export function appTileMaterial(hue: AppHue, ink: AppInk): { background: string; color: string } {
  return {
    background: `linear-gradient(180deg, var(--ui-app-hue-${hue}-top), var(--ui-app-hue-${hue}-bottom))`,
    color: isLightAppTile(hue) ? `var(--ui-app-ink-${ink})` : "var(--ui-app-tile-ink)",
  };
}

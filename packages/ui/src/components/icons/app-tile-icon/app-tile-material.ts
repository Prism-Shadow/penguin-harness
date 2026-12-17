/**
 * The app icon's tile material, shared by its two tiled forms — the App Center's tile
 * (`AppTileIcon`) and the sidebar's round mark (`AppFaviconIcon`) — so one app is the same tile
 * on both: the tile's soft top-to-bottom fall of light (`appTileBackground`). The colour it sets
 * is the ink a monochrome mark takes on it: white on a saturated tile (where a third party's mark
 * sits, `mark-tile.ts`), the default app icon's blue on the white one. The artwork paints itself.
 */
import {
  APP_TILES,
  appTileBackground,
  ART_WHITE,
  pigmentTone,
  type AppHue,
} from "./app-art-palette";

/** The ink a monochrome mark takes on the white tile: the default app icon's blue. */
export const APP_TILE_INK = pigmentTone("blue", 500);

/** The tile's fill and a monochrome mark's colour on it, as inline style values. */
export function appTileMaterial(hue: AppHue): { background: string; color: string } {
  return {
    background: appTileBackground(hue),
    color: hue === "white" ? APP_TILE_INK : ART_WHITE,
  };
}

/** The tile's lower stop: what a mark on it must contrast with. */
export function appTileFloor(hue: AppHue): string {
  return APP_TILES[hue][1];
}

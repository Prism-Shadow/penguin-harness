/**
 * The app icon's material, shared by its two tiled forms — the App Center's tile (`AppTileIcon`)
 * and the sidebar's round mark (`AppFaviconIcon`) — so one app is the same tile and the same mark
 * colour on both: the tile's soft top-to-bottom light falloff between its hue's two stops
 * (`--ui-app-hue-<hue>-top` into `-bottom`), and the mark's colour. On a light tile (white,
 * silver) the mark carries the colour (`--ui-app-ink-<ink>`), the way a phone launcher's neutral
 * icons do; on a graphite or saturated tile it is white (`--ui-app-tile-ink`). The gradient is
 * the one place outside data where the product draws one: a material, kept to these icons.
 */
import { NEUTRAL_APP_HUES, type AppHue, type AppInk } from "../../../tokens";

/** Whether a tile is a light one, whose mark takes an ink colour rather than white. */
export function isNeutralAppHue(hue: AppHue): boolean {
  return (NEUTRAL_APP_HUES as readonly AppHue[]).includes(hue);
}

/** The tile's fill and its mark's colour, as inline style values. */
export function appTileMaterial(hue: AppHue, ink: AppInk): { background: string; color: string } {
  return {
    background: `linear-gradient(180deg, var(--ui-app-hue-${hue}-top), var(--ui-app-hue-${hue}-bottom))`,
    color: isNeutralAppHue(hue) ? `var(--ui-app-ink-${ink})` : "var(--ui-app-tile-ink)",
  };
}

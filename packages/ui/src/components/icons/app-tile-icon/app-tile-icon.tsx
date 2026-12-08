/**
 * An app's icon in the App Center: a white line mark on a small slab in the app's own system
 * colour — the launcher grid's tiles, its folders' previews and the folder dialog's rows, and the
 * settings rows that list an Agent's apps the way the App Center does. Every app shares the tile —
 * its shape, its light, its white mark — and wears one colour of a single designed palette
 * (`APP_HUES`), the way a desktop's system apps do: the set reads as one family, and an app is
 * found again by its colour as much as by its mark. Every other surface that shows an app entry
 * draws the same mark without the colour: the sidebar's app rows in a small circle
 * (`AppFaviconIcon`), a dock and the floating launcher bare (`AppGlyphIcon`).
 *
 * The slab is the app icon shape (`AppIconShape`, whose corner scales with the size) filled from
 * the hue's two stops, `--ui-app-hue-<hue>-top` into `--ui-app-hue-<hue>-bottom` (a soft vertical
 * gradient, a material rather than decoration), with `--ui-app-tile-ink` for the mark and
 * `--ui-app-tile-shadow` — a top highlight, a hairline and a soft drop — or, under 28px where a
 * spread shadow would smear, `--ui-app-tile-shadow-sm`. Which hue an app wears is the caller's:
 * the Web App maps its app entries to theirs in one place, and an app nobody assigned one takes
 * `hashedAppHue` of its id. The mark is the bare form's, drawn in the ink.
 */
import { APP_ICON_PX, AppIconShape } from "../app-icon-shape/app-icon-shape";
import { AppGlyphIcon } from "./app-glyph-icon";
import type { ImageIconSource } from "../image-icon/image-icon";
import type { AppHue } from "../../../tokens";

/** Below this edge (px) the tile drops its spread shadow for the tight one. */
const SMALL_TILE_PX = 28;

/** The mark's edge on a tile `size` px wide: under half the tile, never under 10px. */
export function appTileGlyphPx(size: number): number {
  return Math.max(10, Math.round(size * 0.46));
}

export interface AppTileIconProps {
  /** The registry glyph the app is drawn with, when it brings no monochrome image of its own. */
  glyph: string;
  /** The app's colour from the palette: its mapped hue, or `hashedAppHue` of its id. */
  hue: AppHue;
  /**
   * The app's id, written on the tile (`data-app-id`) so one app can be found, and compared, on
   * every surface that draws it.
   */
  appId?: string | undefined;
  /** The app's own image; drawn only when it is a monochrome SVG (`tint`). */
  image?: ImageIconSource | null | undefined;
  /** Edge of the tile, in px. */
  size?: number;
  className?: string;
}

export function AppTileIcon({
  glyph,
  hue,
  appId,
  image,
  size = APP_ICON_PX,
  className = "",
}: AppTileIconProps) {
  return (
    <AppIconShape
      aria-hidden
      data-app-tile=""
      data-app-hue={hue}
      data-app-id={appId}
      size={size}
      style={{
        background: `linear-gradient(180deg, var(--ui-app-hue-${hue}-top), var(--ui-app-hue-${hue}-bottom))`,
        color: "var(--ui-app-tile-ink)",
        boxShadow:
          size < SMALL_TILE_PX ? "var(--ui-app-tile-shadow-sm)" : "var(--ui-app-tile-shadow)",
      }}
      className={`flex items-center justify-center ${className}`}
    >
      <AppGlyphIcon glyph={glyph} image={image} size={appTileGlyphPx(size)} />
    </AppIconShape>
  );
}

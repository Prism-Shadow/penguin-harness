/**
 * An app's icon in the App Center: the app's line mark on a small tactile tile — the launcher
 * grid's tiles, its folders' previews and the folder dialog's rows, and the settings rows that
 * list an Agent's apps the way the App Center does. Every app shares the tile's shape and light,
 * after a phone launcher's icons: most apps sit on a neutral tile (white, silver or graphite) with
 * the mark in colour, and only a few of the most used wear a saturated tile (blue, green or
 * amber) with the mark in white, so the set reads calm and the few colours stand out. The
 * sidebar's app rows draw the same mark on the same material in a small disc (`AppFaviconIcon`);
 * a dock and the floating launcher draw it bare (`AppGlyphIcon`). An app with no glyph of its own
 * wears the default app icon (`DEFAULT_APP_GLYPH`), never a letter.
 *
 * The tile is the app icon shape (`AppIconShape`, whose corner scales with the size), filled and
 * inked by the shared material (`appTileMaterial`), with `--ui-app-tile-shadow` — a top
 * highlight, a hairline and a soft drop — or, under 28px where a spread shadow would smear,
 * `--ui-app-tile-shadow-sm`. Which tile and ink an app wears is the caller's: the Web App maps its
 * app entries to theirs in one place; an app nobody assigned one wears the default's.
 */
import { APP_ICON_PX, AppIconShape } from "../app-icon-shape/app-icon-shape";
import { AppGlyphIcon } from "./app-glyph-icon";
import { appTileMaterial } from "./app-tile-material";
import { DEFAULT_APP_HUE, DEFAULT_APP_INK } from "./default-app-icon";
import type { ImageIconSource } from "../image-icon/image-icon";
import type { AppHue, AppInk } from "../../../tokens";

/** Below this edge (px) the tile drops its spread shadow for the tight one. */
const SMALL_TILE_PX = 28;

/** The mark's edge on a tile `size` px wide: under half the tile, never under 10px. */
export function appTileGlyphPx(size: number): number {
  return Math.max(10, Math.round(size * 0.46));
}

export interface AppTileIconProps {
  /**
   * The registry glyph the app is drawn with, when it brings no monochrome image of its own;
   * absent, the default app icon (`DEFAULT_APP_GLYPH`).
   */
  glyph?: string | undefined;
  /** The app's tile from the palette; absent, the default app's (`DEFAULT_APP_HUE`). */
  hue?: AppHue | undefined;
  /**
   * The mark's colour on a light tile (white, silver); a graphite or saturated tile draws it
   * white. Absent, the default app's (`DEFAULT_APP_INK`).
   */
  ink?: AppInk | undefined;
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
  hue = DEFAULT_APP_HUE,
  ink = DEFAULT_APP_INK,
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
      data-app-ink={ink}
      data-app-id={appId}
      size={size}
      style={{
        ...appTileMaterial(hue, ink),
        boxShadow:
          size < SMALL_TILE_PX ? "var(--ui-app-tile-shadow-sm)" : "var(--ui-app-tile-shadow)",
      }}
      className={`flex items-center justify-center ${className}`}
    >
      <AppGlyphIcon glyph={glyph} image={image} size={appTileGlyphPx(size)} />
    </AppIconShape>
  );
}

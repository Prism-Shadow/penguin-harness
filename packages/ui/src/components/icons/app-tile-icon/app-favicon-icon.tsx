/**
 * An app's mark where it leads a row of the sidebar's app list: the app's line mark on a small
 * disc, the way a browser tab carries its site's favicon, sized to sit on the row's text line. It
 * is the App Center tile's material at a row's size (`appTileMaterial`): the same tile — a light
 * neutral disc with the mark in colour for most apps, a saturated one with a white mark for the
 * few — and the tile's tight shadow (`--ui-app-tile-shadow-sm`), so one app is the same tile and
 * the same mark in the App Center and in the sidebar, and only the shape tells them apart. The
 * disc is round in every theme, Console's square corners included: the shape is the mark's. The
 * mark inside is the bare form's (`AppGlyphIcon`): the app's monochrome image, else its glyph,
 * else the default app icon.
 *
 * The disc keeps its colour on the selected row, whose own fill says which app is on screen; a
 * row that does not open dims it with the rest of the row.
 */
import { AppGlyphIcon } from "./app-glyph-icon";
import { appTileMaterial } from "./app-tile-material";
import { DEFAULT_APP_HUE, DEFAULT_APP_INK } from "./default-app-icon";
import type { ImageIconSource } from "../image-icon/image-icon";
import type { AppHue, AppInk } from "../../../tokens";

/** The mark's edge on a disc `size` px wide: inside the disc's inscribed square, never under 10px. */
export function appFaviconGlyphPx(size: number): number {
  return Math.max(10, Math.round(size * 0.62));
}

export interface AppFaviconIconProps {
  /**
   * The registry glyph the app is drawn with, when it brings no monochrome image of its own;
   * absent, the default app icon (`DEFAULT_APP_GLYPH`).
   */
  glyph?: string | undefined;
  /** The app's tile — the one its App Center tile wears; absent, the default app's. */
  hue?: AppHue | undefined;
  /** The mark's colour on a light tile, as on the App Center tile; absent, the default app's. */
  ink?: AppInk | undefined;
  /** Edge of the disc, in px. */
  size: number;
  /**
   * The app's id, written on the mark (`data-app-id`) so one app can be found, and compared, on
   * every surface that draws it.
   */
  appId?: string | undefined;
  /** The app's own image; drawn only when it is a monochrome SVG (`tint`). */
  image?: ImageIconSource | null | undefined;
  className?: string;
}

export function AppFaviconIcon({
  glyph,
  hue = DEFAULT_APP_HUE,
  ink = DEFAULT_APP_INK,
  size,
  appId,
  image,
  className = "",
}: AppFaviconIconProps) {
  return (
    <span
      aria-hidden
      data-app-favicon=""
      data-app-hue={hue}
      data-app-ink={ink}
      data-app-id={appId}
      className={`flex shrink-0 items-center justify-center ${className}`}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        ...appTileMaterial(hue, ink),
        boxShadow: "var(--ui-app-tile-shadow-sm)",
      }}
    >
      <AppGlyphIcon glyph={glyph} image={image} size={appFaviconGlyphPx(size)} />
    </span>
  );
}

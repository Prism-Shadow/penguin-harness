/**
 * An app's icon: a white line mark on a small slab in the app's own system colour, the same for
 * every app wherever an app is drawn — the App Center's tiles and folder previews, the sidebar's
 * app rows, a dock's start page, tab strip and "+" menu, the floating launcher's fan, the system
 * Agent's app list. Every app shares the tile — its shape, its light, its white mark — and wears
 * one colour of a single designed palette (`APP_HUES`), the way a desktop's system apps do: the
 * set reads as one family, and an app is found again by its colour as much as by its mark.
 *
 * The slab is the app icon shape (`AppIconShape`, whose corner scales with the size) filled from
 * the hue's two stops, `--ui-app-hue-<hue>-top` into `--ui-app-hue-<hue>-bottom` (a soft vertical
 * gradient, a material rather than decoration), with `--ui-app-tile-ink` for the mark and
 * `--ui-app-tile-shadow` — a top highlight, a hairline and a soft drop — or, under 28px where a
 * spread shadow would smear, `--ui-app-tile-shadow-sm`. Which hue an app wears is the caller's:
 * the Web App maps its app entries to theirs in one place, and an app nobody assigned one takes
 * `hashedAppHue` of its id.
 *
 * - **active**: the app is the one on screen (a selected tab, the shown app's row). The tile
 *   keeps its colour and gains a halo in it, so the selection never repaints the app.
 * - **disabled**: the app cannot open now. The slab keeps its shape and recedes.
 *
 * What the mark is, in order: the app's own image when it is a monochrome SVG (`tint`), masked
 * in the ink like a glyph; else the glyph (`glyph`, a registry path: the app's mapped glyph, a
 * system app's page glyph, or the caller's generic mark for an app without one). A coloured or
 * raster image is not drawn — on a coloured slab it would be a blob — and an image that fails to
 * load falls back the same way.
 */
import { APP_ICON_PX, AppIconShape } from "../app-icon-shape/app-icon-shape";
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { ImageIcon, type ImageIconSource } from "../image-icon/image-icon";
import type { AppHue } from "../../../tokens";

export type AppTileState = "default" | "active" | "disabled";

/** Below this edge (px) the tile drops its spread shadow for the tight one. */
const SMALL_TILE_PX = 28;

/** The mark's edge on a tile `size` px wide: under half the tile, never under 10px. */
export function appTileGlyphPx(size: number): number {
  return Math.max(10, Math.round(size * 0.46));
}

function slab(hue: AppHue): string {
  return `linear-gradient(180deg, var(--ui-app-hue-${hue}-top), var(--ui-app-hue-${hue}-bottom))`;
}

/** The active tile's halo: a ring in the hue's own deep stop, translucent so it glows. */
function halo(hue: AppHue): string {
  return `0 0 0 2px color-mix(in oklab, var(--ui-app-hue-${hue}-bottom) 42%, transparent)`;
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
  state?: AppTileState;
  className?: string;
}

export function AppTileIcon({
  glyph,
  hue,
  appId,
  image,
  size = APP_ICON_PX,
  state = "default",
  className = "",
}: AppTileIconProps) {
  const markPx = appTileGlyphPx(size);
  const fallback = <GlyphIcon d={glyph} size={markPx} />;
  const shadow =
    size < SMALL_TILE_PX ? "var(--ui-app-tile-shadow-sm)" : "var(--ui-app-tile-shadow)";
  return (
    <AppIconShape
      aria-hidden
      data-app-tile={state}
      data-app-hue={hue}
      data-app-id={appId}
      size={size}
      style={{
        background: slab(hue),
        color: "var(--ui-app-tile-ink)",
        boxShadow: state === "active" ? `${shadow}, ${halo(hue)}` : shadow,
        ...(state === "disabled" ? { opacity: 0.5, filter: "saturate(0.4)" } : {}),
      }}
      className={`flex items-center justify-center ${className}`}
    >
      {image?.tint === true ? (
        <ImageIcon icon={image} size={markPx} fallback={fallback} />
      ) : (
        fallback
      )}
    </AppIconShape>
  );
}

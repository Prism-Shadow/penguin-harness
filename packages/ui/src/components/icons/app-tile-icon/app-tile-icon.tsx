/**
 * An app's icon: one monochrome line mark on a small slab of material, the same for every app
 * wherever an app is drawn — the App Center's tiles and folder previews, the sidebar's app rows,
 * a dock's start page, tab strip and "+" menu, the system Agent's app list. Apps tell themselves
 * apart by the mark and the name beside it, never by colour: a grid of them reads as one set.
 *
 * The slab is the app icon shape (`AppIconShape`, whose corner scales with the size) filled from
 * the theme's app tile tokens: `--ui-app-tile-top` into `--ui-app-tile-bottom` (a soft vertical
 * gradient, the one gradient that is a material rather than a state), `--ui-app-tile-ink` for the
 * mark, and
 * `--ui-app-tile-shadow` — a top highlight, a hairline and a soft drop — or, under 28px where a
 * spread shadow would smear, `--ui-app-tile-shadow-sm`. Dark themes draw a graphite slab with a
 * white mark, light ones a pale one with a dark mark, so the two read as one family.
 *
 * - **active**: the app is the one on screen (a selected tab, the shown app's row). The slab
 *   takes the accent and the mark the accent's label ink: the only colour an app icon wears.
 * - **disabled**: the app cannot open now. The slab keeps its shape and recedes.
 *
 * What the mark is, in order: the app's own image when it is a monochrome SVG (`tint`), masked
 * in the ink like a glyph; else the glyph (`glyph`, a registry path: a system app's page glyph,
 * or the caller's generic mark for an app without one). A coloured or raster image is not drawn —
 * inside a monochrome slab it would be a coloured blob — and an image that fails to load falls
 * back the same way.
 */
import type { CSSProperties } from "react";
import { APP_ICON_PX, AppIconShape } from "../app-icon-shape/app-icon-shape";
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { ImageIcon, type ImageIconSource } from "../image-icon/image-icon";

export type AppTileState = "default" | "active" | "disabled";

/** Below this edge (px) the tile drops its spread shadow for the tight one. */
const SMALL_TILE_PX = 28;

/** The mark's edge on a tile `size` px wide: under half the tile, never under 10px. */
export function appTileGlyphPx(size: number): number {
  return Math.max(10, Math.round(size * 0.46));
}

const SLAB = "linear-gradient(180deg, var(--ui-app-tile-top), var(--ui-app-tile-bottom))";

const SURFACE: Record<AppTileState, CSSProperties> = {
  default: { background: SLAB, color: "var(--ui-app-tile-ink)" },
  disabled: { background: SLAB, color: "var(--ui-app-tile-ink)", opacity: 0.5 },
  active: {
    // The accent with a little light at the top, the slab's own highlight in the accent.
    background:
      "linear-gradient(180deg, color-mix(in oklab, var(--ui-accent) 86%, white), var(--ui-accent))",
    color: "var(--ui-accent-fg)",
  },
};

export interface AppTileIconProps {
  /** The registry glyph the app is drawn with, when it brings no monochrome image of its own. */
  glyph: string;
  /** The app's own image; drawn only when it is a monochrome SVG (`tint`). */
  image?: ImageIconSource | null | undefined;
  /** Edge of the tile, in px. */
  size?: number;
  state?: AppTileState;
  className?: string;
}

export function AppTileIcon({
  glyph,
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
      size={size}
      style={{ ...SURFACE[state], boxShadow: shadow }}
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

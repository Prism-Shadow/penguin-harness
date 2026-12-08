/**
 * An app's mark where it leads a row of the sidebar's app list: the app's line mark in a small
 * circle, the way a browser tab carries its site's favicon, sized to sit on the row's text line.
 * It stays quiet: the circle is a faint wash of the text colour around it (so it follows the row's
 * own ink, firmer on the selected row) and carries no colour of the app's; only the App Center
 * draws an app on its coloured tile (`AppTileIcon`). The mark inside is the bare form's
 * (`AppGlyphIcon`), so one app shows one mark on every surface.
 */
import { AppGlyphIcon } from "./app-glyph-icon";
import type { ImageIconSource } from "../image-icon/image-icon";

/** The mark's edge in a circle `size` px wide: inside the circle's inscribed square, never under 10px. */
export function appFaviconGlyphPx(size: number): number {
  return Math.max(10, Math.round(size * 0.62));
}

export interface AppFaviconIconProps {
  /** The registry glyph the app is drawn with, when it brings no monochrome image of its own. */
  glyph: string;
  /** Edge of the circle, in px. */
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

export function AppFaviconIcon({ glyph, size, appId, image, className = "" }: AppFaviconIconProps) {
  return (
    <span
      aria-hidden
      data-app-favicon=""
      data-app-id={appId}
      className={`flex shrink-0 items-center justify-center ${className}`}
      style={{
        width: size,
        height: size,
        // Round in every theme, Console's square corners included: the shape is the mark's.
        borderRadius: "50%",
        background: "color-mix(in oklab, currentColor 14%, transparent)",
      }}
    >
      <AppGlyphIcon glyph={glyph} image={image} size={appFaviconGlyphPx(size)} />
    </span>
  );
}

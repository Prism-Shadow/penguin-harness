/**
 * An app's line mark, bare: the form an app entry takes outside the App Center and the sidebar —
 * a dock's tabs, "+" menu and start page, the floating launcher's fan, a menu of apps. It has no
 * tile, no background and no colour of its own: it draws in the text colour around it, at the
 * size the surface's icon rung gives it, so a selected row's treatment is its selected state and
 * a dimmed row its unavailable one. These surfaces hold line icons besides the apps, so the app
 * keeps to their scale here: its line glyph is the same metaphor its artwork draws on the App
 * Center's tile (`AppTileIcon`) and the sidebar's round mark (`AppFaviconIcon`).
 *
 * What the mark is, in order: the app's own image when it is a monochrome SVG (`tint`), masked in
 * the text colour like a glyph; else the glyph (`glyph`, a registry path: a system app's page
 * glyph, else its artwork's), else the default app icon (`DEFAULT_APP_GLYPH`) — never a letter. A
 * coloured or raster image is not drawn — beside line glyphs it would be a blob — and an image
 * that fails to load falls back the same way.
 */
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { DEFAULT_APP_GLYPH } from "./default-app-icon";
import { ImageIcon, type ImageIconSource } from "../image-icon/image-icon";

export interface AppGlyphIconProps {
  /**
   * The registry glyph the app is drawn with, when it brings no monochrome image of its own;
   * absent, the default app icon.
   */
  glyph?: string | undefined;
  /** Edge of the mark, in px. */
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

export function AppGlyphIcon({
  glyph = DEFAULT_APP_GLYPH,
  size,
  appId,
  image,
  className = "",
}: AppGlyphIconProps) {
  const fallback = <GlyphIcon d={glyph} size={size} />;
  return (
    <span
      aria-hidden
      data-app-glyph=""
      data-app-id={appId}
      className={`flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      {image?.tint === true ? <ImageIcon icon={image} size={size} fallback={fallback} /> : fallback}
    </span>
  );
}

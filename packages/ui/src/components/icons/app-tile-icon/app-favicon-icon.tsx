/**
 * An app's mark where it leads a row of the sidebar's app list: the app's artwork on a small
 * disc, the way a browser tab carries its site's favicon, sized to sit on the row's text line. It
 * is the App Center tile at a row's size — the same tile material (`appTileMaterial`), the same
 * artwork in its compact drawing (the `fine` layers drop out, `AppArtSvg`), the tile's tight
 * shadow (`--ui-app-tile-shadow-sm`) — so one app is the same tile and the same drawing in the App
 * Center and in the sidebar, and only the shape tells them apart. The disc is round in every
 * theme, Console's square corners included: the shape is the mark's.
 *
 * An app with no artwork wears the default app icon. One that brings a full-colour icon shows it
 * filling the disc under the disc's own shadow, as on its tile (`ColorIconPicture`); one that
 * brings a monochrome SVG instead (or whose colour icon fails to load) shows that image in white on
 * the saturated tile its key picks, as on its tile (`markTileOf`).
 *
 * The disc keeps its colour on the selected row, whose own fill says which app is on screen; a
 * row that does not open dims it with the rest of the row.
 */
import { useState } from "react";
import { AppArtSvg } from "./app-art-svg";
import { appTileMaterial } from "./app-tile-material";
import { DEFAULT_APP_ART } from "./default-app-icon";
import { AppGlyphIcon } from "./app-glyph-icon";
import { markTileOf } from "./mark-tile";
import { ImageIcon, type ImageIconSource } from "../image-icon/image-icon";
import { ColorIconPicture, type ColorIconSource } from "./color-icon-picture";
import type { AppArt } from "./app-art";

/**
 * The share of the disc the artwork's grid fills: most of it, as large as a row's size allows,
 * its subject (the grid's 4–44) still inside the circle.
 */
export const APP_FAVICON_ART_FRACTION = 0.84;

/** The edge of the artwork's grid on a disc `size` px wide: where a line icon's box goes. */
export function appFaviconArtPx(size: number): number {
  return Math.round(size * APP_FAVICON_ART_FRACTION);
}

export interface AppFaviconIconProps {
  /** The app's artwork from the registry (`appArtOf`); absent, the default app's. */
  art?: AppArt | undefined;
  /** Edge of the disc, in px. */
  size: number;
  /**
   * The app's id, written on the mark (`data-app-id`) so one app can be found, and compared, on
   * every surface that draws it.
   */
  appId?: string | undefined;
  /** An app without artwork: its own image, drawn only when it is a monochrome SVG (`tint`). */
  image?: ImageIconSource | null | undefined;
  /** An app without artwork: its full-colour icon, filling the disc; before `image`. */
  colorImage?: ColorIconSource | null | undefined;
  className?: string;
}

/** The disc's shadow: the tile's tight one. */
const DISC_SHADOW = "var(--ui-app-tile-shadow-sm)";

export function AppFaviconIcon({
  art,
  size,
  appId,
  image,
  colorImage,
  className = "",
}: AppFaviconIconProps) {
  // The address that failed, not a flag: a new colour icon (a new revision) gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  const drawn = art ?? DEFAULT_APP_ART;
  const disc = { width: size, height: size, borderRadius: "50%", boxShadow: DISC_SHADOW };
  const color =
    art === undefined && colorImage != null && failed !== colorImage.url ? colorImage : null;
  if (color !== null) {
    return (
      <span
        aria-hidden
        data-app-favicon=""
        data-app-hue="white"
        data-app-id={appId}
        className={`block shrink-0 ${className}`}
        style={{ ...disc, ...appTileMaterial("white"), position: "relative", overflow: "hidden" }}
      >
        <ColorIconPicture icon={color} shadow={DISC_SHADOW} onError={() => setFailed(color.url)} />
      </span>
    );
  }
  const ownImage = art === undefined && image?.tint === true ? image : null;
  const tile = ownImage ? markTileOf(appId ?? ownImage.url) : drawn.tile;
  const artwork = <AppArtSvg art={drawn} size={size} fraction={APP_FAVICON_ART_FRACTION} compact />;
  return (
    <span
      aria-hidden
      data-app-favicon=""
      data-app-hue={tile}
      data-app-id={appId}
      className={`flex shrink-0 items-center justify-center ${className}`}
      style={{ ...disc, ...appTileMaterial(tile), overflow: "hidden" }}
    >
      {ownImage ? (
        // The artwork's whole box, as on the tile: the line icon's own margin is the grid's.
        <ImageIcon
          icon={ownImage}
          size={appFaviconArtPx(size)}
          fallback={<AppGlyphIcon size={appFaviconArtPx(size)} />}
        />
      ) : (
        artwork
      )}
    </span>
  );
}

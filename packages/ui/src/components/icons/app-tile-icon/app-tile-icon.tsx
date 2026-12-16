/**
 * An app's icon in the App Center: the app's artwork (`app-art.ts`) on its small tactile tile —
 * the launcher grid's tiles, its folders' previews and the folder dialog's rows, and the settings
 * rows that list an Agent's apps the way the App Center does — and a plugin's in the plugin market.
 * Every app shares the tile's shape and light, after a phone's home screen: each its own
 * full-colour icon, about half on a saturated tile with a white object and half on the white
 * tile with a vivid one, in the palette's fixed colours (`app-art-palette.ts`). The sidebar's app
 * rows draw the same artwork in a small disc (`AppFaviconIcon`); a dock and the floating launcher
 * draw the app's line glyph bare (`AppGlyphIcon`).
 *
 * The tile is the app icon shape (`AppIconShape`, whose corner scales with the size), filled by
 * the shared material (`appTileMaterial`), with `--ui-app-tile-shadow` — a top highlight, a
 * hairline and a soft drop — or, under 28px where a spread shadow would smear, the tight
 * `--ui-app-tile-shadow-sm`. The artwork covers the tile, its grid filling the middle four fifths
 * of the edge, as a phone's icon fills its mask; at the same 28px and up its object casts its
 * soft shadow on the tile, below it the object stays flat.
 *
 * An app with no artwork — one we do not ship — wears the default app icon (`DEFAULT_APP_ART`),
 * never a letter. When it brings a full-colour icon (`colorImage`), that picture fills the tile
 * under the tile's own shadow (`ColorIconPicture`), on the white tile; when it brings a monochrome
 * SVG instead (or its colour icon fails to load), that image is its mark, in white on a saturated
 * tile its key picks (`markTileOf`: its id, else the image's address), with the default app's line
 * glyph standing in should it fail.
 */
import { useState } from "react";
import { APP_ICON_PX, AppIconShape } from "../app-icon-shape/app-icon-shape";
import { AppArtSvg } from "./app-art-svg";
import { appTileMaterial } from "./app-tile-material";
import { DEFAULT_APP_ART } from "./default-app-icon";
import { AppGlyphIcon } from "./app-glyph-icon";
import { markTileOf } from "./mark-tile";
import { ImageIcon, type ImageIconSource } from "../image-icon/image-icon";
import { ColorIconPicture, type ColorIconSource } from "./color-icon-picture";
import type { AppArt } from "./app-art";

/** Below this edge (px) the tile drops its spread shadow for the tight one. */
const SMALL_TILE_PX = 28;

/** The share of the tile the artwork's 48-unit grid fills: four fifths, the rest its margin. */
export const APP_TILE_ART_FRACTION = 0.8;

/** The edge of the artwork's grid on a tile `size` px wide: where a line icon's box goes. */
export function appTileArtPx(size: number): number {
  return Math.round(size * APP_TILE_ART_FRACTION);
}

export interface AppTileIconProps {
  /** The app's artwork from the registry (`appArtOf`, `pluginArtOf`); absent, the default app's. */
  art?: AppArt | undefined;
  /**
   * The app's id, written on the tile (`data-app-id`) so one app can be found, and compared, on
   * every surface that draws it.
   */
  appId?: string | undefined;
  /** An app without artwork: its own image, drawn only when it is a monochrome SVG (`tint`). */
  image?: ImageIconSource | null | undefined;
  /** An app without artwork: its full-colour icon, filling the tile; before `image`. */
  colorImage?: ColorIconSource | null | undefined;
  /** Edge of the tile, in px. */
  size?: number;
  className?: string;
}

export function AppTileIcon({
  art,
  appId,
  image,
  colorImage,
  size = APP_ICON_PX,
  className = "",
}: AppTileIconProps) {
  // The address that failed, not a flag: a new colour icon (a new revision) gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  const drawn = art ?? DEFAULT_APP_ART;
  const shadow =
    size < SMALL_TILE_PX ? "var(--ui-app-tile-shadow-sm)" : "var(--ui-app-tile-shadow)";
  const color =
    art === undefined && colorImage != null && failed !== colorImage.url ? colorImage : null;
  if (color !== null) {
    return (
      <AppIconShape
        aria-hidden
        data-app-tile=""
        data-app-hue="white"
        data-app-id={appId}
        size={size}
        style={{
          ...appTileMaterial("white"),
          position: "relative",
          overflow: "hidden",
          boxShadow: shadow,
        }}
        className={className}
      >
        <ColorIconPicture icon={color} shadow={shadow} onError={() => setFailed(color.url)} />
      </AppIconShape>
    );
  }
  const ownImage = art === undefined && image?.tint === true ? image : null;
  const tile = ownImage ? markTileOf(appId ?? ownImage.url) : drawn.tile;
  const artwork = (
    <AppArtSvg
      art={drawn}
      size={size}
      fraction={APP_TILE_ART_FRACTION}
      lift={size >= SMALL_TILE_PX}
    />
  );
  return (
    <AppIconShape
      aria-hidden
      data-app-tile=""
      data-app-hue={tile}
      data-app-id={appId}
      size={size}
      style={{ ...appTileMaterial(tile), overflow: "hidden", boxShadow: shadow }}
      className={`flex items-center justify-center ${className}`}
    >
      {ownImage ? (
        // A line icon's box carries its own margin (2 of 24 units, as the grid's 4 of 48), so the
        // image takes the artwork's whole box and lands at the drawings' optical size.
        <ImageIcon
          icon={ownImage}
          size={appTileArtPx(size)}
          fallback={<AppGlyphIcon size={appTileArtPx(size)} />}
        />
      ) : (
        artwork
      )}
    </AppIconShape>
  );
}

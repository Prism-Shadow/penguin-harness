/**
 * A cover: the 16:9 box a showcase card, the selected carousel and a product page lead with.
 *
 * A subject whose own UI is distinctive may wear a real screenshot of it (`shot`, opt-in). The
 * screenshot fills the frame — cropped to it, its top edge kept, under a hairline edge — with
 * nothing drawn around it; one that does not load gives way to the icon cover, so a broken
 * picture never shows.
 *
 * Every other subject wears its app icon, large and centred on a soft field tinted with the
 * icon's own key colour — the way an app store fronts an app with no screenshot by its icon, never
 * by a monochrome glyph. Which icon, in order:
 *
 * - **a drawing** (`drawing`, the URL of a finished full-colour picture that needs no tile, such as
 *   the ones our apps wear in the Web App): it stands free on the calm untinted field;
 * - **our artwork** (`art`, a plugin we ship, from the icon registry): the full-colour icon on
 *   its tile, the field tinted with its hue;
 * - **the subject's full-colour icon** (`colorIcon`, the one its maker drew to fill a tile): it
 *   fills the tile, on the calm untinted field; one that fails to load gives way to what follows;
 * - **the subject's own picture** (`icon`, a raster or coloured image): the finished mark fills
 *   the tile, on the calm untinted field;
 * - **its own monochrome SVG** (`icon` with `tint`): its mark in white on the saturated tile its
 *   address picks (`markTileOf`), the field tinted with that tile's hue, as the App Center draws
 *   a third party's line icon;
 * - **nothing, or an image that fails to load**: the default app icon (`DEFAULT_APP_ART`).
 *
 * The box keeps its ratio and measures itself (container units), so the tile keeps its proportion
 * from a rail thumbnail to a page hero.
 *
 * Shared by the Web App and the public sites: the look is showcase.css, which names no palette of
 * either and which each host's stylesheet imports (theme.css, site.css) together with its map of
 * the `--showcase-*` properties onto its own tokens. The icon's colours are the icon's own
 * (`app-art-palette.ts`), the same on both. A `ui-showcase` host (hooks.ts).
 */
import { useState, type CSSProperties } from "react";
import type { ShowcaseTileWrapper } from "./product-page";
import { ImageIcon, type ImageIconSource } from "../icons/image-icon/image-icon";
import { AppArtSvg } from "../icons/app-tile-icon/app-art-svg";
import { appArtHue, type AppArt } from "../icons/app-tile-icon/app-art";
import { appTileMaterial } from "../icons/app-tile-icon/app-tile-material";
import { APP_TILE_ART_FRACTION } from "../icons/app-tile-icon/app-tile-icon";
import { DEFAULT_APP_ART } from "../icons/app-tile-icon/default-app-icon";
import { AppGlyphIcon } from "../icons/app-tile-icon/app-glyph-icon";
import { markTileHue, markTileOf, type MarkTile } from "../icons/app-tile-icon/mark-tile";
import { ColorIconPicture, type ColorIconSource } from "../icons/app-tile-icon/color-icon-picture";

export interface CoverProps {
  /** A finished drawing that stands on the field without a tile: before every other icon. */
  drawing?: string | null | undefined;
  /** Our artwork for the subject (`pluginArtOf`): drawn in preference to any image. */
  art?: AppArt | null | undefined;
  /** The subject's own icon, when it has no artwork of ours; absent, null or broken, the default. */
  icon?: ImageIconSource | null;
  /** The subject's full-colour icon, when it has no artwork of ours: drawn before `icon`. */
  colorIcon?: ColorIconSource | null;
  /**
   * A real screenshot of the subject's UI, worn in place of the icon; absent, null or broken, the
   * icon stands. `eager` loads it at once (a page's hero), else lazily.
   */
  shot?: { src: string; eager?: boolean } | null;
  /** A decorated icon takes the place of a screenshot, in the same field. */
  wrapTile?: ShowcaseTileWrapper | undefined;
  className?: string;
}

/** An artwork's icon filling the cover's tile: the tile's material, the drawing over it. */
function ArtTile({ art }: { art: AppArt }) {
  return (
    <span
      className="showcase-art-tile"
      data-part="tile"
      data-kind="app"
      data-app-hue={art.tile}
      style={appTileMaterial(art.tile)}
    >
      <AppArtSvg art={art} size="fill" fraction={APP_TILE_ART_FRACTION} lift />
    </span>
  );
}

/** A third party's monochrome icon: its mark in white on the saturated tile its address picks. */
function MarkTileArt({ tile, image }: { tile: MarkTile; image: ImageIconSource }) {
  return (
    <span
      className="showcase-art-tile"
      data-part="tile"
      data-kind="app"
      data-app-hue={tile}
      style={appTileMaterial(tile)}
    >
      {/* A line icon's own margin is the grid's, so the mask takes the grid's box. */}
      <span className="showcase-art-mask">
        <ImageIcon icon={image} size="fill" fallback={<AppGlyphIcon size={24} />} />
      </span>
    </span>
  );
}

export function Cover({
  drawing,
  art,
  icon,
  colorIcon,
  shot,
  wrapTile,
  className = "",
}: CoverProps) {
  // The src that failed, not a flag: a new screenshot or picture gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  // Apart, so a colour icon that failed stays failed while the picture after it is tried.
  const [colorFailed, setColorFailed] = useState<string | null>(null);
  if (!wrapTile && shot != null && shot.src !== "" && failed !== shot.src) {
    return (
      <div
        className={`showcase showcase-cover ui-showcase ${className}`}
        data-part="cover"
        data-kind="shot"
      >
        <img
          className="showcase-cover-shot"
          data-part="shot"
          src={shot.src}
          alt=""
          loading={shot.eager ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          onError={() => setFailed(shot.src)}
        />
      </div>
    );
  }
  const color =
    art == null && colorIcon != null && colorFailed !== colorIcon.url ? colorIcon : null;
  const picture =
    color ?? (art == null && icon != null && !icon.tint && failed !== icon.url ? icon : null);
  const failPicture = (url: string) => (url === color?.url ? setColorFailed(url) : setFailed(url));
  const drawn = art ?? DEFAULT_APP_ART;
  const mark = art == null && picture === null && icon?.tint === true ? icon : null;
  const markTile = mark === null ? null : markTileOf(mark.url);
  const hue = markTile === null ? appArtHue(drawn) : markTileHue(markTile);
  const field: CSSProperties | undefined =
    picture === null && !drawing ? ({ "--showcase-cover-hue": hue } as CSSProperties) : undefined;
  const tile = drawing ? (
    <img
      className="showcase-art-drawing"
      data-part="tile"
      data-kind="drawing"
      src={drawing}
      alt=""
    />
  ) : picture !== null ? (
    // A picture icon is already a finished mark: it fills the tile, as an app icon does.
    <span className="showcase-art-tile" data-part="tile" data-kind="picture">
      <ColorIconPicture key={picture.url} icon={picture} onError={() => failPicture(picture.url)} />
    </span>
  ) : markTile !== null && mark !== null ? (
    <MarkTileArt tile={markTile} image={mark} />
  ) : (
    <ArtTile art={drawn} />
  );
  return (
    <div
      className={`showcase showcase-cover ui-showcase ${className}`}
      data-part="cover"
      data-kind={drawing ? "drawing" : picture === null ? "icon" : "picture"}
      style={field}
    >
      <div className="showcase-art" data-part="art" aria-hidden>
        {wrapTile ? wrapTile(tile) : tile}
      </div>
    </div>
  );
}

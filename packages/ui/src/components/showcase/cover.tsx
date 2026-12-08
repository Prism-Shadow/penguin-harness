/**
 * A cover: the 16:9 box a showcase card, the selected carousel and a product page lead with.
 *
 * Every subject wears the same one (2026-12-08): one calm, uniform field — the theme's muted
 * surface, the same for every plugin — with the subject's icon on a tile in the middle. No hue
 * per subject, no motif, no corner mark and no picture: a row of covers reads as one calm band
 * in which only the icons differ, a plugin nobody made a picture for looks exactly like one that
 * has, and the cover is drawn here from nothing but the icon, so it shows offline and in every
 * theme. A subject without an icon, or whose icon does not load, gets the uniform plugin glyph
 * on the same tile; a picture icon (a raster, not a line glyph) fills the tile. Screenshots are
 * not covers: a product page shows them in its gallery.
 *
 * The box keeps its ratio and measures itself (container units), so the tile keeps its
 * proportion from a rail thumbnail to a page hero.
 *
 * Shared by the Web App and the public sites: the look is showcase.css, which names no palette
 * of either and which each host's stylesheet imports (theme.css, site.css) together with its map
 * of the `--showcase-*` properties onto its own tokens. A `ui-showcase` host (hooks.ts).
 */
import { ICONS } from "../icons/icons";
import { ImageIcon, type ImageIconSource } from "../icons/image-icon/image-icon";

export interface CoverProps {
  /** The subject's icon, on the tile; absent, null or broken, the plugin glyph stands there. */
  icon?: ImageIconSource | null;
  className?: string;
}

const PUZZLE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
    <path d={ICONS.puzzle} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Cover({ icon, className = "" }: CoverProps) {
  return (
    <div className={`showcase showcase-cover ui-showcase ${className}`} data-part="cover">
      <div className="showcase-art" data-part="art" aria-hidden>
        <span className="showcase-art-tile" data-part="tile">
          {icon != null && !icon.tint ? (
            // A picture icon is already a finished mark: it fills the tile, as an app icon does.
            <span className="showcase-art-picture">
              <ImageIcon
                icon={icon}
                size="fill"
                fallback={<span className="showcase-art-icon">{PUZZLE}</span>}
              />
            </span>
          ) : (
            <span className="showcase-art-icon">
              <ImageIcon icon={icon} size="fill" fallback={PUZZLE} />
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

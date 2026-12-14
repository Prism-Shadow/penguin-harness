/**
 * What a new tab shows when no homepage is set: a few common sites, each a tile that opens it in
 * the tab. The page under it stays `about:blank`; the panel draws this over the empty slot, the
 * same way it draws a crashed page's notice.
 *
 * Each tile is the site's own icon, which this server reads from the site and keeps
 * (server/site-icons.ts): the page loads it from the app's own server, never from the site or a
 * third party, and the server asks only the sites listed here. The icon sits on a white plate
 * in every theme, as a browser's new-tab page draws favicons, so a dark mark (a code host's
 * black logo) reads on a dark panel too. Where no icon can be had — the site cannot be reached,
 * or answers no image — the tile is the glyph of what the site is for (browser-start-sites.ts),
 * never a letter of its name; the name is under it and the address in the tile's hint.
 */
import { GlyphIcon, ICON_SIZE, ImageIcon } from "@prismshadow/penguin-ui";
import { siteIconUrl } from "./api";
import { S } from "./strings";

export function NewTabPage({ onOpen }: { onOpen: (url: string) => void }) {
  return (
    <div
      data-testid="builtin-browser-start-page"
      className="@container flex h-full items-center justify-center overflow-y-auto p-6"
    >
      <nav aria-label={S.builtinBrowser.startPage.label}>
        {/* Six in a row where the panel holds them, else two even rows of three. */}
        <ul className="grid grid-cols-3 gap-2 @2xl:grid-cols-6">
          {START_PAGE_SITES.map((site) => {
            const name = S.builtinBrowser.startPage.sites[site.id];
            return (
              <li key={site.id}>
                <button
                  type="button"
                  data-tooltip={new URL(site.url).host}
                  data-tooltip-extra
                  onClick={() => onOpen(site.url)}
                  className="flex w-24 flex-col items-center gap-2 rounded-lg px-1.5 py-3 transition-colors duration-150 hover:bg-surface-muted"
                >
                  <span
                    aria-hidden
                    className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-icon-plate ring-1 ring-line-muted"
                  >
                    <ImageIcon
                      icon={{ url: siteIconUrl(site.id), tint: false }}
                      size={ICON_SIZE.siteTile}
                      fallback={
                        // Covers the white plate: the glyph stands on the theme's own surface.
                        <span
                          data-site-glyph=""
                          className="absolute inset-0 flex items-center justify-center rounded-lg bg-canvas text-fg-muted ring-1 ring-line-muted"
                        >
                          <GlyphIcon d={site.glyph} size={ICON_SIZE.sectionMark} />
                        </span>
                      }
                    />
                  </span>
                  <span className="line-clamp-2 max-w-full text-center text-xs text-fg">
                    {name}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

export { START_PAGE_SITES } from "./browser-start-sites";
import { START_PAGE_SITES } from "./browser-start-sites";

export type { StartPageSiteId } from "./browser-start-sites";

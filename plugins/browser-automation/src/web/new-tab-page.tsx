/**
 * What a new tab shows when no homepage is set: a few common sites, each an outline button that
 * opens it in the tab. The page under it stays `about:blank`; the panel draws this over the empty
 * slot, the same way it draws a crashed page's notice.
 *
 * Each site wears its own icon, which this server reads from the site and keeps
 * (server/site-icons.ts): the page loads it from the app's own server, never from the site or a
 * third party, and the server asks only the sites listed here. The icon sits on a white plate
 * in every theme, as a browser's new-tab page draws favicons, so a dark mark (a code host's
 * black logo) reads on a dark panel too. Where no icon can be had — the site cannot be reached,
 * or answers no image — the site wears the glyph of what it is for (browser-start-sites.ts),
 * never a letter of its name; the name is beside it and the address in the button's tooltip.
 */
import { useState } from "react";
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import { siteIconUrl } from "./api";
import { S } from "./strings";

/** The site's icon from this server, or its glyph when the icon does not load. */
function SiteIcon({ id, glyph }: { id: string; glyph: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      // ui-allow hand-svg: the drawing is data, the path that browser-start-sites.ts holds for the site
      <svg
        data-site-glyph=""
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="text-muted-foreground"
      >
        <path d={glyph} />
      </svg>
    );
  }
  return (
    // ui-allow hand-box: a white plate in every theme, for a picture that a site drew for white
    <span
      aria-hidden
      // The plate's white is browser.css's (`browser-site-plate`): a site's own favicon is drawn
      // for a white page, so it stays white in both themes, apart from the app's tokens.
      className="browser-site-plate flex size-5 shrink-0 items-center justify-center rounded-sm p-px ring-1 ring-border"
    >
      <img
        src={siteIconUrl(id)}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-contain"
      />
    </span>
  );
}

export function NewTabPage({ onOpen }: { onOpen: (url: string) => void }) {
  return (
    <div
      data-testid="builtin-browser-start-page"
      className="@container flex h-full items-center justify-center overflow-y-auto p-6"
    >
      <nav aria-label={S.builtinBrowser.startPage.label}>
        {/* Three in a row where the panel holds them, else two. */}
        <ul className="grid grid-cols-2 gap-2 @md:grid-cols-3">
          {START_PAGE_SITES.map((site) => (
            <li key={site.id}>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="lg"
                      className="w-full justify-start"
                      onClick={() => onOpen(site.url)}
                    />
                  }
                >
                  <SiteIcon id={site.id} glyph={site.glyph} />
                  {S.builtinBrowser.startPage.sites[site.id]}
                </TooltipTrigger>
                <TooltipContent>{new URL(site.url).host}</TooltipContent>
              </Tooltip>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export { START_PAGE_SITES } from "./browser-start-sites";
import { START_PAGE_SITES } from "./browser-start-sites";

export type { StartPageSiteId } from "./browser-start-sites";

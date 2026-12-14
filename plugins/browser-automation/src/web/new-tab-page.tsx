/**
 * What a new tab shows when no homepage is set: a few common sites, each an outline button that
 * opens it in the tab. The page under it stays `about:blank`; the panel draws this over the empty
 * slot, the same way it draws a crashed page's notice.
 *
 * Each site wears its brand's mark in the brand's colour, drawn from data the panel ships
 * (browser-start-sites.ts) rather than its favicon: nothing is fetched to draw the page, so it
 * looks the same offline and asks no site anything before the user picks it. A site without a
 * mark wears a globe. The address is the button's tooltip, since only the name is on screen.
 */
import { GlobeIcon } from "lucide-react";
import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import { S } from "./strings";
import { START_PAGE_SITES, type StartPageSiteMark } from "./browser-start-sites";

/**
 * The brand's own colour, or the text colour for a brand so dark or so light that it would vanish
 * on one of the two modes (GitHub, Wikipedia).
 */
function markColor(hex: string): string {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.03 || luminance > 0.8 ? "currentColor" : `#${hex}`;
}

function SiteMark({ mark }: { mark: StartPageSiteMark | null }) {
  if (mark === null) return <GlobeIcon aria-hidden className="text-muted-foreground" />;
  return (
    <svg viewBox="0 0 24 24" fill={markColor(mark.hex)} aria-hidden data-site-mark>
      <path d={mark.path} />
    </svg>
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
                  <SiteMark mark={site.mark} />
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

export type { StartPageSiteId } from "./browser-start-sites";

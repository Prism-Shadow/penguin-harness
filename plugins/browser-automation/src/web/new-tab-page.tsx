/**
 * What a new tab shows when no homepage is set: a few common sites, each an outline button that
 * opens it in the tab. The page under it stays `about:blank`; the panel draws this over the empty
 * slot, the same way it draws a crashed page's notice.
 *
 * Each site wears a monogram (the kit's `Avatar` fallback) rather than its favicon: nothing is
 * fetched to draw the page, so it looks the same offline and asks no site anything before the
 * user picks it. The address is the button's tooltip, since only the name is on screen.
 */
import {
  Avatar,
  AvatarFallback,
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";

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
                  <Avatar size="sm" aria-hidden>
                    <AvatarFallback>{site.monogram}</AvatarFallback>
                  </Avatar>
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

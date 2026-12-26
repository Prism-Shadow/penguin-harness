/**
 * What the Plugins list and a plugin's page share from the plugin market: a plugin's cover (its
 * screenshot, else its app icon), its icon (its package's,
 * else the document's raster icon for a plugin that is not bundled), the routed link a shared
 * showcase part takes as `href` + `onOpen`, and the site's two button looks for the actions
 * beside a cover.
 *
 * The showcase parts read their palette from `.site-ui` (packages/ui site.css): every one of
 * them on this site sits inside an element with that class.
 */
import type { MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { Cover } from "@prismshadow/penguin-ui/site";
import { DEFAULT_DRAWING, pluginDrawing } from "../../lib/app-drawings";
import { pluginAssetUrl } from "../../lib/community-assets";
import { listState } from "../../lib/hub/back";
import type { PluginSummary } from "../../lib/hub/types";

const BASE = import.meta.env.BASE_URL.replace(/\/+$/, "");

/** The site's primary action (the hero's Download), at the size a cover's text block takes. */
export const PRIMARY_ACTION =
  "inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-gray-900 px-4 text-sm font-medium text-white transition-colors hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white";

/** The site's secondary action: the same box, outlined. */
export const SECONDARY_ACTION =
  "inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-4 text-sm font-medium text-gray-900 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800";

/** A plugin's icon: its package's own, else the one the curation document names, else none. */
export function pluginIcon(plugin: PluginSummary): PluginSummary["icon"] {
  if (plugin.icon !== undefined) return plugin.icon;
  return plugin.marketIcon === undefined
    ? undefined
    : { url: pluginAssetUrl(plugin.marketIcon), tint: false };
}

/**
 * A plugin's cover: for a plugin whose curation opts in, a real screenshot of its UI (`full` on
 * its page, else the small rendition); else its icon, large on the field: the product's drawing for
 * a plugin we ship (by its package name), a third party's own icon on a tile, else the puzzle
 * piece. A screenshot that does not load gives way to the icon.
 */
export function PluginCover({ plugin, full = false }: { plugin: PluginSummary; full?: boolean }) {
  const shot = plugin.coverShot;
  const path = shot === undefined ? undefined : full ? shot.src : (shot.thumb ?? shot.src);
  const icon = pluginIcon(plugin);
  return (
    <Cover
      drawing={pluginDrawing(plugin.packageName) ?? (icon ? null : DEFAULT_DRAWING)}
      icon={icon}
      shot={path === undefined ? null : { src: pluginAssetUrl(path), eager: full }}
    />
  );
}

/**
 * A hub entry's link for a shared part that takes `href` and `onOpen`: the address under the
 * site's base, and a handler that routes a plain click in the app with the list's address in the
 * history state, so the entry page's back control returns to the list as it was left
 * (lib/hub/back.ts). A modifier or middle click is the browser's.
 */
export function useEntryLink(): (to: string) => {
  href: string;
  onOpen: (event: MouseEvent<HTMLElement>) => void;
} {
  const navigate = useNavigate();
  const location = useLocation();
  return (to) => ({
    href: `${BASE}${to}`,
    onOpen: (event) => {
      const plain =
        event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
      if (event.defaultPrevented || !plain) return;
      event.preventDefault();
      void navigate(to, { state: listState(location) });
    },
  });
}

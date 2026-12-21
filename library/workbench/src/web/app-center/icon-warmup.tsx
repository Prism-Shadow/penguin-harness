/**
 * Fetches the App Center's app icons soon after the shell starts, so its cards find their
 * pictures in the page's image cache instead of starting their requests when the grid mounts
 * (app-center-page.tsx holds the grid until its icons have loaded; this keeps that wait short).
 * The set is the tile form of every app drawing we ship (the kit's `APP_ICON_FILES`, by app id:
 * the system apps, the session tools, our plugins' workbenches) and the default app icon, about
 * twenty small SVGs (about 20 KB), fetched as the shell mounts, so a first visit straight to the
 * App Center has them by the time its list arrives, and cached for good once fetched.
 * Plugins' own icons (the market's) are not warmed.
 */
import { useEffect } from "react";
import { APP_ICON_FILES } from "@prismshadow/penguin-kit";

/** The tile form of each app drawing: no plugin's (`@…`), no small form (`…flat`, `…disc`). */
const TILES = Object.entries(APP_ICON_FILES)
  .filter(([key]) => !key.startsWith("@") && !/(flat|disc)$/.test(key))
  .map(([, [url]]) => url);

export function IconWarmup() {
  useEffect(() => {
    for (const url of TILES) new Image().src = url;
  }, []);
  return null;
}

/**
 * Inlines our own apps' icons into the Web App's bundle, so the App Center, the dock and the
 * sidebar draw them with no request at all: the tile form and the small (flat) form of every app
 * drawing we ship, the system apps, the session tools, our plugins' workbenches and the default
 * app icon, as `data:` URLs. The kit's `AppIcon` reads its drawings from `APP_ICON_FILES`, so this
 * swaps those entries' file URLs for the inlined ones before the first render (main.tsx imports
 * it first). About 40 small SVGs, which compress to under 5 KB together because they share most
 * of their structure.
 *
 * Plugins' own drawings (`@penguinharness--…`), the ideas' (`idea--…`) and the round disc form stay
 * files, fetched when first drawn: the plugin market and the "Create with AI" dialogs draw many of
 * them, and few pages draw any.
 */
import { APP_ICON_FILES } from "@prismshadow/penguin-kit";

const OURS = import.meta.glob<string>(
  ["../../../kit/src/assets/app-icons/*.svg", "!**/@*", "!**/idea--*", "!**/*.disc.svg"],
  { eager: true, query: "?raw", import: "default" },
);

for (const path in OURS) {
  const [stem, , form = ""] = path.slice(path.lastIndexOf("/") + 1, -4).split(".");
  const entry = APP_ICON_FILES[stem + form];
  if (entry) entry[0] = `data:image/svg+xml,${encodeURIComponent(OURS[path]!)}`;
}

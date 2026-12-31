/**
 * Inlines our own apps' icons into the Web App's bundle, so the App Center, the dock and the
 * sidebar draw them with no request at all: the system apps, the session tools, our plugins'
 * workbenches and the default app icon, as `data:` URLs. The kit's `AppIcon` reads its drawings from `APP_ICON_FILES`, so this
 * swaps those entries' file URLs for the inlined ones before the first render (main.tsx imports
 * it first). About 20 small SVGs, under 1.3 KB each.
 *
 * Plugins' own drawings (`@penguinharness--…`) and the ideas' (`idea--…`) come in a script of their
 * own beside the start (lib/drawings.ts): the plugin market and the "Create with AI" dialogs draw
 * many of them, and few pages draw any.
 */
import { APP_ICON_FILES } from "@prismshadow/penguin-kit";

const OURS = import.meta.glob<string>(
  ["../../../kit/src/assets/app-icons/*.svg", "!**/@*", "!**/idea--*"],
  { eager: true, query: "?raw", import: "default" },
);

for (const path in OURS) {
  const name = path.slice(path.lastIndexOf("/") + 1, -4);
  APP_ICON_FILES[name] = `data:image/svg+xml,${encodeURIComponent(OURS[path]!)}`;
}

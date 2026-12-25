/**
 * The drawings of our plugins (`@penguinharness--…`) and of the ideas to start from (`idea--…`), as
 * `data:` URLs in a script of their own (12 KB compressed): fetched beside the start and not with it
 * (lib/drawings-early.ts). A list that is drawn after it has every drawing in the same frame as the
 * words beside it. Before that, or if it can't be had, the kit's `AppIcon` fetches each file by
 * itself. The four that the suggested schedules wear come with their panel (schedule-suggestions.tsx).
 */
import { APP_ICON_FILES } from "@prismshadow/penguin-kit";

const DRAWINGS = import.meta.glob<string>(
  [
    "../../../kit/src/assets/app-icons/@*.svg",
    "../../../kit/src/assets/app-icons/idea--*.svg",
    "!**/idea--{daily-brief,weekly-review,follow-up,monitor}.svg",
  ],
  { eager: true, query: "?raw", import: "default" },
);

for (const path in DRAWINGS) {
  const name = path.slice(path.lastIndexOf("/") + 1, -4);
  APP_ICON_FILES[name] = `data:image/svg+xml,${encodeURIComponent(DRAWINGS[path]!)}`;
}

/**
 * No dot whose meaning lies only in its colour: a mark says what it means by its shape, a count or
 * a word (components/ui/corner-mark.tsx, the kit's `StatusIcon`). A small filled circle passes
 * only where the words beside it already say the state, or where it is part of a drawing; each such
 * file is named below with its reason, and a new one is a decision made in review.
 *
 * Reads the classes in the source of the app, every library's web half and every plugin's.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { expect, it } from "vitest";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));

/** Files that may draw a small circle: how many, and why it is not a bare dot. */
const EXPLAINED: Record<string, { most: number; why: string }> = {
  "library/organization/src/web/company/calendar-page.tsx": {
    most: 2,
    why: "the disc under an icon, and the end of the now line",
  },
  "library/session/src/web/chat/body/draft-view.tsx": {
    most: 1,
    why: "a machine's connection, beside its name",
  },
  "library/session/src/web/chat/body/session-tray.tsx": {
    most: 1,
    why: "a machine's connection, beside its name",
  },
  "library/session/src/web/chat/conversation-outline.tsx": {
    most: 2,
    why: "beside the words that say the turn is running",
  },
  "library/setting/src/web/background-controls.tsx": {
    most: 1,
    why: "a place in the picture's position grid, which its radio button names",
  },
  "library/setting/src/web/pages/chat/pictures.tsx": {
    most: 1,
    why: "a step's mark in the drawing of a run, whose name stands under it",
  },
  "library/setting/src/web/plugin-group-page.tsx": {
    most: 1,
    why: "beside the words of the group's state",
  },
  "packages/web/src/components/ui/corner-mark.tsx": {
    most: 1,
    why: "on a folded sidebar row's icon: the row's hint and its name say what waits",
  },
  // To go: a card is to say how many wait, and to wear a window for a running app.
  "library/workbench/src/web/app-center/app-tile.tsx": {
    most: 2,
    why: "a card's update and running marks, which its hint and its name put into words",
  },
  "library/trace/src/web/traces/timeline-chart.tsx": {
    most: 1,
    why: "the live end of a bar in a chart",
  },
};

/** The kit's dot, or a circle up to 2.5 units wide drawn by hand. */
const DOT_ELEMENT = /<StatusDot\b/g;
const ROUND = /\brounded-full\b/;
const SMALL = /(?:^|[\s"'`])size-(?:1|1\.5|2|2\.5)(?=$|[\s"'`])/;

function dots(source: string): number {
  const strings = source.match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) ?? [];
  const drawn = strings.filter((text) => ROUND.test(text) && SMALL.test(text)).length;
  return drawn + (source.match(DOT_ELEMENT)?.length ?? 0);
}

it("draws no small circle but the explained ones", () => {
  const files = execFileSync(
    "git",
    ["ls-files", "packages/web/src", "library/*/src/web/*", "plugins/*/src/web/*"],
    { cwd: REPO, encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => file.endsWith(".tsx") && !file.includes("/test/"));
  expect(files.length).toBeGreaterThan(300);
  const bare = files.flatMap((file) => {
    const found = dots(readFileSync(join(REPO, file), "utf8"));
    return found > (EXPLAINED[file]?.most ?? 0) ? [`${file}: ${found}`] : [];
  });
  expect(bare).toEqual([]);
});

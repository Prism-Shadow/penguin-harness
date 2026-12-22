/** How far the sidebar scrolls to show the open conversation: no further than it must. */
import { describe, expect, it } from "vitest";

import { leastScroll } from "../session-list/bring-into-view";

const view = { top: 80, bottom: 560, gap: 4 };
const row = (top: number) => ({ top, bottom: top + 26 });

describe("leastScroll", () => {
  it("leaves a row in view alone, at either edge too", () => {
    for (const top of [80, 300, 534]) expect(leastScroll(row(top), view)).toBe(0);
  });

  it("brings a row from below just above the bottom edge", () => {
    expect(leastScroll(row(1800), view)).toBe(1800 + 26 - 560);
  });

  it("brings a row from above just under the pinned heading, clear of the rule under it", () => {
    expect(leastScroll(row(-500), view)).toBe(-500 - 80 - 4);
  });

  it("shows the top of a row that is taller than the list", () => {
    expect(leastScroll({ top: 700, bottom: 1400 }, view)).toBe(700 - 80 - 4);
  });
});

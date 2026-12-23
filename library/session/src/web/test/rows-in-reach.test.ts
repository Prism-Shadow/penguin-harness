/**
 * Which rows of a long transcript are mounted (`rowsInReach`): decided from where rows really stand,
 * with a wider edge for letting go than for taking in, so a decision never undoes itself.
 */
import { describe, expect, it } from "vitest";
import {
  rowsInReach,
  type RowRoom,
} from "@prismshadow/penguin-library-session/web/chat/transcript-rows";

const VIEWPORT = 700;
/** Rows of many heights, with more space over a question than over a reply. */
const heights = Array.from({ length: 120 }, (_, i) =>
  i % 2 === 0 ? 60 + (i % 5) * 22.4 : 90 + ((i * 137) % 900) + 0.375,
);
const room: RowRoom = {
  count: heights.length,
  height: (i) => heights[i]!,
  spaceOver: (i) => (i === 0 ? 13.44 : i % 2 === 0 ? 17.92 : 13.44),
};
/** Where each row starts in the content. */
const tops: number[] = [];
let foot = 0;
for (let i = 0; i < room.count; i += 1) {
  tops.push(foot + room.spaceOver(i));
  foot = tops[i]! + room.height(i);
}
const all = { start: 0, end: room.count };
/** The rows for a view scrolled to `scrollTop`, counted from the first one mounted. */
const at = (scrollTop: number, held: { start: number; end: number }, letGo = true) =>
  rowsInReach(
    room,
    { index: held.start, top: tops[held.start]! - scrollTop },
    VIEWPORT,
    held,
    letGo,
  );

describe("rowsInReach", () => {
  it("comes to rest at once at every place, whichever way the reader came", () => {
    const restless: number[] = [];
    for (const step of [6, -6]) {
      const last = foot - VIEWPORT;
      let held = at(step > 0 ? 0 : last, all);
      for (let y = step > 0 ? 0 : last; y >= 0 && y <= last; y += step) {
        held = at(y, held);
        const again = at(y, held);
        if (again.start !== held.start || again.end !== held.end) restless.push(y);
      }
    }
    expect(restless).toEqual([]);
  });

  it("holds every row within 800 px of the screen and none further than 1200", () => {
    const wrong: string[] = [];
    let held = at(0, all);
    for (let y = 0; y <= foot - VIEWPORT; y += 40) {
      held = at(y, held);
      for (let i = 0; i < room.count; i += 1) {
        const off = Math.max(y - tops[i]! - heights[i]!, tops[i]! - y - VIEWPORT);
        const mounted = i >= held.start && i < held.end;
        if (mounted ? off > 1200 : off <= 800) wrong.push(`row ${i} at ${y}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("takes a row out only further away than it takes one in", () => {
    const held = at(20_000, all);
    const row = held.start;
    const edge = tops[row]! + heights[row]!;
    const without = { start: row + 1, end: held.end };
    expect(at(edge + 1199, held).start).toBe(row);
    expect(at(edge + 1201, held).start).toBe(row + 1);
    // Taken out there, it does not come back before the reader is 400 px nearer.
    expect(at(edge + 801, without).start).toBe(row + 1);
    expect(at(edge + 799, without).start).toBe(row);
  });

  it("only takes rows in while the view has not moved", () => {
    const held = at(10_000, all);
    const next = at(14_000, held, false);
    expect(next.start).toBe(held.start);
    expect(next.end).toBeGreaterThan(held.end);
  });

  it("goes to a place far away, above or below, without the rows between", () => {
    const low = at(foot - VIEWPORT, all);
    const high = at(0, low);
    expect(high.start).toBe(0);
    expect(high.end).toBeLessThan(low.start);
    const back = at(foot - VIEWPORT, high);
    expect(back.end).toBe(room.count);
    expect(back.start).toBeGreaterThan(high.end);
  });
});

// @vitest-environment jsdom
/**
 * The rooms of a reply drawn in part (reply-rooms.ts).
 *
 * - Given the tops of the blocks, each room reaches to the next top; a top that belongs to nothing
 *   on the page (0 where the others are far down, not a number) is refused with both its rooms.
 * - A block that joined while its page was left has no box, and none is made up for it: the block
 *   before it keeps no room either.
 * - A gap left and come back to is as tall as it was: blocks without a known room share what the
 *   known ones leave of it.
 * - What a block takes is guessed by its kind, within a quarter of the truth.
 * - Given a gap and any rooms at all, dividing it never makes a part taller than the gap.
 */
import { describe, expect, it } from "vitest";
import { guessRoom, roomsFrom, roomsInGap, splitGap, topsOf } from "../chat/reply-rooms";

describe("topsOf", () => {
  /** A reply 30,000 px above the window's top, with these children: [top in the reply, height]. */
  const reply = (...boxes: ([number, number] | "none" | "spacer")[]) => {
    const host = document.createElement("div");
    const rect = (top: number, height: number) => () => new DOMRect(0, top, 700, height);
    host.getBoundingClientRect = rect(-30_000, 30_500);
    for (const box of boxes) {
      const el = host.appendChild(document.createElement("p"));
      if (box === "spacer") el.dataset.replySpacer = "";
      const isPlaced = Array.isArray(box);
      el.getBoundingClientRect = isPlaced
        ? rect(box[0] - 30_000, box[1])
        : rect(0, +(box === "spacer") * 100);
    }
    return host;
  };

  it("gives a block without a box no place", () => {
    const tops = topsOf(reply([0, 40], [40, 50], "none"), [1, 1, 1], [])!;
    expect(tops).toEqual([0, 40, undefined]);
    expect(roomsFrom(tops, 30_500)).toEqual({ rooms: [40, undefined], refused: 0 });
  });

  it("counts a gap as one element, and a block by its own", () => {
    const gap = { from: 0, to: 5, px: 100 };
    const host = reply("spacer", [100, 40], [140, 40], [180, 20]);
    expect(topsOf(host, [1, 1, 1, 1, 1, 2, 1], [gap])).toEqual([
      30_000,
      undefined,
      undefined,
      undefined,
      undefined,
      100,
      180,
    ]);
    expect(topsOf(host, [1, 1, 1], [gap]), "not the blocks of this page").toBeNull();
  });
});

describe("roomsFrom", () => {
  it("measures each block to the next one", () => {
    expect(roomsFrom([0, 40, undefined, 200, 260], 300)).toEqual({
      rooms: [40, undefined, undefined, 60],
      refused: 0,
    });
  });

  it("refuses a block that has no place, and keeps the others", () => {
    expect(roomsFrom([0, 40, -29_000, 120, 160], 200)).toEqual({
      rooms: [40, undefined, undefined, 40],
      refused: 1,
    });
    expect(roomsFrom([100, 0, 140], 200)).toEqual({ rooms: [undefined, 140], refused: 1 });
    expect(roomsFrom([0, Number.NaN, 33_554_432, 90], 100).rooms).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("guessRoom", () => {
  // Measured in a column of 768px, the margin to the next block included.
  it.each([
    ["a heading", "## Part 7: the **harbour** office\n\n", 61],
    [
      "a paragraph",
      "Paragraph 7. Harbour pilots steer *lantern* boats past the **breakwater wall** while `tide.clock()` runs and nobody paints hulls on a windy day; see [the ledger](https://example.com/ledger) for every crate.\n\n",
      69,
    ],
    ["a list", "1. Numbered 7 one\n2. Numbered 7 two\n3. Numbered 7 three\n\n", 126],
    [
      "a list in a list",
      "- First point 7: pilots steer\n- Second point 7: clocks run\n  - Nested point 7: nobody paints\n- Last point 7: pages list\n\n",
      140,
    ],
    [
      "a table",
      "| Crate 7 | Weight | Owner |\n| --- | ---: | --- |\n| oysters | 12 | the harbour |\n| lanterns | 7 | the pilots |\n| ledgers | 3 | the clerk |\n\n",
      176,
    ],
    [
      "code",
      "```ts\nconst crate7 = harbour.find((c) => c.id === 7);\nledger.push(crate7);\n```\n\n",
      128,
    ],
  ])("is near what %s takes", (_, text, px) => {
    expect(guessRoom(text) / px).toBeGreaterThan(0.8);
    expect(guessRoom(text) / px).toBeLessThan(1.25);
  });
});

describe("roomsInGap", () => {
  const gap = { from: 1, to: 5, px: 500 };

  it("gives the unknown blocks what the known ones leave", () => {
    expect(
      roomsInGap(gap, [9, 100, undefined, 100, undefined], (i) => (i === 2 ? 20 : 40)),
    ).toEqual([100, 100, 100, 200]);
  });

  it("is as tall as the gap whatever is known", () => {
    for (const known of [[], [9, 100, 100, 100, 100], [9, 400, undefined, 400, undefined]]) {
      const sum = roomsInGap(gap, known, () => 50).reduce((all, px) => all + px, 0);
      expect(sum).toBeCloseTo(500);
    }
  });
});

describe("splitGap", () => {
  it("divides the room as the blocks are among one another", () => {
    const rooms = [100, 300, 200, 400];
    expect(splitGap({ from: 0, to: 4, px: 2000 }, 1, 3, (i) => rooms[i]!)).toEqual({
      over: { from: 0, to: 1, px: 200 },
      under: { from: 3, to: 4, px: 800 },
    });
  });

  it("stays within the gap whatever the rooms say", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const odd = [-30_000, 0, 30_000, 33_554_432, 1e-9];
    for (let run = 0; run < 2000; run += 1) {
      const count = 2 + Math.floor(random() * 30);
      const rooms = Array.from({ length: count }, () =>
        random() < 0.2 ? odd[Math.floor(random() * odd.length)]! : 20 + random() * 400,
      );
      const px = random() * 40_000;
      const from = Math.floor(random() * count);
      const to = from + 1 + Math.floor(random() * (count - from));
      const { over, under } = splitGap({ from: 0, to: count, px }, from, to, (i) => rooms[i]!);
      const parts = [over?.px ?? 0, under?.px ?? 0];
      expect(Math.min(...parts)).toBeGreaterThanOrEqual(0);
      expect(parts[0]! + parts[1]!).toBeLessThanOrEqual(px + 1e-6);
    }
  });
});

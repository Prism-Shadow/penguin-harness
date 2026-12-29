/**
 * The bottom dock's docked height (features/dock/bottom-dock-size.ts).
 *
 * - At every stored ratio the dock leaves the composer whole, however short the column.
 * - With room to spare, a large ratio stops at the ceiling: the composer plus a strip of messages
 *   to read, in which the launcher ball and its caption fit; a smaller ratio is drawn as stored.
 * - When the column runs short, the dock gives way first, down to its row of tabs, then the strip.
 * - Under a finger the strip gives way first and the dock keeps rows that can be hit.
 * - The ratio's own ceiling still caps a very tall column, and a fractional measurement never
 *   rounds the dock onto the composer.
 * - The largest height drawn is the maximum the boundary drag snaps against.
 */
import { describe, expect, it } from "vitest";
import {
  CONVERSATION_MIN_HEIGHT_PX,
  DOCK_BAR_HEIGHT_PX,
  DOCK_MIN_HEIGHT_PX,
  DOCK_RATIO_MAX,
  bottomDockHeight,
  bottomDockMaxHeight,
  type BottomDockSpace,
} from "@prismshadow/penguin-library-session/web/dock/bottom-dock-size";
import { launcherBounds } from "@prismshadow/penguin-library-session/web/dock/dock-launcher-state";

/** What a mouse points at, unless a scenario says otherwise. */
const touch = false;
/** A column with a toolbar of this height above the area the row and the dock share. */
const TOOLBAR = 45;
const COMPOSER = 142;

function column(host: number, composer = COMPOSER): BottomDockSpace {
  return { host, area: host - TOOLBAR, composer, touch };
}

describe("bottomDockHeight", () => {
  it("leaves the composer whole at every ratio, however short the column", () => {
    for (const host of [160, 240, 320, 480, 640, 800, 1080, 1440, 2160]) {
      for (const composer of [96, COMPOSER, 320]) {
        for (const ratio of [0.15, 0.4, 0.6, DOCK_RATIO_MAX]) {
          const space = column(host, composer);
          const height = bottomDockHeight(ratio, space);
          expect(height).toBeGreaterThanOrEqual(0);
          expect(height).toBeLessThanOrEqual(Math.max(0, space.area - composer));
        }
      }
    }
  });

  it("stops a large ratio where the composer and a strip of messages keep their room", () => {
    const space = column(800);
    expect(bottomDockHeight(DOCK_RATIO_MAX, space)).toBe(
      space.area - COMPOSER - CONVERSATION_MIN_HEIGHT_PX,
    );
  });

  it("draws a ratio under the ceiling as stored", () => {
    expect(bottomDockHeight(0.4, column(800))).toBe(320);
  });

  it("keeps a strip the launcher ball and its caption fit in whole", () => {
    const { min, max } = launcherBounds(CONVERSATION_MIN_HEIGHT_PX);
    expect(max).toBeGreaterThanOrEqual(min);
  });

  it("gives way before the conversation does, down to its row of tabs", () => {
    const left = (room: number) => {
      const space: BottomDockSpace = {
        host: 600,
        area: COMPOSER + room,
        composer: COMPOSER,
        touch,
      };
      const dock = bottomDockHeight(0.4, space);
      return { dock, strip: room - dock };
    };
    // Room for the strip and part of a dock: the dock is short, the strip whole.
    expect(left(CONVERSATION_MIN_HEIGHT_PX + 90)).toEqual({
      dock: 90,
      strip: CONVERSATION_MIN_HEIGHT_PX,
    });
    // Less than that: the row of tabs stays, and the strip takes the rest.
    expect(left(CONVERSATION_MIN_HEIGHT_PX)).toEqual({
      dock: DOCK_BAR_HEIGHT_PX,
      strip: CONVERSATION_MIN_HEIGHT_PX - DOCK_BAR_HEIGHT_PX,
    });
    // Not even room for the tabs: the dock takes what there is.
    expect(left(30)).toEqual({ dock: 30, strip: 0 });
    // A composer taller than the area: nothing is left for the dock.
    const none: BottomDockSpace = { host: 600, area: COMPOSER - 10, composer: COMPOSER, touch };
    expect(bottomDockHeight(0.4, none)).toBe(0);
  });

  it("keeps rows a finger can hit on a touch screen, and lets the strip give way there", () => {
    const phone = (room: number) =>
      bottomDockHeight(0.4, { host: 568, area: COMPOSER + room, composer: COMPOSER, touch: true });
    expect(phone(CONVERSATION_MIN_HEIGHT_PX)).toBe(DOCK_MIN_HEIGHT_PX);
    expect(phone(90)).toBe(90);
  });

  it("still caps a very tall column at the ratio's ceiling", () => {
    expect(bottomDockHeight(DOCK_RATIO_MAX, column(4000))).toBe(Math.floor(DOCK_RATIO_MAX * 4000));
  });

  it("never rounds a fractional measurement onto the composer", () => {
    const space: BottomDockSpace = { host: 800.5, area: 755.6, composer: COMPOSER, touch };
    const height = bottomDockHeight(DOCK_RATIO_MAX, space);
    expect(height).toBeLessThanOrEqual(space.area - COMPOSER - CONVERSATION_MIN_HEIGHT_PX);
  });
});

describe("bottomDockMaxHeight", () => {
  it("is the largest height drawn, the one the boundary drag snaps against", () => {
    for (const host of [320, 800, 1440, 4000]) {
      const space = column(host);
      expect(bottomDockHeight(DOCK_RATIO_MAX, space)).toBe(bottomDockMaxHeight(space));
    }
  });
});

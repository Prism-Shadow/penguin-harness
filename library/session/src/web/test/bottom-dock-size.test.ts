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
 * - An open find bar's line is taken from the strip, not from the dock, while the launcher fits.
 * - The largest height drawn is the maximum the boundary drag snaps against.
 * - The CSS the dock's box follows the window with says the same height, and its text does not
 *   change with the window (a new text would start the dock's motion).
 * - The page's foot: its text gives way first, down to a line; then the foot takes the room down to
 *   the dock's row of tabs, under a finger to its minimum; only then does it scroll. In every column
 *   the dock and the foot fit in it together.
 */
import { describe, expect, it } from "vitest";
import {
  CONVERSATION_MIN_HEIGHT_PX,
  DOCK_BAR_HEIGHT_PX,
  DOCK_MIN_HEIGHT_PX,
  DOCK_TOUCH_MIN_HEIGHT_PX,
  DOCK_RATIO_MAX,
  bottomDockHeight,
  bottomDockHeightCss,
  bottomDockMaxHeight,
  footLimits,
  type BottomDockSpace,
} from "@prismshadow/penguin-library-session/web/dock/bottom-dock-size";
import { launcherBounds } from "@prismshadow/penguin-library-session/web/dock/dock-launcher-state";
import { LAUNCHER_BODY_MIN_HEIGHT } from "@prismshadow/penguin-library-session/web/dock/launcher-geometry";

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

  it("stays where it is as a find bar opens over the messages", () => {
    const space = column(800);
    const height = bottomDockHeight(DOCK_RATIO_MAX, space);
    expect(bottomDockHeight(DOCK_RATIO_MAX, { ...space, area: space.area - 45, find: 45 })).toBe(
      height,
    );
    // A bar so tall that the launcher would no longer fit: the dock gives the rest.
    const tall = 160;
    const strip = CONVERSATION_MIN_HEIGHT_PX - LAUNCHER_BODY_MIN_HEIGHT;
    expect(
      bottomDockHeight(DOCK_RATIO_MAX, { ...space, area: space.area - tall, find: tall }),
    ).toBe(height - (tall - strip));
  });

  it("keeps rows a finger can hit on a touch screen, and lets the strip give way there", () => {
    const phone = (room: number) =>
      bottomDockHeight(0.4, { host: 568, area: COMPOSER + room, composer: COMPOSER, touch: true });
    // The Files panel's tabs, folder and search field are 131 px of it: one of its rows is whole.
    expect(phone(300)).toBe(DOCK_TOUCH_MIN_HEIGHT_PX);
    // A lower area leaves the rest of it as much, down to the minimum a mouse has too.
    expect(phone(2 * DOCK_TOUCH_MIN_HEIGHT_PX - 20 - COMPOSER)).toBe(DOCK_TOUCH_MIN_HEIGHT_PX - 20);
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

describe("bottomDockHeightCss", () => {
  /** What the browser makes of the text in an area this tall. */
  const drawn = (css: string, area: number): number =>
    new Function(
      "min",
      "max",
      "round",
      `return ${css.replace(/100%/g, String(area)).replace(/px/g, "")}`,
    )(Math.min, Math.max, (a: number | null, b: number, step?: number) =>
      step ? Math.floor(b) : Math.round(a!),
    ) as number;

  it("draws the height the px rule gives, at every size of the window", () => {
    for (const touch of [false, true])
      for (const find of [0, 45])
        for (const composer of [96, COMPOSER, 320])
          for (const ratio of [0.15, 0.4, 0.6, DOCK_RATIO_MAX])
            for (let host = 160; host <= 2160; host += 7) {
              const space = { ...column(host - find, composer), host, find, touch };
              const css = bottomDockHeightCss(ratio, space).replace("down,", "null,");
              expect(drawn(css, space.area), `${host} ${composer} ${ratio} ${touch} ${find}`).toBe(
                bottomDockHeight(ratio, space),
              );
            }
  });

  it("keeps its text while the window changes its height", () => {
    const texts = new Set([400, 600, 900].map((host) => bottomDockHeightCss(0.4, column(host))));
    expect(texts.size).toBe(1);
  });
});

describe("footLimits", () => {
  const box = { around: 84, text: 200, line: 42 };

  it("limits nothing while the foot and the dock's minimum fit", () => {
    expect(footLimits({ ...box, room: 424, touch })).toEqual({ text: null, foot: null });
  });

  it("shortens the text first, by exactly what is missing", () => {
    expect(footLimits({ ...box, room: 423, touch })).toEqual({ text: 199, foot: null });
    expect(footLimits({ ...box, room: 300, touch })).toEqual({ text: 76, foot: null });
  });

  it("keeps one line, then takes the dock's room, then scrolls", () => {
    const full = { ...box, around: 220 };
    expect(footLimits({ ...full, room: 308, touch })).toEqual({ text: 42, foot: null });
    expect(footLimits({ ...full, room: 307, touch })).toEqual({ text: 42, foot: 261 });
    // A finger's dock keeps its minimum: 188 px, and in a low room what is over them.
    expect(footLimits({ ...full, room: 450, touch: true })).toEqual({ text: 42, foot: null });
    expect(footLimits({ ...full, room: 449, touch: true })).toEqual({ text: 42, foot: 261 });
    expect(footLimits({ ...full, room: 360, touch: true })).toEqual({ text: 42, foot: 188 });
  });

  it("leaves a text of one line whole", () => {
    const { text } = footLimits({ around: 220, text: 26, line: 42, room: 300, touch });
    expect(text).toBeNull();
  });

  it("leaves room for the dock's row of tabs in every column a window has", () => {
    for (const around of [84, 150, 220, 400])
      for (let room = 200; room <= 900; room += 7) {
        const limits = footLimits({ ...box, around, room, touch });
        const foot = Math.min(around + (limits.text ?? box.text), limits.foot ?? Infinity);
        const dock = bottomDockHeight(0.4, { host: room + 54, area: room, composer: foot, touch });
        expect(dock, `${around} px around the text in ${room}`).toBeGreaterThanOrEqual(
          DOCK_BAR_HEIGHT_PX,
        );
        expect(foot + dock).toBeLessThanOrEqual(room);
      }
  });
});

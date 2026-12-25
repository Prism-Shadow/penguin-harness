/**
 * Where the full-page workbench's exit ball rests, as this browser remembers it
 * (library/workbench/src/web/workbenches/exit-ball-state.ts).
 *
 * - Given a first visit, nothing stored, the ball rests in the bottom-right corner of the page.
 * - Given a placement the reader chose, another edge and another height, the next visit reads the
 *   same placement back.
 * - Given a value from the time the ball could be put away, its place is read and that it was away
 *   is not: the ball is the way out, and always in sight.
 * - Given junk under the key (not JSON, an unknown side, a ratio that is not a finite number), the
 *   ball reads as the corner.
 * - Given storage that throws on every call, or a `localStorage` whose accessor itself throws,
 *   reading gives the corner and writing breaks nothing.
 */
import { describe, expect, it, vi } from "vitest";
import {
  EXIT_BALL_KEY,
  readExitBall,
  writeExitBall,
} from "@prismshadow/penguin-library-workbench/web/workbenches/exit-ball-state";
import { blockedStorage, memoryStorage } from "@prismshadow/penguin-web/test-helpers/storage";

describe("the exit ball's remembered placement", () => {
  it("rests low on the left edge on a first visit, clear of an app's send button and settings", () => {
    expect(readExitBall(memoryStorage())).toEqual({ side: "left", ratio: 0.8 });
  });

  it("stays in the corner somebody dragged it to", () => {
    const corner = { side: "right", ratio: 1 } as const;
    const storage = memoryStorage();
    writeExitBall(corner, storage);
    expect(readExitBall(storage)).toEqual(corner);
  });

  it("reads back the edge and the height the reader chose", () => {
    const storage = memoryStorage();
    writeExitBall({ side: "left", ratio: 0.25 }, storage);
    expect(readExitBall(storage)).toEqual({ side: "left", ratio: 0.25 });
  });

  it("does not read that the ball was put away", () => {
    const old = JSON.stringify({ side: "left", ratio: 0.25, tucked: true });
    expect(readExitBall(memoryStorage({ [EXIT_BALL_KEY]: old }))).toEqual({
      side: "left",
      ratio: 0.25,
    });
  });

  it.each([
    ["not JSON", "{side:left"],
    ["an array", "[]"],
    ["an unknown side", JSON.stringify({ side: "top", ratio: 0.5 })],
    ["a ratio that is not a number", JSON.stringify({ side: "left", ratio: "0.5" })],
    ["a ratio that is not finite", '{"side":"left","ratio":1e999}'],
  ])("reads %s as a first visit", (_case, raw) => {
    const placement = readExitBall(memoryStorage({ [EXIT_BALL_KEY]: raw }));
    expect(placement).toEqual(readExitBall(memoryStorage()));
  });

  it("survives storage that throws, and a localStorage accessor that throws", () => {
    const broken = blockedStorage();
    expect(() => writeExitBall({ side: "left", ratio: 0.5 }, broken)).not.toThrow();
    expect(readExitBall(broken)).toEqual(readExitBall(memoryStorage()));
    vi.stubGlobal("localStorage", undefined);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    expect(() => writeExitBall({ side: "left", ratio: 0.5 })).not.toThrow();
    expect(readExitBall()).toEqual(readExitBall(memoryStorage()));
  });
});

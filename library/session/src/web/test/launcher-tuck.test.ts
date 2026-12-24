/**
 * When the launcher ball makes room for the text on a phone (web/dock/launcher-tuck.ts).
 *
 * - Given the reader scrolls, by finger, wheel or key, then the ball is tucked, stays tucked
 *   through what the scroll carries on to, and comes back once nothing has moved for a moment.
 * - Given the view scrolls by itself (opening at the end, following a reply), then the ball stays;
 *   and when a flick reaches the end of a reply still streaming, then it comes back all the same.
 * - Given the ball is in use, then scrolling does not take it away, and a tucked one waits under
 *   the finger; brought back by hand, it is back at once and once only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TUCK_REST_MS,
  createLauncherTuck,
  type LauncherTuck,
} from "@prismshadow/penguin-library-session/web/dock/launcher-tuck";

describe("the launcher ball beside a scrolling conversation", () => {
  let moves: boolean[];
  let held: boolean;
  let tuck: LauncherTuck;

  beforeEach(() => {
    vi.useFakeTimers();
    moves = [];
    held = false;
    tuck = createLauncherTuck({ held: () => held, onChange: (tucked) => moves.push(tucked) });
    vi.advanceTimersByTime(10_000);
  });
  afterEach(() => {
    tuck.dispose();
    vi.useRealTimers();
  });

  /** `frames` scroll events, one a frame. */
  const scroll = (frames: number, atEnd = false) => {
    for (let i = 0; i < frames; i += 1) {
      vi.advanceTimersByTime(16);
      tuck.scrolled(atEnd);
    }
  };

  it("tucks while the reader scrolls and what follows from it, then comes back", () => {
    tuck.gesture();
    scroll(60);
    expect(moves).toEqual([true]);

    vi.advanceTimersByTime(TUCK_REST_MS - 1);
    expect(moves).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(moves).toEqual([true, false]);
  });

  it("stays while the view scrolls by itself", () => {
    scroll(60, true);
    scroll(5);
    expect(moves).toEqual([]);
  });

  it("comes back at the end of a reply that goes on streaming", () => {
    tuck.gesture();
    scroll(30);
    scroll(60, true);
    expect(moves).toEqual([true, false]);
  });

  it("stays while it is in use", () => {
    held = true;
    tuck.gesture();
    scroll(10);
    expect(moves).toEqual([]);
  });

  it("waits under a finger that has pressed it", () => {
    tuck.gesture();
    scroll(3);
    held = true;
    vi.advanceTimersByTime(TUCK_REST_MS * 3);
    expect(moves).toEqual([true]);
    held = false;
    vi.advanceTimersByTime(TUCK_REST_MS);
    expect(moves).toEqual([true, false]);
  });

  it("comes back at once when released", () => {
    tuck.gesture();
    scroll(3);
    tuck.release();
    expect(moves).toEqual([true, false]);
    vi.advanceTimersByTime(TUCK_REST_MS * 2);
    expect(moves).toEqual([true, false]);
  });
});

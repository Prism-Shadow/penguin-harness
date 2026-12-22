/**
 * The composer's rest (transcript-away.ts): it folds only well away from the transcript's end
 * and opens again close to it, so the room a fold gives back can never bring the end close
 * enough to open it again.
 */
import { describe, expect, it } from "vitest";

import { AT_END_PX, AWAY_PX, judgeAway, nextAway } from "../chat/transcript-away";

describe("judgeAway", () => {
  it("opens within the at-end distance and folds only past the away distance", () => {
    expect(judgeAway(false, 0, 0)).toBe(false);
    expect(judgeAway(false, AWAY_PX, 0)).toBe(false);
    expect(judgeAway(false, AWAY_PX + 1, 0)).toBe(true);
    expect(judgeAway(true, AT_END_PX + 1, 0)).toBe(true);
    expect(judgeAway(true, AT_END_PX, 0)).toBe(false);
  });

  it("never folds where the room it gives back would open it again", () => {
    for (const room of [40, 90, 150, 300]) {
      const foldAt = Math.max(AWAY_PX, room + 2 * AT_END_PX) + 1;
      expect(judgeAway(false, foldAt - 1, room)).toBe(false);
      expect(judgeAway(false, foldAt, room)).toBe(true);
      // After the fold the end is `room` px closer, and still not within the at-end distance.
      expect(judgeAway(true, foldAt - room, room)).toBe(true);
    }
  });
});

describe("nextAway", () => {
  const room = () => 90;
  const atEnd = { away: false, byUser: false };
  const away = { away: true, byUser: true };

  it("draws a fold the reader scrolled into with motion", () => {
    expect(nextAway(atEnd, "scroll", 400, room, true)).toEqual({ away: true, byUser: true });
  });

  it("draws a scroll nobody asked for (a restored position) at once", () => {
    expect(nextAway(atEnd, "scroll", 400, room, false)).toEqual({ away: true, byUser: false });
  });

  it("treats a new transcript element as a restore, folded or not", () => {
    expect(nextAway(atEnd, "element", 400, room, true)).toEqual({ away: true, byUser: false });
    expect(nextAway(away, "element", 0, room, true)).toEqual({ away: false, byUser: false });
  });

  it("lets a resize bring the end back, and fold only a view that had left the end", () => {
    // Content measured under a following view before the stream catches up: no fold.
    expect(nextAway(atEnd, "resize", 900, room, true, 0)).toBe(atEnd);
    // The reader scrolled up while the reply streams on below: it folds, with motion.
    expect(nextAway(atEnd, "resize", 900, room, false, 120)).toEqual({ away: true, byUser: true });
    expect(nextAway(away, "resize", 0, room, true)).toEqual({ away: false, byUser: false });
  });

  it("opens with motion when the reader comes back to the end (the jump-to-latest glide)", () => {
    expect(nextAway(away, "scroll", 0, room, true)).toEqual({ away: false, byUser: true });
  });

  it("reads the composer's height only to judge a fold", () => {
    let reads = 0;
    const counted = () => {
      reads++;
      return 90;
    };
    nextAway(away, "scroll", 500, counted, true);
    nextAway(atEnd, "scroll", 100, counted, true);
    expect(reads).toBe(0);
    nextAway(atEnd, "scroll", 500, counted, true);
    expect(reads).toBe(1);
  });
});

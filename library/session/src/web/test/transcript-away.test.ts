/**
 * The composer's rest (transcript-away.ts): it folds only well away from the transcript's end
 * and opens again close to it, so the room a fold gives back can never bring the end close
 * enough to open it again.
 */
import { describe, expect, it } from "vitest";

import { AT_END_PX, AWAY_PX, judgeAway } from "../chat/transcript-away";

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

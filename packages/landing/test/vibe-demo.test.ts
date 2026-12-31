/**
 * The Harness OS section's demo (src/lib/vibe-demo.ts): a game made by a sentence and changed by
 * the next.
 *
 * - Given no app yet, there is nothing to catch; the first sentence, once worked on, brings it.
 * - Given a running game, a change arrives in it: a new version, the same score, and the game can
 *   be played while the change is made.
 * - Given a sentence that is being worked on, another one waits: sending again does nothing.
 * - Given the golden fish, it is the next one up, and worth more than the others.
 * - Given an empty hole, nothing is caught.
 */
import { describe, expect, it } from "vitest";
import { isGolden, NEW_DEMO, nextAsk, play } from "../src/lib/vibe-demo";
import type { Demo, Move } from "../src/lib/vibe-demo";

const after = (demo: Demo, ...moves: Move[]) => moves.reduce(play, demo);
const ask: Move = { type: "ask" };
const built: Move = { type: "built" };
const grab = (demo: Demo) => play(demo, { type: "catch", hole: demo.fish.hole });

const game = after(NEW_DEMO, ask, built);

describe("the vibe coding demo", () => {
  it("has nothing to catch until the first sentence has been worked on", () => {
    expect(grab(NEW_DEMO).score).toBe(0);
    expect(grab(after(NEW_DEMO, ask)).score).toBe(0);
    expect(grab(game).score).toBe(1);
  });

  it("changes the running game in place, and keeps its score", () => {
    const played = grab(grab(game));
    const changing = play(played, ask);
    const caughtMeanwhile = grab(changing);
    const changed = play(caughtMeanwhile, built);
    expect(changed.version).toBe(game.version + 1);
    expect(caughtMeanwhile.score).toBeGreaterThan(played.score);
    expect(changed.score).toBe(caughtMeanwhile.score);
  });

  it("works on one sentence at a time", () => {
    const busy = play(game, ask);
    expect(play(busy, ask)).toBe(busy);
  });

  it("brings the golden fish up next, worth more than the others", () => {
    const golden = after(game, ask, built);
    expect(isGolden(golden)).toBe(true);
    expect(grab(golden).score - golden.score).toBeGreaterThan(grab(game).score - game.score);
    expect(isGolden(grab(golden))).toBe(false);
  });

  it("turns to night and back by the sentences it suggests", () => {
    const evening = after(game, ask, built, ask, built);
    expect(evening.night).toBe(true);
    expect(nextAsk(evening)).not.toBe(nextAsk(game));
    expect(after(evening, ask, built).night).toBe(false);
  });

  it("catches nothing in an empty hole, and a caught fish comes up elsewhere", () => {
    const empty = (game.fish.hole + 1) % 6;
    expect(play(game, { type: "catch", hole: empty })).toBe(game);
    expect(grab(game).fish.hole).not.toBe(game.fish.hole);
  });
});

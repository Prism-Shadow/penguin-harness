/**
 * The RSI Loop's picture, which plays by itself.
 *
 * - Given the end of a round, the next one begins where it ended: same place, same version.
 * - Given a change that scores higher, the gate opens, but only after every case has run again, and
 *   the Agent leaves with the next version.
 * - Given a change that does not, the gate stays shut and the Agent comes home with the version it had.
 * - Given many rounds, both happen, and the higher score is the usual one.
 * - Given a visitor who holds a station, the loop comes to it, stays, and goes on when let go.
 * - Given any box from a small phone to a wide screen, all of it is inside, and no name runs out.
 */
import { describe, expect, it } from "vitest";
import { placeOf } from "../src/sections/trace-loop/life";
import { see } from "../src/sections/trace-loop/iso";
import { NAMES, tallPlan, widePlan } from "../src/sections/trace-loop/plan";
import {
  advance,
  momentAt,
  ROUND,
  scoresHigher,
  startClock,
} from "../src/sections/trace-loop/time";

const plans = [tallPlan(360, 690), tallPlan(390, 690), widePlan(1024, 580), widePlan(1440, 730)];
const times = (from: number, to: number, step = 0.05) =>
  Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step);
const play = (
  seconds: number,
  clock = startClock(),
  hold: (typeof NAMES)[number] | null = null,
) => {
  for (let i = 0; i < seconds * 50; i++) clock = advance(clock, 0.02, hold);
  return clock;
};

describe("a round of the loop", () => {
  it.each([true, false])("ends where the next one begins (scores higher: %s)", (higher) => {
    for (const plan of plans) {
      const end = placeOf(plan, momentAt(ROUND - 1e-4, higher));
      const start = placeOf(plan, momentAt(0));
      expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(0.02);
    }
  });

  it.each([true, false])("never makes the Agent jump (scores higher: %s)", (higher) => {
    for (const plan of plans) {
      const way = times(0, ROUND, 1 / 60).map((t) => placeOf(plan, momentAt(t, higher)));
      const steps = way.slice(1).map((p, i) => Math.hypot(p.x - way[i]!.x, p.y - way[i]!.y));
      // No step is longer than the two beside it together.
      for (const [i, step] of steps.slice(1, -1).entries())
        expect(step).toBeLessThan(steps[i]! + steps[i + 2]! + 0.03);
    }
  });

  it("opens the gate for a higher score, once every case has run again", () => {
    const open = times(0, ROUND).filter((t) => momentAt(t).gate > 0);
    expect(open.length).toBeGreaterThan(0);
    for (const t of open) expect(momentAt(t).rerun).toBe(1);
    const grown = times(0, ROUND).filter((t) => momentAt(t).grown > 0);
    expect(grown[0]).toBeGreaterThanOrEqual(open[0]!);
  });

  it("keeps the gate shut and the Agent as it was when the score is not higher", () => {
    for (const t of times(0, ROUND)) {
      const { gate, grown } = momentAt(t, false);
      expect([gate, grown]).toEqual([0, 0]);
    }
  });
});

describe("round after round", () => {
  it("counts a version only for a round that scores higher", () => {
    const rounds = Array.from({ length: 12 }, (_, round) => scoresHigher(round));
    const higher = rounds.filter(Boolean).length;
    expect(higher).toBeLessThan(rounds.length);
    expect(higher).toBeGreaterThan(rounds.length / 2);
    let clock = startClock();
    for (const better of rounds) {
      const before = clock;
      while (clock.round === before.round) clock = advance(clock, 0.05, null);
      expect(clock.version).toBe(before.version + (better ? 1 : 0));
    }
  });

  it.each(NAMES)("stays at a station that is held, and then goes on (%s)", (name) => {
    const held = play(20, play(5), name);
    expect(momentAt(held.t, scoresHigher(held.round)).heat[name]).toBe(1);
    const later = play(10, held, name);
    expect([later.t, later.version]).toEqual([held.t, held.version]);
    expect(later.time).toBeGreaterThan(held.time);
    const free = play(3, later);
    expect(free.t).not.toBe(held.t);
  });
});

describe("the plan", () => {
  it.each([
    [360, 690],
    [390, 690],
    [720, 576],
    [1024, 580],
    [1440, 730],
    [1760, 900],
  ])("keeps everything inside %i x %i", (width, height) => {
    const plan = width < 720 ? tallPlan(width, height) : widePlan(width, height);
    const spots = [
      ...plan.road.points,
      ...plan.back.points,
      ...[...plan.sources, ...plan.traces, ...plan.cases].flatMap(({ x, y, w, d }) => [
        [x, y] as const,
        [x + w, y] as const,
        [x, y + d] as const,
        [x + w, y + d] as const,
      ]),
    ];
    for (const spot of spots) {
      const [x, y] = see(plan.view, ...spot);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(height);
    }
    for (const name of NAMES) expect(plan.words[name].y + 48).toBeLessThanOrEqual(height);
  });
});

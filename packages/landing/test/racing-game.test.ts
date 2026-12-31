/**
 * The racing game of the Harness OS section, as numbers.
 *
 * - Given nobody at the wheel, the car drives itself for a whole lap and more, overtakes, and
 *   touches neither a wall nor another car often enough to look clumsy.
 * - Given somebody steers, the car goes where they steer and stays between the walls.
 * - Given a change that arrives in the middle of a race, the race goes on from where it was.
 * - Given the turbo, it needs to be there, spends its charge, and gets it back.
 * - Given frames that take too long, the picture is made cheaper until they do not; where even the
 *   cheapest is hopeless, the game stops; a browser that draws slowly by choice loses nothing.
 */
import { describe, expect, it } from "vitest";
import { course, LAP, place, WALL } from "../src/sections/harness-os/game/course";
import { newRace, step } from "../src/sections/harness-os/game/drive";
import type { Features, Hands } from "../src/sections/harness-os/game/drive";
import { Pace, QUALITIES, sizeOf } from "../src/sections/harness-os/game/pace";

const PLAIN: Features = { rain: false, rival: false, turbo: false };
const ALL: Features = { rain: true, rival: true, turbo: true };
const HANDS: Hands = { steer: 0, aim: null, turbo: false };

function drive(
  race: ReturnType<typeof newRace>,
  seconds: number,
  on: Features,
  hands: Hands | null,
) {
  let touches = 0;
  let quiet = true;
  let fastest = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    step(race, 1 / 60, on, hands);
    const hard = race.shock > 0.55;
    if (hard && quiet) touches += 1;
    quiet = !hard;
    fastest = Math.max(fastest, race.car.v);
    expect(Math.abs(race.car.x)).toBeLessThan(WALL);
  }
  return { touches, fastest };
}

describe("the car by itself", () => {
  for (const [name, on] of [
    ["on a dry night", PLAIN],
    ["with everything the sentences add", ALL],
  ] as const) {
    it(`drives well ${name}`, () => {
      const race = newRace();
      const { touches } = drive(race, 100, on, null);
      expect(race.passed).toBeGreaterThan(20);
      expect(touches).toBeLessThanOrEqual(2);
    });
  }
});

describe("somebody at the wheel", () => {
  it("steers to both sides, and to where a finger points", () => {
    const race = newRace();
    drive(race, 0.8, PLAIN, { ...HANDS, steer: 1 });
    const right = race.car.x;
    drive(race, 0.8, PLAIN, { ...HANDS, steer: -1 });
    expect(right).toBeGreaterThan(1.5);
    expect(race.car.x).toBeLessThan(right - 3);
    drive(race, 2, PLAIN, { ...HANDS, aim: 3.7 });
    expect(Math.abs(race.car.x - 3.7)).toBeLessThan(2);
  });
});

describe("a change in the middle of a race", () => {
  it("keeps the place, the speed and the cars overtaken", () => {
    const race = newRace();
    drive(race, 20, PLAIN, null);
    const { s, v } = race.car;
    const { passed } = race;
    step(race, 1 / 60, ALL, null);
    expect(race.car.s - s).toBeCloseTo(v / 60, 1);
    expect(Math.abs(race.car.v - v)).toBeLessThan(2);
    expect(race.passed).toBeGreaterThanOrEqual(passed);
    drive(race, 5, ALL, null);
    expect(race.rain).toBeGreaterThan(0.9);
  });
});

describe("the turbo", () => {
  it("does nothing before a sentence has added it", () => {
    const race = newRace();
    const { fastest } = drive(race, 4, PLAIN, { ...HANDS, aim: 0, turbo: true });
    expect(fastest).toBeLessThan(84);
  });
  it("is fast, runs dry, and fills up again", () => {
    const race = newRace();
    const { fastest } = drive(race, 6, ALL, { ...HANDS, aim: 0, turbo: true });
    expect(fastest).toBeGreaterThan(88);
    const { charge } = race;
    drive(race, 4, ALL, { ...HANDS, aim: 0 });
    expect(charge).toBeLessThan(0.3);
    expect(race.charge).toBeGreaterThan(charge + 0.3);
  });
});

it("closes the lap without a step", () => {
  for (const [i, value] of place(LAP + 12, 3, 1).entries()) {
    expect(value - (i === 2 ? LAP : 0)).toBeCloseTo(place(12, 3, 1)[i]!, 6);
  }
  expect(course(LAP).bend).toBeCloseTo(course(0).bend, 9);
});

describe("the pace", () => {
  /** Runs a machine whose frame takes `cost(level)` ms, and says where it ends. */
  const run = (cost: (level: number) => number, seconds = 20) => {
    const pace = new Pace();
    for (let ms = 0; ms < seconds * 1000; ms += cost(pace.level)) {
      if (pace.frame(cost(pace.level)) === "stop") return "stopped";
    }
    return pace.level;
  };
  it("leaves a fast machine its best picture", () => expect(run(() => 16.7)).toBe(0));
  it("gives a slower machine the first picture that is fluent", () =>
    expect(run((level) => [34, 24, 16.7, 16.7][level]!)).toBe(2));
  it("stops within a few seconds where even the plainest picture crawls", () =>
    expect(run((level) => [400, 280, 180, 120][level]!, 8)).toBe("stopped"));
  it("takes nothing from a browser that saves its battery", () => expect(run(() => 33.3)).toBe(0));
  it("gets its best picture back after a page that was slow to start", () => {
    const pace = new Pace();
    for (let ms = 0; ms < 2500; ms += 90) expect(pace.frame(90)).not.toBe("stop");
    expect(pace.level).toBeGreaterThan(0);
    for (let ms = 0; ms < 15_000; ms += 16.7) pace.frame(16.7);
    expect(pace.level).toBe(0);
  });
  it("tries a picture that is too slow twice, and no more", () => {
    const pace = new Pace();
    let changes = 0;
    for (let ms = 0; ms < 120_000; ms += pace.level ? 16.7 : 30) {
      if (pace.frame(pace.level ? 16.7 : 30) === "change") changes += 1;
    }
    expect(pace.level).toBe(1);
    expect(changes).toBe(3);
  });
  it("does not mind a single long pause", () => {
    const pace = new Pace();
    for (let i = 0; i < 200; i += 1) pace.frame(i % 40 === 0 ? 5000 : 16.7);
    expect(pace.level).toBe(0);
  });
  it("never makes more pixels than the box has, or than it may", () => {
    for (const quality of QUALITIES) {
      const [width, height] = sizeOf(quality, 1200, 1400, 3);
      expect(width * height).toBeLessThanOrEqual(quality.pixels * 1.01);
      expect(width / height).toBeCloseTo(1200 / 1400, 2);
      expect(sizeOf(quality, 300, 300, 1)[0]).toBeLessThanOrEqual(300);
    }
  });
});

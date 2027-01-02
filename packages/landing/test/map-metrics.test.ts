/** The three numbers of a scenario: how each is written, and its change since the version before. */
import { describe, expect, it } from "vitest";
import type { Measure } from "../../docs/map/src/types";
import { changeOf, numbersOf } from "../src/lib/map/metrics";
import type { Metric, OwnMeasure, OwnMetric, OwnWalk } from "../src/lib/map/metrics";
import { mapWords } from "../src/lib/map/words";

type Run = Measure["runs"][number];

const run = (over: Partial<Run>): Run => ({ steps: 10, usd: 1, seconds: 100, ...over });
/** Three runs, of which the middle one is the version's own cost and time. */
function version(...runs: [Run, Run, Run]): Measure {
  return {
    version: "v1",
    date: "2026-01-01",
    of: 10,
    quality: runs.reduce((sum, { steps }) => sum + steps, 0) / 30,
    usd: runs[1].usd,
    seconds: runs[1].seconds,
    runs,
  };
}
const costs = (...usd: [number, number, number]) =>
  version(run({ usd: usd[0] }), run({ usd: usd[1] }), run({ usd: usd[2] }));
const steps = (...of: [number, number, number]) =>
  version(run({ steps: of[0] }), run({ steps: of[1] }), run({ steps: of[2] }));

const words = mapWords.en.scenarios;
/** Of a scenario that is nothing but its numbers. */
const numbers = (metric: Metric, measured: Measure[]) =>
  numbersOf(
    metric,
    { steps: [], cleanUp: { zh: "", en: "" }, route: [], test: "", measured },
    words,
    "en",
  );
const change = (metric: Metric, ...measured: Measure[]) =>
  changeOf(numbers(metric, measured), (n) => `${n} pp`);

describe("the change since the version before", () => {
  it("is a part of the cost before, and better when it is less", () => {
    expect(change("cost", costs(1.9, 2, 2.1), costs(1.4, 1.5, 1.6))).toEqual({
      is: "better",
      by: "\u221225%",
    });
    expect(change("cost", costs(1.4, 1.5, 1.6), costs(1.9, 2, 2.1))).toEqual({
      is: "worse",
      by: "+33%",
    });
  });

  it("is in percentage points for quality, and better when it is more", () => {
    expect(change("quality", steps(7, 7, 7), steps(10, 10, 10))).toEqual({
      is: "better",
      by: "+30 pp",
    });
  });

  it("is said, but as neither, while the single runs of both overlap", () => {
    expect(change("cost", costs(1, 2, 3), costs(0.9, 1.5, 2.5))).toEqual({
      is: "unclear",
      by: "\u221225%",
    });
  });

  it("is none where both are written alike, or there is nothing before", () => {
    expect(change("quality", steps(10, 10, 10), steps(10, 10, 10))).toEqual({ is: "same", by: "" });
    expect(change("cost", costs(1, 1, 1), costs(1.001, 1.001, 1.001))?.is).toBe("same");
    expect(change("cost", costs(1, 1, 1))).toBeNull();
  });

  it("compares with the version before only", () => {
    expect(change("cost", costs(9, 9, 9), costs(2, 2, 2), costs(1, 1, 1))?.by).toBe("\u221250%");
  });
});

describe("a number", () => {
  const written = (metric: Metric, ...measured: Measure[]) => {
    const { versions, write } = numbers(metric, measured);
    return versions.map(({ value }) => write(value));
  };

  it("is written with its unit", () => {
    expect(written("quality", steps(9, 9, 10))).toEqual(["93%"]);
    expect(written("speed", version(run({}), run({ seconds: 1234.4 }), run({})))).toEqual([
      "1,234 s",
    ]);
    expect(written("cost", costs(1, 0.171, 1))).toEqual(["$0.17"]);
  });

  it("keeps small costs apart, all of them to the same digits", () => {
    expect(written("cost", costs(0, 0.031, 1), costs(0, 0.04, 1))).toEqual(["$0.031", "$0.040"]);
    expect(written("cost", costs(0, 0.0057, 1), costs(0, 0.0059, 1))).toEqual([
      "$0.0057",
      "$0.0059",
    ]);
  });
});

describe("what another project measures", () => {
  const metric = (name: string, unit: string, better: OwnMetric["better"]): OwnMetric => ({
    name: { zh: name, en: name },
    unit: { zh: unit, en: unit },
    better,
  });
  const own = (...measured: OwnMeasure["runs"][]): OwnWalk => ({
    steps: [],
    metrics: {
      quality: metric("tests passed", "%", "higher"),
      cost: metric("tokens", "tokens", "lower"),
      speed: metric("pages a second", "", "higher"),
    },
    measured: measured.map((runs, at) => ({ version: `v${at}`, date: "2026-01-01", runs })),
  });
  const of = (metric: Metric, walk: OwnWalk) => numbersOf(metric, walk, words, "en");

  it("is written in its own unit, a version by its middle run", () => {
    const { versions, write } = of("cost", own([{ cost: 9000 }, { cost: 1200 }, { cost: 1500 }]));
    expect(versions.map(({ value }) => write(value))).toEqual(["1,500 tokens"]);
  });

  it("is better in the direction the project says", () => {
    const walk = own([{ cost: 10, speed: 10 }], [{ cost: 20, speed: 20 }]);
    const points = (n: string) => n;
    expect(changeOf(of("cost", walk), points)?.is).toBe("worse");
    expect(changeOf(of("speed", walk), points)?.is).toBe("better");
  });

  it("leaves out a version without the number, and says so in the table of runs", () => {
    const quality = of("quality", own([{ quality: 80 }, {}], [{ cost: 3 }]));
    expect(quality.versions).toHaveLength(1);
    expect(quality.cell(0, 0)).toBe("80%");
    expect(quality.cell(0, 1)).toBe(words.unmeasured);
    expect(quality.cell(1, 0)).toBe(words.unmeasured);
  });
});

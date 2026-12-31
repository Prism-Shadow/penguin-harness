/** The three numbers of a scenario: how each is written, and its change since the version before. */
import { describe, expect, it } from "vitest";
import type { Measure } from "../../docs/map/src/types";
import { changeOf, valueOf, writerOf } from "../src/lib/map/metrics";
import type { Metric } from "../src/lib/map/metrics";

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

const change = (metric: Metric, ...measured: Measure[]) =>
  changeOf(
    metric,
    measured,
    writerOf(metric, measured, (n) => `${n} s`),
    (n) => `${n} pp`,
  );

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
  const written = (metric: Metric, ...measured: Measure[]) =>
    measured.map((one) => writerOf(metric, measured, (n) => `${n} s`)(valueOf(metric, one)));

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

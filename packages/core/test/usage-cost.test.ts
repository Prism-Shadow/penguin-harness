import { describe, expect, it } from "vitest";
import { tokenCountsOf, emptyModalityCounts } from "@prismshadow/amsp/records";
import type { ModalityCounts } from "@prismshadow/amsp/records";
import { mapRates, sameRates, usageCostParts, usageCostUsd } from "../src/state/usage-cost.js";
import type { UsageCounts, UsageRates } from "../src/state/usage-cost.js";

const bucket = (over: Partial<ModalityCounts>): ModalityCounts => ({
  ...emptyModalityCounts(),
  ...over,
});

/** The counts a usage record yields, as the server and the Web App price them. */
function countsOf(cacheRead: ModalityCounts, cacheWrite: ModalityCounts, output: ModalityCounts) {
  const c = tokenCountsOf({ cache_read: cacheRead, cache_write: cacheWrite, output });
  const counts: UsageCounts = {
    cacheRead: c.cache_read,
    cacheWrite: c.cache_write,
    output: c.output,
  };
  if (c.modalities !== undefined) counts.modalities = c.modalities;
  return counts;
}

const IMAGE_MODEL: UsageRates = {
  cacheRead: 0.5,
  cacheWrite: 1.5,
  output: 7.5,
  image: { output: 30 },
};

describe("pricing usage by modality", () => {
  it("prices a record without a breakdown as text at the three scalar prices", () => {
    const old: UsageCounts = { cacheRead: 1_000_000, cacheWrite: 2_000_000, output: 100_000 };
    expect(usageCostUsd(old, IMAGE_MODEL)).toBeCloseTo(0.5 + 3 + 0.75, 10);
  });

  it("bills image output at the image price and text output at the text price", () => {
    const counts = countsOf(
      bucket({}),
      bucket({ text: 1_000 }),
      bucket({ text: 200, image: 1_000 }),
    );
    // 1,000 input text at 1.5, 200 text out at 7.5, 1,000 image out at 30 — per million.
    expect(usageCostUsd(counts, IMAGE_MODEL)).toBeCloseTo(
      (1_000 * 1.5 + 200 * 7.5 + 1_000 * 30) / 1e6,
      12,
    );
  });

  it("bills a modality the row does not price at the bucket's text price", () => {
    const counts = countsOf(bucket({}), bucket({ audio: 1_000_000 }), bucket({}));
    expect(usageCostUsd(counts, IMAGE_MODEL)).toBeCloseTo(1.5, 10);
  });

  it("bills each tool call at the per-call price, inside the output part", () => {
    const search: UsageRates = { cacheRead: 0, cacheWrite: 0, output: 0, tool: { output: 0.005 } };
    const counts = countsOf(bucket({}), bucket({}), bucket({ tool: 3 }));
    expect(usageCostUsd(counts, search)).toBeCloseTo(0.015, 12);
    expect(usageCostParts(counts, search)).toEqual({ cacheRead: 0, cacheWrite: 0, output: 0.015 });
  });

  it("never bills a tool call at a text price when the row names no per-call price", () => {
    const counts = countsOf(bucket({}), bucket({}), bucket({ tool: 4 }));
    expect(usageCostUsd(counts, IMAGE_MODEL)).toBe(0);
  });

  it("keeps parts that add up to the whole cost", () => {
    const counts = countsOf(
      bucket({ text: 500, image: 50 }),
      bucket({ text: 700, video: 9_000 }),
      bucket({ text: 30, image: 1_000, tool: 1 }),
    );
    const rates: UsageRates = { ...IMAGE_MODEL, video: { cacheWrite: 3 }, tool: { output: 0.01 } };
    const parts = usageCostParts(counts, rates);
    expect(parts.cacheRead + parts.cacheWrite + parts.output).toBeCloseTo(
      usageCostUsd(counts, rates),
      12,
    );
  });

  it("takes a discount off every price in the table, modality and per-call prices too", () => {
    const rates: UsageRates = { ...IMAGE_MODEL, tool: { output: 0.01 } };
    const half = mapRates(rates, (v) => v / 2);
    expect(half).toEqual({
      cacheRead: 0.25,
      cacheWrite: 0.75,
      output: 3.75,
      image: { output: 15 },
      tool: { output: 0.005 },
    });
    expect(sameRates(half, rates)).toBe(false);
    expect(
      sameRates(
        mapRates(rates, (v) => v),
        rates,
      ),
    ).toBe(true);
  });
});

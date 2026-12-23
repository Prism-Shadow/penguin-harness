/**
 * context.ts unit tests: the two upper bounds the app draws against — the model's context
 * window (positive numbers as-is, otherwise the default) and the compaction threshold
 * the composer's ring fills against — the small-window notice's predicate, and what the context
 * panel's threshold menu offers.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTEXT_WINDOW,
  configuredCompactionLimit,
  contextFillBasis,
  modelWindowBelowCompactionLimit,
  resolveContextWindow,
  thresholdCappedByWindow,
  thresholdChoices,
} from "../src/lib/context";

describe("resolveContextWindow", () => {
  it("positive numbers return as-is", () => {
    expect(resolveContextWindow(200000)).toBe(200000);
    expect(resolveContextWindow(1)).toBe(1);
  });

  it("unset (undefined / null) falls back to the default", () => {
    expect(resolveContextWindow(undefined)).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(resolveContextWindow(null)).toBe(DEFAULT_CONTEXT_WINDOW);
  });

  it("Trace's model_context_window may be a string: numeric strings parse, `unknown` falls back", () => {
    expect(resolveContextWindow("200000")).toBe(200000);
    expect(resolveContextWindow("unknown")).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(resolveContextWindow("")).toBe(DEFAULT_CONTEXT_WINDOW);
  });

  it("non-positive (0 / negative / NaN) falls back to the default", () => {
    expect(resolveContextWindow(0)).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(resolveContextWindow(-5)).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(resolveContextWindow(Number.NaN)).toBe(DEFAULT_CONTEXT_WINDOW);
  });
});

describe("configuredCompactionLimit", () => {
  it("passes a configured threshold through and fills in core's seeded default for none", () => {
    expect(configuredCompactionLimit(120000)).toBe(120000);
    expect(configuredCompactionLimit(undefined)).toBe(256000);
    // "Off" is a configured value like any other and must not be replaced by the default.
    expect(configuredCompactionLimit(0)).toBe(0);
  });
});

describe("contextFillBasis", () => {
  it("is the threshold, not the window, when the window has room for it", () => {
    // The case the ring exists for: a 1M-window model whose Agent compacts at 128k.
    expect(contextFillBasis(128000, 1000000)).toBe(128000);
  });

  it("is the window minus the compaction reserve when the threshold does not fit", () => {
    // A 32k window reserves its floor of 8192 tokens.
    expect(contextFillBasis(256000, 32768)).toBe(24576);
  });

  it("derives from the assumed default window when the model has none", () => {
    // The assumed 128k window reserves an eighth of itself.
    expect(contextFillBasis(256000, undefined)).toBe(112000);
  });

  it("falls back to the window when compaction is off", () => {
    expect(contextFillBasis(0, 200000)).toBe(200000);
    expect(contextFillBasis(-1, undefined)).toBe(DEFAULT_CONTEXT_WINDOW);
  });

  it("falls back to the window when no Agent config is at hand (the subagent composer)", () => {
    expect(contextFillBasis(undefined, 200000)).toBe(200000);
    expect(contextFillBasis(undefined, undefined)).toBe(DEFAULT_CONTEXT_WINDOW);
  });
});

describe("modelWindowBelowCompactionLimit", () => {
  it("holds when the model cannot reach the threshold the user set", () => {
    expect(modelWindowBelowCompactionLimit(200000, 300000)).toBe(true);
    expect(modelWindowBelowCompactionLimit(32768, 100000)).toBe(true);
  });

  it("does not hold for the threshold an Agent is created with, today's or the one before", () => {
    expect(modelWindowBelowCompactionLimit(200000, configuredCompactionLimit(undefined))).toBe(
      false,
    );
    expect(modelWindowBelowCompactionLimit(200000, 256000)).toBe(false);
    expect(modelWindowBelowCompactionLimit(32768, 128000)).toBe(false);
  });

  it("does not hold when the window has room, or the two are equal", () => {
    expect(modelWindowBelowCompactionLimit(1000000, 300000)).toBe(false);
    expect(modelWindowBelowCompactionLimit(300000, 300000)).toBe(false);
  });

  it("stays down with nothing to compare: no window, no config, compaction off", () => {
    expect(modelWindowBelowCompactionLimit(undefined, 300000)).toBe(false);
    expect(modelWindowBelowCompactionLimit(32768, undefined)).toBe(false);
    expect(modelWindowBelowCompactionLimit(32768, 0)).toBe(false);
  });
});

describe("thresholdChoices", () => {
  it("offers round sizes up to the most the window allows, small to large", () => {
    expect(thresholdChoices(256000, 1000000)).toEqual({
      values: [64000, 128000, 256000, 512000, 967232],
      max: 967232,
    });
  });

  it("keeps the value in force in the list where it is no round size", () => {
    expect(thresholdChoices(300000, 1000000).values).toEqual([
      64000, 128000, 256000, 300000, 512000, 967232,
    ]);
  });

  it("offers nothing a small window cannot reach, and never 0, which means 'compaction off'", () => {
    // The threshold in force of an Agent set above the window is the window's own maximum.
    expect(thresholdChoices(24576, 32768)).toEqual({ values: [8000, 16000, 24576], max: 24576 });
    expect(thresholdChoices(2048, 4096)).toEqual({ values: [2048], max: 2048 });
  });

  it("reads an unset window as the default one", () => {
    expect(thresholdChoices(112000, undefined).max).toBe(112000);
  });
});

describe("thresholdCappedByWindow", () => {
  it("names the value actually in force when the window cuts the typed one down", () => {
    expect(thresholdCappedByWindow(256000, 32768)).toBe(24576);
  });

  it("is null when the typed value is what will run", () => {
    expect(thresholdCappedByWindow(128000, 1000000)).toBeNull();
  });
});

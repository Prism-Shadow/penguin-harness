/**
 * The numbers of a round (library/trace/src/web/traces/trace-readings.tsx, `traceReadings`), each once
 * and with its name; what there is nothing to measure for reads as a dash.
 */
import { describe, expect, it } from "vitest";
import {
  traceReadings,
  type TraceFigures,
} from "@prismshadow/penguin-library-trace/web/traces/trace-readings";
import { S } from "@prismshadow/penguin-web/internal";

const TOKENS = { cacheRead: 30_000, cacheWrite: 2_000, output: 1_234 };
const ROUND: TraceFigures = {
  toolCalls: 3,
  tokens: TOKENS,
  llmMs: 12_000,
  toolMs: 5_000,
  elapsedMs: 20_000,
  cost: 0.42,
  context: { used: TOKENS, max: 200_000 },
};

describe("a round's numbers", () => {
  it("are each there once, with their name", () => {
    expect(traceReadings(ROUND, "USD")).toEqual({
      toolCalls: { label: S.traces.toolCalls, value: "3" },
      input: { label: S.chat.statInput, value: "32k", detail: `${S.traces.cacheHit} 94%` },
      output: { label: S.chat.statOutput, value: "1.2k", detail: "102.8 tok/s" },
      cost: { label: S.common.cost, value: "$0.420" },
      elapsed: { label: S.chat.statElapsed, value: "20s" },
      context: { label: S.chat.contextUsage, value: "17%", detail: "33.2k / 200k" },
    });
  });

  it("read as a dash where there is nothing to measure", () => {
    const r = traceReadings(
      { ...ROUND, tokens: { cacheRead: 0, cacheWrite: 0, output: 0 }, llmMs: 0, cost: undefined },
      "USD",
    );
    expect(r.input.detail).toBe(`${S.traces.cacheHit} —`);
    expect(r.output.detail).toBe("—");
    expect(r.cost.value).toBe("—");
  });
});

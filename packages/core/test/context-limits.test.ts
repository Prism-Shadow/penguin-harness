/**
 * Window- and tier-derived request limits (llm/context-limits.ts):
 *
 * - Given a Session reaching its compaction threshold, the per-request output clamp leaves room
 *   under the context window for a summary request.
 * - Given an unset `compaction.max_context_length`, `resolveCompactionThreshold` derives an
 *   automatic threshold from the model's usable window and lowest surcharge tier (`>= 4,096`
 *   tokens with a bucket rate above base), while preserving `256,000` on legacy three-bucket
 *   entries that lack `input` and `tiers`.
 * - Given non-surcharge tiers (equal or discounted rates) or tier boundaries below `4,096`,
 *   automatic derivation ignores them; a tier omitting `cache_write` inherits that tier's `input`.
 * - Given a positive manual `max_context_length`, tier boundaries are ignored and only the window
 *   reserve caps the threshold; `<= 0` disables context-size compaction.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_CONTEXT_LENGTH,
  MIN_OUTPUT_TOKENS,
  MIN_USABLE_CONTEXT_WINDOW,
  OUTPUT_SAFETY_MARGIN,
  approximateMessagesTokens,
  approximateTokens,
  effectiveMaxContextLength,
  effectiveMaxOutputTokens,
  resolveCompactionThreshold,
  resolveContextWindow,
} from "../src/llm/context-limits.js";
import { toolCallOutput, userText } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";

describe("the output clamp at the compaction threshold", () => {
  it("leaves the summary request thousands of tokens of output once the context reaches the threshold", () => {
    // Compaction fires at the threshold, and its summary request carries that much input: it
    // needs room for a sectioned summary (and hand-off files), not just the floor. What it gets
    // is the reserve under the window less the per-request safety margin: 7168 on a 32k window,
    // and it grows with the window.
    const room = (window: number) =>
      effectiveMaxOutputTokens(
        32000,
        window,
        effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, window),
      );
    expect(room(32768)).toBe(8192 - OUTPUT_SAFETY_MARGIN);
    expect(room(200000)).toBe(25000 - OUTPUT_SAFETY_MARGIN);
    expect(room(262144)).toBe(32768 - OUTPUT_SAFETY_MARGIN);
  });
});

describe("resolveContextWindow", () => {
  it("takes a plausible configured window at face value, anything else is unconfigured", () => {
    expect(resolveContextWindow(32768)).toBe(32768);
    expect(resolveContextWindow(MIN_USABLE_CONTEXT_WINDOW)).toBe(MIN_USABLE_CONTEXT_WINDOW);
    expect(resolveContextWindow(undefined)).toBeUndefined();
    expect(resolveContextWindow("unknown")).toBeUndefined();
    expect(resolveContextWindow(0)).toBeUndefined();
    expect(resolveContextWindow(-1)).toBeUndefined();
    expect(resolveContextWindow(Number.NaN)).toBeUndefined();
    // Below the sane minimum = a typo'd window (no real model sits under 4096): treated as
    // unconfigured rather than clamping every request against a bogus number.
    expect(resolveContextWindow(2048)).toBeUndefined();
  });
});

describe("approximateTokens (character heuristic, not a tokenizer)", () => {
  it("counts ASCII at ~4 chars/token and non-ASCII at 1 token/char", () => {
    expect(approximateTokens("")).toBe(0);
    expect(approximateTokens("abcd")).toBe(1);
    expect(approximateTokens("abcde")).toBe(2); // ceil(5/4)
    // CJK errs high on purpose: underestimating input risks a provider 400.
    expect(approximateTokens("你好世界")).toBe(4);
    expect(approximateTokens("ab你好")).toBe(3); // ceil(2/4) + 2
  });
});

describe("approximateMessagesTokens", () => {
  it("estimates text-bearing payloads from their serialized size", () => {
    const text = userText("x".repeat(400));
    const est = approximateMessagesTokens([text]);
    // ~100 tokens of body + the JSON envelope: a loose sanity band, not an exact figure
    // (the heuristic's contract is "close and erring high").
    expect(est).toBeGreaterThanOrEqual(100);
    expect(est).toBeLessThan(150);
    // Tool outputs go through the same serialized-payload path; a genuinely huge text
    // output still counts as text.
    const big = toolCallOutput({
      output: "y".repeat(120_000),
      toolCallId: "c1",
      status: "completed",
    });
    expect(approximateMessagesTokens([big])).toBeGreaterThanOrEqual(30_000);
  });

  it("gives image payloads a flat allowance instead of counting data-URI characters", () => {
    const image = {
      type: "model_msg",
      payload: {
        type: "image_url",
        role: "user",
        image_url: `data:image/png;base64,${"A".repeat(100_000)}`,
      },
    } as unknown as AmspRecord;
    const est = approximateMessagesTokens([image]);
    // 100k base64 chars would be ~25k "tokens" by the char heuristic; the flat allowance
    // stays in the low thousands so one pasted screenshot cannot floor the output cap.
    expect(est).toBeLessThan(2000);
    expect(est).toBeGreaterThan(1000);
  });

  it("counts a tool output's `images` data URLs at the flat allowance, not as base64 text", () => {
    // read_file's image outputs carry the image as tool_call_output.images (data URLs). A
    // 1 MB base64 string serialized as text would estimate ~262k "tokens" (~163x over)
    // and floor the NEXT request's cap even on a 128k window.
    const withImage = toolCallOutput({
      output: "Read image OK (1024x768).",
      toolCallId: "c1",
      status: "completed",
      images: [`data:image/png;base64,${"A".repeat(1_000_000)}`],
    });
    const est = approximateMessagesTokens([withImage]);
    expect(est).toBeLessThan(2000); // flat image allowance + a small text payload
    expect(est).toBeGreaterThan(1600 - 1);
    // Two images: two allowances.
    const twoImages = toolCallOutput({
      output: "ok",
      toolCallId: "c2",
      status: "completed",
      images: [
        `data:image/png;base64,${"A".repeat(500_000)}`,
        `data:image/jpeg;base64,${"B".repeat(500_000)}`,
      ],
    });
    expect(approximateMessagesTokens([twoImages])).toBeLessThan(3400);
    expect(approximateMessagesTokens([twoImages])).toBeGreaterThan(3200 - 1);
  });
});

describe("effectiveMaxOutputTokens (per-request output clamp)", () => {
  it("is a no-op for big-window models: the configured cap comes back unchanged", () => {
    expect(effectiveMaxOutputTokens(32000, 1_000_000, 50_000)).toBe(32000);
    expect(effectiveMaxOutputTokens(32000, DEFAULT_CONTEXT_WINDOW, 10_000)).toBe(32000);
  });

  it("keeps the no-explicit-cap contract: unset or non-positive stays undefined", () => {
    expect(effectiveMaxOutputTokens(undefined, 32768, 1000)).toBeUndefined();
    expect(effectiveMaxOutputTokens(-1, 32768, 1000)).toBeUndefined();
    expect(effectiveMaxOutputTokens(0, 32768, 1000)).toBeUndefined();
  });

  it("does not clamp without a configured window: no hard cap from an assumption", () => {
    // An entry without context_window used to derive a clamp from the assumed 128000;
    // with compaction disabled that pinned the cap to the floor past ~127k of real
    // context on a model that used to work. Unconfigured window = configured cap as-is.
    expect(effectiveMaxOutputTokens(32000, undefined, 500_000)).toBe(32000);
    expect(effectiveMaxOutputTokens(32000, undefined, 10)).toBe(32000);
  });

  it("clamps so estimated input + cap + margin fits the window (the issue #218 report)", () => {
    // The reported failure: window 32768, configured cap 32000, prompt ~769 tokens —
    // the fixed cap overflowed the window on the very first request.
    const cap = effectiveMaxOutputTokens(32000, 32768, 769)!;
    expect(cap).toBe(32768 - 769 - OUTPUT_SAFETY_MARGIN);
    expect(769 + cap + OUTPUT_SAFETY_MARGIN).toBeLessThanOrEqual(32768);
    // The margin binds exactly: one token less input buys one token more cap.
    expect(effectiveMaxOutputTokens(32000, 32768, 768)).toBe(cap + 1);
  });

  it("floors at MIN_OUTPUT_TOKENS instead of emitting a non-positive cap (degenerate case)", () => {
    // Remaining window smaller than the floor — compaction should have fired long before
    // this point; the deterministic floor beats sending max_tokens <= 0.
    expect(effectiveMaxOutputTokens(32000, 32768, 32_500)).toBe(MIN_OUTPUT_TOKENS);
    expect(effectiveMaxOutputTokens(32000, 32768, 99_999)).toBe(MIN_OUTPUT_TOKENS);
    // A floored request still fits the window whenever the input estimate is accurate.
    const input = 32768 - OUTPUT_SAFETY_MARGIN;
    expect(input + effectiveMaxOutputTokens(32000, 32768, input)!).toBeLessThanOrEqual(32768);
  });

  it("only ever lowers a cap: a configured cap below the floor is never raised", () => {
    // A pinned meta budget (metaMaxTokens can hand a cap as small as the user pinned it)
    // must come back verbatim — the clamp lowers caps, it never raises them.
    expect(effectiveMaxOutputTokens(128, 1_000_000, 100)).toBe(128);
    expect(effectiveMaxOutputTokens(128, 32768, 99_999)).toBe(128); // degenerate: still the configured cap
  });
});

describe("effectiveMaxContextLength (window-derived compaction threshold)", () => {
  // The effective threshold is the smaller of the seeded value and the window less the
  // compaction reserve (an eighth of the window, between 8192 and 32768), so the window decides
  // on anything too small to hold both and the seeded value decides above that. Covers the
  // shipped constant rather than a stand-in literal.
  it("leaves the reserve under the window, and fires at the configured value on a roomy window", () => {
    // 32k: reserve 8192 — the floor, not an eighth (4096).
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 32768)).toBe(24576);
    // 128k, 200k: an eighth of the window.
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 128000)).toBe(112000);
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 200000)).toBe(175000);
    // 262k: reserve 32768 — an eighth, and the ceiling.
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 262144)).toBe(229376);
    // From 288768 up the window holds the seeded value plus the full reserve: the configured
    // number is what fires.
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 288768)).toBe(
      DEFAULT_MAX_CONTEXT_LENGTH,
    );
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 1_000_000)).toBe(
      DEFAULT_MAX_CONTEXT_LENGTH,
    );
    // A tighter user setting wins over any window.
    expect(effectiveMaxContextLength(8000, 32768)).toBe(8000);
  });

  it("derives from DEFAULT_CONTEXT_WINDOW when the window is unconfigured or implausible", () => {
    // No usable window on the entry: the assumed window backstops the threshold just the same,
    // which is where the two 128000s must not be confused — this is DEFAULT_CONTEXT_WINDOW, not
    // a threshold default.
    const assumed = effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, DEFAULT_CONTEXT_WINDOW);
    expect(assumed).toBe(112000);
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, undefined)).toBe(assumed);
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, "unknown")).toBe(assumed);
    // A typo'd tiny window counts as unconfigured (resolveContextWindow's sanity
    // threshold): the threshold derives from the assumption instead of collapsing to a
    // near-zero value that would compact after every request.
    expect(effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, 2048)).toBe(assumed);
    expect(
      effectiveMaxContextLength(DEFAULT_MAX_CONTEXT_LENGTH, MIN_USABLE_CONTEXT_WINDOW - 1),
    ).toBe(assumed);
  });

  it("keeps <=0 as 'compaction disabled'", () => {
    expect(effectiveMaxContextLength(-1, 32768)).toBe(-1); // off: no clamping
    expect(effectiveMaxContextLength(0, 32768)).toBe(0); // off: no clamping
  });
});

describe("compactionReserve on the smallest usable windows", () => {
  it("keeps compaction on: the reserve takes at most half the window", () => {
    expect(effectiveMaxContextLength(256000, 4096)).toBe(2048);
    expect(effectiveMaxContextLength(256000, 8192)).toBe(4096);
    expect(effectiveMaxContextLength(256000, 16384)).toBe(8192);
  });
});

describe("resolveCompactionThreshold (per-model automatic and manual thresholds)", () => {
  it("Given an unset threshold on flat-priced four-bucket, output-only, or uncosted models, When resolved, Then uses window minus reserve", () => {
    const flatFourBucket = {
      unit: "usd_per_mtok" as const,
      input: 2,
      cache_read: 0.2,
      cache_write: 2,
      output: 12,
    };
    const outputOnly = { unit: "usd_per_mtok" as const, output: 10 };

    expect(resolveCompactionThreshold(undefined, 1_000_000, flatFourBucket)).toEqual({
      mode: "automatic",
      threshold: 967_232,
    });
    expect(resolveCompactionThreshold(null, 1_000_000, undefined)).toEqual({
      mode: "automatic",
      threshold: 967_232,
    });
    expect(resolveCompactionThreshold(undefined, 1_000_000, outputOnly)).toEqual({
      mode: "automatic",
      threshold: 967_232,
    });
    expect(resolveCompactionThreshold(undefined, 200_000, flatFourBucket)).toEqual({
      mode: "automatic",
      threshold: 175_000,
    });
  });

  it("Given surcharge tiers on 1M-class models, When threshold is unset, Then caps ceiling at the lowest surcharge boundary and subtracts its reserve", () => {
    // Gemini 3.1 Pro: 1,048,576 window, surcharge above 200,000 -> 175,000
    expect(
      resolveCompactionThreshold(undefined, 1_048_576, {
        input: 2,
        cache_read: 0.2,
        cache_write: 2,
        output: 12,
        tiers: [{ above_prompt_tokens: 200_000, input: 4, cache_read: 0.4, output: 18 }],
      }),
    ).toEqual({ mode: "automatic", threshold: 175_000 });

    // Claude Haiku 5.5: 1,000,000 window, surcharge above 100,000 -> 87,500
    expect(
      resolveCompactionThreshold(undefined, 1_000_000, {
        input: 1,
        cache_read: 0.1,
        cache_write: 1.25,
        output: 5,
        tiers: [
          {
            above_prompt_tokens: 100_000,
            input: 2,
            cache_read: 0.2,
            cache_write: 2.5,
            output: 10,
          },
        ],
      }),
    ).toEqual({ mode: "automatic", threshold: 87_500 });

    // GPT-6.1 Sol: 1,050,000 window, surcharge above 272,000 -> 272,000 - 32,768 = 239,232
    expect(
      resolveCompactionThreshold(undefined, 1_050_000, {
        input: 2.5,
        cache_read: 0.25,
        output: 15,
        tiers: [{ abovePromptTokens: 272_000, input: 5, cacheRead: 0.5, output: 22.5 }],
      }),
    ).toEqual({ mode: "automatic", threshold: 239_232 });
  });

  it("Given boundaries above the window, below 4096, or with equal/discount rates, When resolved, Then ignores them while still detecting inherited cache_write surcharges", () => {
    // Boundary above window: window wins (128,000 -> 112,000)
    expect(
      resolveCompactionThreshold(undefined, 128_000, {
        input: 2,
        cache_read: 0.2,
        output: 10,
        tiers: [{ above_prompt_tokens: 200_000, input: 4, cache_read: 0.4, output: 20 }],
      }),
    ).toEqual({ mode: "automatic", threshold: 112_000 });

    // Boundary < 4,096 and equal/discount tiers ignored; unsorted later surcharge at 200,000 wins
    expect(
      resolveCompactionThreshold(undefined, 1_000_000, {
        input: 2,
        cache_read: 0.2,
        cache_write: 2.5,
        output: 10,
        tiers: [
          { above_prompt_tokens: 2_048, input: 10, cache_read: 1, cache_write: 10, output: 50 },
          { above_prompt_tokens: 50_000, input: 2, cache_read: 0.2, cache_write: 2.5, output: 10 },
          { above_prompt_tokens: 80_000, input: 1.5, cache_read: 0.1, cache_write: 2, output: 8 },
          { above_prompt_tokens: 300_000, input: 6, cache_read: 0.6, cache_write: 6, output: 30 },
          { above_prompt_tokens: 200_000, input: 4, cache_read: 0.2, cache_write: 2.5, output: 10 },
        ],
      }),
    ).toEqual({ mode: "automatic", threshold: 175_000 });

    // Tier omitting cache_write inherits tier.input (3 > base cache_write 2.5 -> surcharge!)
    expect(
      resolveCompactionThreshold(undefined, 1_000_000, {
        input: 3,
        cache_read: 0.3,
        cache_write: 2.5,
        output: 15,
        tiers: [{ above_prompt_tokens: 100_000, input: 3, cache_read: 0.3, output: 15 }],
      }),
    ).toEqual({ mode: "automatic", threshold: 87_500 });
  });

  it("Given a legacy three-bucket pricing entry without input or tiers, When threshold is unset, Then preserves the 256,000 cap", () => {
    const legacy = { cache_read: 0.2, cache_write: 2, output: 12 };
    expect(resolveCompactionThreshold(undefined, 1_048_576, legacy)).toEqual({
      mode: "automatic",
      threshold: 256_000,
    });
    expect(resolveCompactionThreshold(undefined, 200_000, legacy)).toEqual({
      mode: "automatic",
      threshold: 175_000,
    });
    expect(effectiveMaxContextLength(undefined, 1_048_576, legacy)).toBe(256_000);
  });

  it("Given an unknown or implausibly small window, When resolved automatically, Then assumes 128,000 and still honors lower surcharge tiers", () => {
    expect(resolveCompactionThreshold(undefined, undefined)).toEqual({
      mode: "automatic",
      threshold: 112_000,
    });
    expect(resolveCompactionThreshold(undefined, 2_048)).toEqual({
      mode: "automatic",
      threshold: 112_000,
    });
    expect(
      resolveCompactionThreshold(undefined, undefined, {
        input: 1,
        cache_read: 0.1,
        output: 5,
        tiers: [{ above_prompt_tokens: 100_000, input: 2, cache_read: 0.2, output: 10 }],
      }),
    ).toEqual({ mode: "automatic", threshold: 87_500 });
  });

  it("Given a positive manual threshold or <= 0, When resolved, Then overrides tiers up to window reserve or disables compaction", () => {
    const geminiPro = {
      input: 2,
      cache_read: 0.2,
      output: 12,
      tiers: [{ above_prompt_tokens: 200_000, input: 4, cache_read: 0.4, output: 18 }],
    };
    expect(resolveCompactionThreshold(600_000, 1_048_576, geminiPro)).toEqual({
      mode: "manual",
      threshold: 600_000,
    });
    expect(resolveCompactionThreshold(600_000, 200_000, geminiPro)).toEqual({
      mode: "manual",
      threshold: 175_000,
    });
    expect(resolveCompactionThreshold(-1, 1_048_576, geminiPro)).toEqual({
      mode: "disabled",
      threshold: null,
    });
    expect(resolveCompactionThreshold(0, 1_048_576, geminiPro)).toEqual({
      mode: "disabled",
      threshold: null,
    });
    expect(resolveCompactionThreshold(Number.NEGATIVE_INFINITY, 1_048_576, geminiPro)).toEqual({
      mode: "disabled",
      threshold: null,
    });
    expect(resolveCompactionThreshold(Number.POSITIVE_INFINITY, 1_048_576, geminiPro)).toEqual({
      mode: "automatic",
      threshold: 175_000,
    });
    expect(resolveCompactionThreshold(Number.NaN, 1_048_576, geminiPro)).toEqual({
      mode: "automatic",
      threshold: 175_000,
    });
  });

  it("Given a legacy three-bucket row with an empty tiers array, When resolved, Then preserves the legacy 256,000 cap", () => {
    const legacyWithEmptyTiers = {
      cache_read: 0.3,
      cache_write: 3.75,
      output: 15,
      tiers: [],
    };
    expect(resolveCompactionThreshold(undefined, 1_000_000, legacyWithEmptyTiers)).toEqual({
      mode: "automatic",
      threshold: 256_000,
    });
  });
});

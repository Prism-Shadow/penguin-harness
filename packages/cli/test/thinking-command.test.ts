import { describe, expect, it } from "vitest";
import {
  configuredThinkingLevel,
  parseThinkingCommand,
  parseThinkingLevel,
} from "../src/thinking-command.js";
import type { ThinkingConfigSource } from "../src/thinking-command.js";

describe("parseThinkingLevel", () => {
  it("accepts every level, none included (trimmed, case-insensitive)", () => {
    // A model that can turn thinking off lists "none"; one that cannot applies it as its lowest.
    expect(parseThinkingLevel("None")).toBe("none");
    expect(parseThinkingLevel("low")).toBe("low");
    expect(parseThinkingLevel("medium")).toBe("medium");
    expect(parseThinkingLevel("  HIGH ")).toBe("high");
    expect(parseThinkingLevel("xhigh")).toBe("xhigh");
    // "max" is MMSP's deepest thinking level; the flag and /thinking accept it because
    // both validate against core's DEFAULT_CHAT_THINKING_LEVELS.
    expect(parseThinkingLevel("MAX")).toBe("max");
  });

  it("rejects anything that is not a level", () => {
    expect(parseThinkingLevel("")).toBeNull();
    expect(parseThinkingLevel("x-high")).toBeNull();
  });
});

describe("parseThinkingCommand", () => {
  it("bare /thinking asks to show the current level", () => {
    expect(parseThinkingCommand("/thinking")).toEqual({ ok: true, level: null });
    expect(parseThinkingCommand("  /thinking  ")).toEqual({ ok: true, level: null });
  });

  it("/thinking <level> selects a tier", () => {
    expect(parseThinkingCommand("/thinking high")).toEqual({ ok: true, level: "high" });
    expect(parseThinkingCommand("/thinking  XHIGH ")).toEqual({ ok: true, level: "xhigh" });
  });

  it("reports the offending value for anything else", () => {
    expect(parseThinkingCommand("/thinking turbo")).toEqual({ ok: false, value: "turbo" });
    // Trailing extra tokens are part of the offending value, not silently dropped.
    expect(parseThinkingCommand("/thinking high now")).toEqual({ ok: false, value: "high now" });
  });
});

describe("configuredThinkingLevel (display mirror of core's resolution chain)", () => {
  const source = (
    agentLevel: "none" | "low" | "medium" | "high" | "xhigh" | "max" | undefined,
    projectDefault: "low" | "medium" | "high" | "xhigh" | "max" | undefined,
  ): ThinkingConfigSource => ({
    state: { systemConfig: agentLevel ? { model: { thinking_level: agentLevel } } : {} },
    projectConfig: projectDefault ? { default_chat: { thinking_level: projectDefault } } : {},
  });

  it("the Agent's explicit level wins over the Project default", () => {
    expect(configuredThinkingLevel(source("high", "low"))).toBe("high");
  });

  it("falls back to the Project default; with neither there is no built-in level (the model's own is core's)", () => {
    expect(configuredThinkingLevel(source(undefined, "xhigh"))).toBe("xhigh");
    expect(configuredThinkingLevel(source(undefined, undefined))).toBeUndefined();
  });

  it('a stored legacy "none" still displays as-is (never rewritten)', () => {
    expect(configuredThinkingLevel(source("none", "high"))).toBe("none");
  });
});

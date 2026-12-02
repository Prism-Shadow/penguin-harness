import { describe, expect, it } from "vitest";
import {
  configuredThinkingLevel,
  contextHasPriorHistory,
  parseThinkingCommand,
  parseThinkingLevel,
} from "../src/thinking-command.js";
import type { ThinkingConfigSource } from "../src/thinking-command.js";

describe("parseThinkingLevel", () => {
  it("accepts every canonical tier including 'none' (trimmed, case-insensitive)", () => {
    expect(parseThinkingLevel("none")).toBe("none");
    expect(parseThinkingLevel("low")).toBe("low");
    expect(parseThinkingLevel("medium")).toBe("medium");
    expect(parseThinkingLevel("  HIGH ")).toBe("high");
    expect(parseThinkingLevel("xhigh")).toBe("xhigh");
    expect(parseThinkingLevel("MAX")).toBe("max");
  });

  it("rejects empty strings and unknown tier names", () => {
    expect(parseThinkingLevel("")).toBeNull();
    expect(parseThinkingLevel("x-high")).toBeNull();
  });
});

describe("parseThinkingCommand", () => {
  it("bare /thinking asks to show the current level", () => {
    expect(parseThinkingCommand("/thinking")).toEqual({ ok: true, level: null });
    expect(parseThinkingCommand("  /thinking  ")).toEqual({ ok: true, level: null });
  });

  it("/thinking <level> selects a tier and default/unset clears the pin", () => {
    expect(parseThinkingCommand("/thinking none")).toEqual({ ok: true, level: "none" });
    expect(parseThinkingCommand("/thinking high")).toEqual({ ok: true, level: "high" });
    expect(parseThinkingCommand("/thinking  XHIGH ")).toEqual({ ok: true, level: "xhigh" });
    expect(parseThinkingCommand("/thinking default")).toEqual({ ok: true, level: "default" });
    expect(parseThinkingCommand("/thinking unset")).toEqual({ ok: true, level: "default" });
  });

  it("reports the offending value for anything else", () => {
    expect(parseThinkingCommand("/thinking turbo")).toEqual({ ok: false, value: "turbo" });
    // Trailing extra tokens are part of the offending value, not silently dropped.
    expect(parseThinkingCommand("/thinking high now")).toEqual({ ok: false, value: "high now" });
  });
});

describe("configuredThinkingLevel (single-pass resolution + optional clamping)", () => {
  const source = (
    agentLevel: "none" | "low" | "medium" | "high" | "xhigh" | "max" | undefined,
    projectDefault: "none" | "low" | "medium" | "high" | "xhigh" | "max" | undefined,
  ): ThinkingConfigSource => ({
    state: { systemConfig: agentLevel ? { model: { thinking_level: agentLevel } } : {} },
    projectConfig: projectDefault ? { default_chat: { thinking_level: projectDefault } } : {},
  });

  it("the Agent's explicit level wins over the Project default", () => {
    expect(configuredThinkingLevel(source("high", "low"))).toBe("high");
  });

  it("falls back to the Project default, and stays undefined when neither is set", () => {
    expect(configuredThinkingLevel(source(undefined, "xhigh"))).toBe("xhigh");
    expect(configuredThinkingLevel(source(undefined, undefined))).toBeUndefined();
  });

  it("clamps once against supported tiers without re-falling back on mandatory-thinking models", () => {
    expect(
      configuredThinkingLevel(source("none", "high"), ["low", "medium", "high"]),
    ).toBeUndefined();
    expect(configuredThinkingLevel(source("none", "high"), ["none", "low", "medium", "high"])).toBe(
      "none",
    );
    expect(configuredThinkingLevel(source(undefined, "medium"), ["low", "high", "max"])).toBe(
      "high",
    );
  });
});

describe("contextHasPriorHistory", () => {
  const ts = "2026-12-02T00:00:00.000Z";
  it("clears history only on a completed compaction_end or model switch, keeping it on aborted/fatal compactions", () => {
    const reqBegin = {
      type: "event_msg",
      timestamp: ts,
      payload: { type: "request_begin" },
    } as const;
    const compactAborted = {
      type: "event_msg",
      timestamp: ts,
      payload: { type: "compaction_end", mode: "summarize", status: "aborted" },
    } as const;
    const compactFatal = {
      type: "event_msg",
      timestamp: ts,
      payload: { type: "compaction_end", mode: "summarize", status: "fatal" },
    } as const;
    const compactDone = {
      type: "event_msg",
      timestamp: ts,
      payload: { type: "compaction_end", mode: "summarize", status: "completed" },
    } as const;

    expect(contextHasPriorHistory([reqBegin as never, compactAborted as never])).toBe(true);
    expect(contextHasPriorHistory([reqBegin as never, compactFatal as never])).toBe(true);
    expect(contextHasPriorHistory([reqBegin as never, compactDone as never])).toBe(false);
  });
});

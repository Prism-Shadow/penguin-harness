/**
 * The context ring's composition panel (features/chat/context-parts.ts).
 *
 * - The estimate is rescaled so the parts add up to the measured occupancy, and every per cent
 *   counts against the room up to compaction: the parts add up to the header, with the free
 *   room to 100.
 * - Every part has a hue of its own out of the palette for kinds, whatever the sizes are.
 * - The tool and file rankings scale on the same basis, each file keeping its name for display.
 * - An empty estimate or a closed context has nothing to break down.
 * - A file path splits on either separator, a root keeping its own separator as the directory.
 */
import { describe, expect, it } from "vitest";
import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
import {
  contextComposition,
  contextFill,
  formatShare,
  splitFilePath,
} from "@prismshadow/penguin-library-session/web/chat/context-parts";

function response(over: Partial<SessionContextResponse> = {}): SessionContextResponse {
  const base = {
    systemPrompt: 1000,
    toolDefs: 4000,
    userMessages: 1000,
    assistantMessages: 2000,
    toolRequests: 2000,
    toolResults: 10000,
    topTools: [
      { name: "read_file", tokens: 6000 },
      { name: "exec_command", tokens: 4000 },
    ],
    topFiles: [],
    contextClosed: false,
    compactionThreshold: null,
    ...over,
  };
  return {
    ...base,
    total:
      over.total ??
      base.systemPrompt +
        base.toolDefs +
        base.userMessages +
        base.assistantMessages +
        base.toolRequests +
        base.toolResults,
  };
}

/** The per cents a list prints, added up in tenths so no float error hides a gap. */
const sum = (shares: { percent: number }[]) =>
  shares.reduce((n, s) => n + Math.round(s.percent * 10), 0) / 10;

describe("contextComposition", () => {
  it("rescales the estimate so the parts add up to the measured occupancy", () => {
    // Estimate totals 20000; the provider measured 50000 of the 200000 before compaction.
    const c = contextComposition(response(), 50_000, 200_000)!;
    expect(c.parts.map((p) => p.tokens)).toEqual([2500, 10_000, 2500, 5000, 5000, 25_000]);
    expect(c.parts.map((p) => p.percent)).toEqual([1.3, 5, 1.2, 2.5, 2.5, 12.5]);
    expect(c.free).toEqual({ tokens: 150_000, percent: 75 });
  });

  it("adds up to the header, and with the free room to 100, at any size", () => {
    const sizes = [7, 24, 350, 2797, 39_024, 128_000, 255_999, 256_000, 300_000];
    for (const now of sizes)
      for (const basis of [24_576, 256_000, 967_232]) {
        const c = contextComposition(
          response({
            systemPrompt: 3279,
            toolDefs: 2616,
            userMessages: 65,
            assistantMessages: 562,
            toolRequests: 38,
            toolResults: 51,
          }),
          now,
          basis,
        )!;
        expect(c.parts.reduce((n, p) => n + p.tokens, 0)).toBe(now);
        expect(sum(c.parts)).toBe(contextFill(now, basis));
        expect(sum([...c.parts, c.free])).toBe(Math.max(100, contextFill(now, basis)));
        expect(c.free.tokens).toBe(Math.max(0, basis - now));
      }
  });

  it("says 100 when the room is gone, not before, and how far past it the context is", () => {
    expect(contextFill(255_999, 256_000)).toBe(99.9);
    expect(contextFill(256_000, 256_000)).toBe(100);
    expect(contextFill(300_000, 256_000)).toBe(117.2);
    const over = contextComposition(response(), 300_000, 256_000)!;
    expect(over.free).toEqual({ tokens: 0, percent: 0 });
  });

  it("gives each part one hue of the palette for kinds, whatever the sizes are", () => {
    const colours = (c: ReturnType<typeof contextComposition>) =>
      Object.fromEntries(c!.parts.map((p) => [p.key, p.color]));
    const first = colours(contextComposition(response(), 1000, 200_000));
    const turned = response({ systemPrompt: 90_000, toolResults: 0, userMessages: 0, toolDefs: 1 });
    expect(colours(contextComposition(turned, 150_000, 200_000))).toEqual(first);
    const used = Object.values(first);
    expect(new Set(used).size).toBe(6);
    // The first six of the palette can stand beside each other in any order; the ramp cannot.
    for (const colour of used) expect(colour).toMatch(/^bg-kind-[1-6]$/);
  });

  it("scales the tool ranking on the same basis, as shares of the same room", () => {
    const c = contextComposition(response(), 50_000, 200_000)!;
    expect(c.tools).toEqual([
      { name: "read_file", tokens: 15_000, percent: 7.5 },
      { name: "exec_command", tokens: 10_000, percent: 5 },
    ]);
  });

  it("scales the file ranking the same way and keeps each file's name for display", () => {
    const c = contextComposition(
      response({
        topFiles: [
          { path: "src/state/config.ts", tokens: 5000, ops: { read: 2, edit: 1, write: 0 } },
          { path: "~/notes.md", tokens: 1000, ops: { read: 1, edit: 0, write: 0 } },
        ],
      }),
      50_000,
      200_000,
    )!;
    expect(c.files).toEqual([
      {
        path: "src/state/config.ts",
        name: "config.ts",
        ops: { read: 2, edit: 1, write: 0 },
        tokens: 12_500,
        percent: 6.3,
      },
      {
        path: "~/notes.md",
        name: "notes.md",
        ops: { read: 1, edit: 0, write: 0 },
        tokens: 2500,
        percent: 1.3,
      },
    ]);
  });

  it("has nothing to break down for an empty estimate or a closed context", () => {
    const empty = response({
      systemPrompt: 0,
      toolDefs: 0,
      userMessages: 0,
      assistantMessages: 0,
      toolRequests: 0,
      toolResults: 0,
      topTools: [],
    });
    expect(empty.total).toBe(0);
    expect(contextComposition(empty, 0, 200_000)).toBeNull();
    // A completed compaction closed the context these figures describe; the next one is unmeasured.
    expect(contextComposition(response({ contextClosed: true }), 50_000, 200_000)).toBeNull();
  });
});

describe("formatShare", () => {
  it("prints one decimal, and never a bare zero for something that is there", () => {
    expect(formatShare({ tokens: 24_200, percent: 9.5 })).toBe("9.5%");
    expect(formatShare({ tokens: 7680, percent: 3 })).toBe("3.0%");
    expect(formatShare({ tokens: 24, percent: 0 })).toBe("<0.1%");
    expect(formatShare({ tokens: 0, percent: 0 })).toBe("0%");
    expect(formatShare({ tokens: 256_000, percent: 100 })).toBe("100%");
  });
});

describe("splitFilePath", () => {
  it("splits on either separator, keeping a root's own separator as the directory", () => {
    expect(splitFilePath("src/state/config.ts")).toEqual({ name: "config.ts", dir: "src/state" });
    expect(splitFilePath("C:\\ws\\src\\a.ts")).toEqual({ name: "a.ts", dir: "C:\\ws\\src" });
    expect(splitFilePath("/etc/hosts")).toEqual({ name: "hosts", dir: "/etc" });
    expect(splitFilePath("/hosts")).toEqual({ name: "hosts", dir: "/" });
    expect(splitFilePath("README.md")).toEqual({ name: "README.md", dir: "" });
  });
});

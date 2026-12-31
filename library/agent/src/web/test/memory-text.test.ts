/**
 * A memory's text taken apart: what its title says already is left out, the reason and the use are parts of their own, and nothing else is lost.
 */
import { describe, expect, it } from "vitest";
import { memoryParts } from "@prismshadow/penguin-library-agent/web/agents/memory-text";

const FRONT =
  "---\nname: tide-api-quirk\ndescription: Wait once more\nupdated_at: 2026-12-20\n---\n\n";

describe("a memory's text", () => {
  it("leaves out what the title already says", () => {
    expect(memoryParts(`${FRONT}Wait once more.\n\nThe API lags.`, "Wait once more")).toEqual([
      { text: "The API lags." },
    ]);
    expect(memoryParts(`${FRONT}**对比数据时用表格**。`, "对比数据时用表格")).toEqual([]);
    expect(memoryParts(`${FRONT}Wait once more, twice at noon.`, "Wait once more")).toEqual([
      { text: "Wait once more, twice at noon." },
    ]);
  });

  it("tells the reason from the use", () => {
    const apart = [
      { label: "why", text: "It was late." },
      { label: "apply", text: "Ask again.\n\n- twice" },
    ];
    for (const body of [
      "**Why:** It was late.\n**How to apply:** Ask again.\n\n- twice",
      "Why: It was late. How to apply: Ask again.\n\n- twice",
      "**Why**: It was late.\n\nHow to apply：Ask again.\n\n- twice",
      "**原因：**It was late.\n**怎么用：**Ask again.\n\n- twice",
    ]) {
      expect(memoryParts(FRONT + body, "x")).toEqual(apart);
    }
  });

  it("takes no word in a sentence for a label, and leaves code as written", () => {
    const plain = "Nobody knows why: it stays.";
    expect(memoryParts(plain, "x")).toEqual([{ text: plain }]);
    const code = "```yaml\nwhy: 1\n```";
    expect(memoryParts(code, "x")).toEqual([{ text: code }]);
    const tildes = "~~~sh\nwhy: 1\n~~~";
    expect(memoryParts(tildes, "x")).toEqual([{ text: tildes }]);
  });
});

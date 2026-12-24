/**
 * What a memory says, taken apart (library/agent/src/web/agents/memory-text.ts).
 *
 * - The frontmatter is never text; a first paragraph that only repeats the description is left
 *   out, whatever ends it, and one that says more stays.
 * - The reason and the use, as the memory prompt asks for them or in Chinese, on lines of their
 *   own or run together on one, are parts of their own, in the order they were written.
 * - The words in a sentence are no label, and a memory with a code block is left as written.
 * - A memory goes by its description, and by its name only without one.
 */
import { describe, expect, it } from "vitest";
import {
  memoryParts,
  memorySentence,
} from "@prismshadow/penguin-library-agent/web/agents/memory-text";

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

  it("takes a list's or a quote's mark along with its label", () => {
    const apart = [
      { text: "Fact." },
      { label: "why", text: "It was late." },
      { label: "apply", text: "Ask again.\nTwice." },
    ];
    for (const body of [
      "Fact.\n\n- **Why:** It was late.\n- **How to apply:** Ask again.\nTwice.",
      "Fact.\n\n* Why: It was late.\n* How to apply: Ask again.\nTwice.",
      "Fact.\n\n1. **Why:** It was late.\n2. **How to apply:** Ask again.\nTwice.",
      "Fact.\n\n> **Why:** It was late.\n>\n> **How to apply:** Ask again.\n> Twice.",
    ]) {
      expect(memoryParts(FRONT + body, "x")).toEqual(apart);
    }
  });

  it("keeps the order, and loses nothing", () => {
    expect(memoryParts("Fact.\n\n**How to apply:** Do.\n**Why:** Because.", "x")).toEqual([
      { text: "Fact." },
      { label: "apply", text: "Do." },
      { label: "why", text: "Because." },
    ]);
  });

  it("takes no word in a sentence for a label, and leaves code as written", () => {
    const plain = "Nobody knows why: it stays.";
    expect(memoryParts(plain, "x")).toEqual([{ text: plain }]);
    const code = "```yaml\nwhy: 1\n```";
    expect(memoryParts(code, "x")).toEqual([{ text: code }]);
    const tildes = "~~~sh\nwhy: 1\n~~~";
    expect(memoryParts(tildes, "x")).toEqual([{ text: tildes }]);
  });

  it("goes by its sentence, and by its name only without one", () => {
    expect(memorySentence({ title: "tide-api-quirk", description: " Wait. " })).toBe("Wait.");
    expect(memorySentence({ title: "tide-api-quirk", description: "" })).toBe("tide-api-quirk");
  });
});

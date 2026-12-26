/**
 * The bridge-to-chat drafts of the Memory tab, deliberately minimal (the save mechanics live in
 * the agent's Memory prompt): edit names the memory and ends with a trailing "what to change"
 * line; add names the scope by kind and carries the required content — in whichever language is
 * active.
 */
import { afterEach, describe, expect, it } from "vitest";
import { en, S, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  buildMemoryAddPrompt,
  buildMemoryEditPrompt,
} from "@prismshadow/penguin-library-agent/web/agents/memory-chat-prompts";

afterEach(() => setActiveStrings(zh));

describe("buildMemoryEditPrompt", () => {
  it("names the memory and leaves the requirement line trailing", () => {
    const prompt = buildMemoryEditPrompt("prefers-pnpm");
    expect(prompt).toContain("prefers-pnpm");
    // Minimal on purpose: no file path, no index-upkeep instructions — the Memory prompt has them.
    expect(prompt).not.toContain("/");
    expect(prompt).not.toContain("MEMORY.md");
    // The requirement line trails, so the user just keeps typing at the end of the draft.
    expect(prompt.endsWith(S.memory.editPromptTail)).toBe(true);
  });

  it("appends the modal's requirement after the trailing line, and trims it", () => {
    const prompt = buildMemoryEditPrompt("t", "  改成两条命令  ");
    expect(prompt.endsWith("改成两条命令")).toBe(true);
    // Empty and whitespace-only requirements leave the line trailing for the composer.
    expect(buildMemoryEditPrompt("t", "   ")).toBe(buildMemoryEditPrompt("t"));
  });

  it("follows the active language", () => {
    const zhPrompt = buildMemoryEditPrompt("t");
    setActiveStrings(en);
    const enPrompt = buildMemoryEditPrompt("t");
    expect(enPrompt).not.toBe(zhPrompt);
    expect(enPrompt.endsWith(en.memory.editPromptTail)).toBe(true);
  });

  it("includes the topic file name when it differs from the display title", () => {
    const prompt = buildMemoryEditPrompt(
      "Testing Conventions",
      "更新命令",
      "testing-conventions.md",
    );
    expect(prompt).toContain("Testing Conventions (testing-conventions.md)");
    expect(prompt).not.toContain("/");
    expect(prompt.endsWith("更新命令")).toBe(true);
  });
});

describe("buildMemoryAddPrompt", () => {
  it("names the scope by kind and ends with the trimmed content", () => {
    const user = buildMemoryAddPrompt("user", "  喜欢用 pnpm，Node 版本固定 24  ");
    expect(user).toContain(S.memory.addPromptLead.user);
    expect(user.endsWith("喜欢用 pnpm，Node 版本固定 24")).toBe(true);
    // The two scopes read differently, so a wrong lead cannot pass as the right one.
    expect(buildMemoryAddPrompt("workspace", "c")).not.toBe(buildMemoryAddPrompt("user", "c"));
    expect(buildMemoryAddPrompt("workspace", "c")).toContain(S.memory.addPromptLead.workspace);
  });

  it("follows the active language", () => {
    const zhPrompt = buildMemoryAddPrompt("user", "c");
    setActiveStrings(en);
    const enPrompt = buildMemoryAddPrompt("user", "c");
    expect(enPrompt).not.toBe(zhPrompt);
    expect(enPrompt).toContain(en.memory.addPromptLead.user);
  });
});

/** A heading whose words come into focus one after another is still one plain text. */
import { describe, expect, it } from "vitest";
import { wordsOf } from "../src/lib/scroll/focus-heading";

describe("a heading that comes into focus", () => {
  it.each(["深度适配各家模型和消息软件，Agent 始终是同一个。", "Say it, and the app is there."])(
    "keeps its text: %s",
    (text) => {
      expect(wordsOf(text).join("")).toBe(text);
      expect(wordsOf(text).length).toBeGreaterThan(3);
    },
  );
});

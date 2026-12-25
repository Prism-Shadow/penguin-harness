/**
 * What stands after a model's name (tag-room.ts).
 *
 * Given a name, its tags and the room the other columns take,
 * When the table is as wide as in a 1440 px window,
 * Then the usual names keep their tags as words, a long name has them counted, and the width at
 *   which the words show grows with the name, the tags and the columns.
 */
import { describe, expect, it } from "vitest";
import { tagRoom, wordsWidth } from "../models/tag-room";

const step = (name: string, tags: string[], columns = 24, mark = false) =>
  ["sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "5xl"].indexOf(
    /^@(\w+)\//.exec(tagRoom(name, tags, { columns: () => columns, mark }).count)![1]!,
  );

describe("tagRoom", () => {
  it("shows a usual name's tags from 42rem, and a long name's later", () => {
    expect(step("DeepSeek V4.1 Flash", ["默认", "省 50%"])).toBe(4);
    expect(step("DeepSeek V4 Flash Vision Exp", ["默认", "省 50%"], 24, true)).toBeGreaterThan(4);
  });

  it("asks for no less with a longer name, another tag, a logo or another column", () => {
    const least = step("Flint", ["省 50%"], 18);
    expect(step("Flint of a longer name than most", ["省 50%"], 18)).toBeGreaterThan(least);
    expect(step("Flint", ["默认", "单独密钥", "省 50%"], 18)).toBeGreaterThanOrEqual(least);
    expect(step("Flint", ["省 50%"], 18, true)).toBeGreaterThanOrEqual(least);
    expect(step("Flint", ["省 50%"], 30)).toBeGreaterThan(least);
  });

  it("hides the words exactly where their number shows", () => {
    const { words, count } = tagRoom("Flint", ["省 50%"], { columns: () => 24, mark: false });
    expect(words.replace("@max-", "@")).toBe(count);
  });

  it("waits for the width from which there is room at every wider one too", () => {
    // Another column comes at 36rem and takes the room again until 48rem.
    const columns = (rem: number) => (rem >= 36 ? 34 : 12);
    expect(tagRoom("Flint", ["省 50%"], { columns: () => 12, mark: false }).count).toBe(
      "@sm/models:hidden",
    );
    expect(tagRoom("Flint", ["省 50%"], { columns, mark: false }).count).toBe("@2xl/models:hidden");
  });

  it("counts a Chinese character as one em and a letter as about half", () => {
    expect(wordsWidth("默认")).toBe(2);
    expect(wordsWidth("name")).toBeCloseTo(2.08);
  });
});

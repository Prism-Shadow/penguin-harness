/**
 * What the palette asks the server for (lib/palette/conversation-search.ts):
 *
 * - an Agent is asked for the longest word its own name does not hold, in the query's order when
 *   two are as long, and for its latest conversations when its name holds the whole query;
 * - the total counts the machines searched and nothing else.
 */
import { describe, expect, it } from "vitest";
import { conversationTotal, searchWord } from "../src/lib/palette/conversation-search";
import { workspaceGroupKey } from "../src/lib/session-grouping";

describe("searchWord", () => {
  it("asks for the longest word the Agent's name does not hold", () => {
    expect(searchWord("harbour", "General Agent")).toBe("harbour");
    expect(searchWord("the harbour route", "General Agent")).toBe("harbour");
    expect(searchWord("general harbour", "General Agent")).toBe("harbour");
    expect(searchWord("general harbour", "Researcher")).toBe("general");
    expect(searchWord("贴纸 重做评估", "General Agent")).toBe("重做评估");
  });

  it("asks for no word when the name holds the query", () => {
    expect(searchWord("general", "General Agent")).toBeUndefined();
    expect(searchWord("agent GEN", "General Agent")).toBeUndefined();
    expect(searchWord("", "General Agent")).toBeUndefined();
  });
});

describe("conversationTotal", () => {
  const counts = new Map([
    [
      "a",
      {
        [workspaceGroupKey("/srv/app")]: { active: 7 },
        [workspaceGroupKey("/srv/app", "m1")]: { active: 2 },
      },
    ],
    ["b", { [workspaceGroupKey("")]: { active: 30 } }],
  ]);

  it("adds up every Agent's, where the search looks", () => {
    expect(conversationTotal(counts, "all")).toBe(39);
    expect(conversationTotal(counts, null)).toBe(37);
    expect(conversationTotal(counts, "m1")).toBe(2);
    expect(conversationTotal(counts, "m2")).toBe(0);
  });
});

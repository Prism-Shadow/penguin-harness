/**
 * What the background agent is shown of a page: the passages it asked for.
 *
 * - Any of the words counts, and each passage comes with the lines around it.
 * - Where a page has the words nearly everywhere, the lines with the most of them are shown.
 */
import { describe, expect, it } from "vitest";
import { passages } from "../hooks/web.mjs";

const page = (at: Record<number, string>, length = 200) =>
  Array.from({ length }, (_, i) => at[i] ?? `line ${i}`).join("\n");

describe("the passages of a page", () => {
  it("has the lines around each word, and says where it leaves out", () => {
    const text = passages(
      page({ 50: "The option was removed.", 120: "Use Streams." }),
      "REMOVED,streams",
    );
    expect(text).toContain("line 49\nThe option was removed.\nline 51");
    expect(text).toContain("Use Streams.");
    expect(text).toContain("[…]");
    expect(text).not.toContain("line 80");
  });

  it("puts the lines with most of the words before those with one", () => {
    const everywhere = Object.fromEntries(Array.from({ length: 190 }, (_, i) => [i, `proxy ${i}`]));
    const text = passages(
      page({ ...everywhere, 195: "http2 through a proxy agent" }),
      "http2 proxy agent",
    );
    expect(text).toContain("http2 through a proxy agent");
    expect(text.split("\n").length).toBeLessThan(190);
  });

  it("is empty when no word is there", () => {
    expect(passages(page({}), "absent")).toBe("");
  });
});

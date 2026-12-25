// @vitest-environment jsdom
/**
 * The market list keeps its order while it is read (library/plugin/src/web/stable-order.ts).
 *
 * - Given rows on screen, rows that arrive later — even ones the market's order would put first —
 *   join after them, and the rows already shown keep their positions.
 * - Given a row that leaves (a filter, a re-read), the rest close up in their order.
 * - Given the reader changes the tab or a filter, or searches, the market's order decides again.
 * - Given a search is cleared, the list is the one from before it, also where rows came meanwhile.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { stableOrder, useStableOrder } from "@prismshadow/penguin-library-plugin/web/stable-order";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

/** The list as a reader sees it: rows in the market's order (alphabetical, as the curation's fallback is). */
function List({
  names,
  reset,
  search = "",
}: {
  names: readonly string[];
  reset: string;
  search?: string;
}) {
  const rows = useStableOrder([...names].sort(), (name) => name, reset, search);
  return h(
    "ul",
    null,
    rows.map((name) => h("li", { key: name }, name)),
  );
}
const shown = () => [...document.querySelectorAll("li")].map((li) => li.textContent);

describe("the market list's order while it is read", () => {
  afterEach(() => unmountAll());

  it("appends late-arriving items, and existing rows keep their positions", async () => {
    const page = await mount(h(List, { names: ["delta", "kilo", "papa"], reset: "all" }));
    expect(shown()).toEqual(["delta", "kilo", "papa"]);
    // A slow source answers: two of its rows sort before everything on screen.
    await page.rerender(
      h(List, { names: ["delta", "kilo", "papa", "alpha", "echo"], reset: "all" }),
    );
    expect(shown()).toEqual(["delta", "kilo", "papa", "alpha", "echo"]);
    // Another arrives later still: it goes last, the rest stay put.
    await page.rerender(
      h(List, { names: ["delta", "kilo", "papa", "alpha", "echo", "bravo"], reset: "all" }),
    );
    expect(shown()).toEqual(["delta", "kilo", "papa", "alpha", "echo", "bravo"]);
  });

  it("closes up when a row leaves, and sorts afresh when the reader changes the view", async () => {
    const page = await mount(h(List, { names: ["delta", "kilo"], reset: "all" }));
    await page.rerender(h(List, { names: ["delta", "kilo", "alpha"], reset: "all" }));
    await page.rerender(h(List, { names: ["kilo", "alpha"], reset: "all" }));
    expect(shown()).toEqual(["kilo", "alpha"]);
    await page.rerender(h(List, { names: ["kilo", "alpha"], reset: "office" }));
    expect(shown()).toEqual(["alpha", "kilo"]);
  });

  it("is the list from before once a search is cleared, a row that came meanwhile at its end", async () => {
    const page = await mount(h(List, { names: ["kilo", "papa"], reset: "all" }));
    await page.rerender(h(List, { names: ["kilo", "papa", "alpha"], reset: "all" }));
    await page.rerender(h(List, { names: ["papa", "alpha"], reset: "all", search: "p" }));
    expect(shown()).toEqual(["alpha", "papa"]);
    await page.rerender(h(List, { names: ["papa", "alpha", "ap"], reset: "all", search: "p" }));
    expect(shown()).toEqual(["alpha", "papa", "ap"]);
    await page.rerender(h(List, { names: ["kilo", "papa", "alpha", "ap"], reset: "all" }));
    expect(shown()).toEqual(["kilo", "papa", "alpha", "ap"]);
    // A category chosen during a search is a new list.
    await page.rerender(h(List, { names: ["papa"], reset: "office", search: "p" }));
    await page.rerender(h(List, { names: ["kilo", "papa", "alpha"], reset: "all" }));
    expect(shown()).toEqual(["alpha", "kilo", "papa"]);
  });

  it("takes the market's order when nothing has been shown", () => {
    expect(stableOrder(null, ["b", "a"])).toEqual(["b", "a"]);
    expect(stableOrder(["b", "a"], ["a", "c", "b"])).toEqual(["b", "a", "c"]);
  });
});

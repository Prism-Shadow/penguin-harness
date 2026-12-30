// @vitest-environment jsdom
/**
 * ActivityStretch (src/components/chat/activity-stretch/activity-stretch.tsx) on a real page
 * (test/helpers/dom.ts): a stretch of rows folded into one line.
 *
 * - Given one row, there is no line; when a second joins, the line stands for both, closed.
 * - A click opens it to the rows and a second folds them away; folded, its jump targets stand in
 *   for them.
 * - What is being worked on is named only while something is.
 * - A search shows the rows, and leaves the line closed when it ends.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import {
  ActivityStretch,
  type ActivityStretchProps,
} from "../src/components/chat/activity-stretch/activity-stretch";
import { click, mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const stretch = (rows: string[], over: Partial<ActivityStretchProps> = {}) =>
  h(ActivityStretch, {
    folded: rows.length > 1,
    title: `${rows.length} steps`,
    marks: h("i", { id: "mark" }),
    ...over,
    children: rows.map((row) => h("p", { key: row }, row)),
  });
const rowsShown = () => Array.from(document.querySelectorAll("p")).map((row) => row.textContent);
const line = () => document.querySelector<HTMLElement>("button[aria-expanded]");
const marked = () => document.getElementById("mark") !== null;

describe("ActivityStretch", () => {
  it("shows one row as it is, and folds as the second joins", async () => {
    const view = await mount(stretch(["one"]));
    expect(line()).toBeNull();
    expect(rowsShown()).toEqual(["one"]);

    await view.rerender(stretch(["one", "two"]));
    expect(line()!.textContent).toBe("2 steps");
    expect(line()!.getAttribute("aria-expanded")).toBe("false");
    expect(rowsShown()).toEqual([]);
    expect(marked()).toBe(true);
  });

  it("opens and folds by a click", async () => {
    await mount(stretch(["one", "two"]));
    await click(line()!);
    expect(rowsShown()).toEqual(["one", "two"]);
    expect(marked()).toBe(false);
    await click(line()!);
    expect(line()!.getAttribute("aria-expanded")).toBe("false");
    expect(marked()).toBe(true);
  });

  it("names the step at hand only while it is worked on", async () => {
    const view = await mount(stretch(["one", "two"], { active: true, detail: "Read notes" }));
    expect(line()!.textContent).toContain("Read notes");
    await view.rerender(stretch(["one", "two"], { detail: "Read notes" }));
    expect(line()!.textContent).toBe("2 steps");
  });

  it("shows its rows to a search and folds again after it", async () => {
    const view = await mount(stretch(["one", "two"], { reveal: true }));
    expect(rowsShown()).toEqual(["one", "two"]);
    await view.rerender(stretch(["one", "two"]));
    expect(line()!.getAttribute("aria-expanded")).toBe("false");
  });
});

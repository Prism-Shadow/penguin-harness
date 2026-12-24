// @vitest-environment jsdom
/**
 * A row on its way out of a `MotionList` is lifted out of the flow without a style sheet: adding one
 * has the browser look at the styles of the whole page again, in the frame in which rows move.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { MotionItem, MotionList } from "@prismshadow/penguin-kit";
import { mount, run, unmountAll } from "../helpers/dom";

const list = (...rows: string[]) =>
  h(
    "ul",
    null,
    h(
      MotionList,
      null,
      rows.map((row) =>
        h(MotionItem, {
          key: row,
          id: row,
          render: h("li", { style: { position: "relative", width: "100px", height: "20px" } }),
        }),
      ),
    ),
  );
const row = (id: string) => document.getElementById(id)!;
/** `motion` brings what lets a row leave with an animation after the first render. */
const loaded = () => run(() => new Promise((done) => setTimeout(done, 200)));
const sheets = () => document.querySelectorAll("style").length;

afterEach(unmountAll);

it("lifts a leaving row by its own style, and adds no style sheet", async () => {
  const { rerender } = await mount(list("a", "b"));
  await loaded();
  const before = sheets();
  await rerender(list("b"));
  expect(row("a").style.position).toBe("absolute");
  expect(row("a").style.getPropertyPriority("position")).toBe("important");
  expect(row("a").style.width).toBe("100px");
  expect(row("a").style.left).toBe("0px");
  expect(row("a").hasAttribute("inert")).toBe(true);
  expect(row("b").style.position).toBe("relative");
  expect(sheets()).toBe(before);
});

it("gives a row that comes back its own style again", async () => {
  const { rerender } = await mount(list("a", "b"));
  await loaded();
  await rerender(list("b"));
  expect(row("a").style.position).toBe("absolute");
  await rerender(list("a", "b"));
  expect(row("a").style.position).toBe("relative");
  expect(row("a").style.getPropertyPriority("position")).toBe("");
  expect(row("a").style.height).toBe("20px");
  expect(row("a").style.top).toBe("");
  expect(row("a").hasAttribute("inert")).toBe(false);
});

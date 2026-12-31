/**
 * What the window's top row takes from an app's page (lib/frame-title.ts): the row as the page says
 * it, without the parts that are wrong, and never a second thing with the same id.
 */
import { expect, it } from "vitest";
import { titleRowOf } from "../src/lib/frame-title";

it("has no row without a title", () => {
  for (const said of [null, undefined, "Harbour plan", [], {}, { title: " " }, { title: 3 }])
    expect(titleRowOf(said)).toBeNull();
});

it("leaves out what is wrong and keeps the rest", () => {
  const row = titleRowOf({
    title: "Board",
    status: 7,
    back: { label: "Without an id" },
    disabled: "yes",
    buttons: [
      null,
      { id: "a" },
      { id: "b", label: "B", icon: "rocket", menu: "none" },
      { id: "b", label: "The same id" },
      {
        id: "c",
        label: "C",
        menu: [
          [],
          [
            { id: "b", label: "Also taken" },
            { id: "d", label: "D" },
            { id: "e", label: "E", menu: [{ id: "d", label: "Taken" }] },
            { id: "f", label: "F", menu: [{ id: "g", label: "G", disabled: true }] },
          ],
        ],
      },
    ],
  });
  expect(row).toEqual({
    title: "Board",
    status: "",
    back: null,
    disabled: false,
    buttons: [
      { id: "b", label: "B", disabled: false, primary: false },
      {
        id: "c",
        label: "C",
        disabled: false,
        primary: false,
        menu: [
          [
            { id: "d", label: "D", disabled: false },
            {
              id: "f",
              label: "F",
              disabled: false,
              menu: [{ id: "g", label: "G", disabled: true }],
            },
          ],
        ],
      },
    ],
  });
  expect(titleRowOf({ title: "Board", buttons: { 0: { id: "a", label: "A" } } })?.buttons).toEqual(
    [],
  );
});

/**
 * What the window's top row takes from an app's page (lib/frame-title.ts): the row as the page says
 * it, without the parts that are wrong, and never a second thing with the same id.
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { titleRowOf } from "../src/lib/frame-title";

it("reads the row a page says", () => {
  const row = titleRowOf({
    title: "Harbour\n plan",
    status: "Saved",
    back: { id: "decks", label: "All decks" },
    buttons: [
      {
        id: "file",
        label: "File",
        menu: [
          [{ id: "new", label: "New" }],
          [{ id: "save", label: "Save", shortcut: "⌘S", disabled: true }],
        ],
      },
      { id: "jobs", label: "History", value: "3", choices: [{ value: "3", label: "Tides" }] },
      { id: "rail", label: "Ask AI", icon: "panel", pressed: false, hint: "Show  Ask AI" },
      { id: "present", label: "Present", icon: "play", primary: true, disabled: true },
    ],
  });
  expect(row).toEqual({
    title: "Harbour plan",
    status: "Saved",
    disabled: false,
    back: { id: "decks", label: "All decks", disabled: false },
    buttons: [
      {
        id: "file",
        label: "File",
        disabled: false,
        primary: false,
        menu: [
          [{ id: "new", label: "New", disabled: false }],
          [{ id: "save", label: "Save", disabled: true, shortcut: "⌘S" }],
        ],
      },
      {
        id: "jobs",
        label: "History",
        disabled: false,
        primary: false,
        value: "3",
        choices: [{ value: "3", label: "Tides" }],
      },
      {
        id: "rail",
        label: "Ask AI",
        disabled: false,
        primary: false,
        icon: "panel",
        pressed: false,
        hint: "Show Ask AI",
      },
      { id: "present", label: "Present", disabled: true, primary: true, icon: "play" },
    ],
  });
});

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
        menu: [[{ id: "d", label: "D", disabled: false }]],
      },
    ],
  });
  expect(titleRowOf({ title: "Board", buttons: { 0: { id: "a", label: "A" } } })?.buttons).toEqual(
    [],
  );
});

it("is said by the built-in apps with one and the same helper", () => {
  const said = [
    "use-bento-slides/workbenches/slides",
    "multimodal-tools/workbenches/images",
    "penguin-support/workbenches/support",
  ].map((app) =>
    readFileSync(new URL(`../../../plugins/${app}/ui/title-row.js`, import.meta.url), "utf8"),
  );
  expect(new Set(said).size).toBe(1);
});

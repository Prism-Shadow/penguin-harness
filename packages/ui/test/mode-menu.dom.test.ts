// @vitest-environment jsdom
/**
 * The mode menu (src/components/chat/mode-menu) on a real page.
 *
 * - The button names the modes that are on. A press on a mode's name flips its switch once, and
 *   the menu stays open for the next. What a mode does shows from the "?" beside its name.
 * - An offer is added by a press on its row, and cannot be pressed again while on its way.
 * - Held, the button names no mode, the menu opens and nothing in it changes.
 */
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ModeMenu, type ModeMenuProps } from "../src/components/chat/mode-menu/mode-menu";
import { click, mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const item = (name: string, label: string) => ({
  name,
  label,
  glyph: null,
  description: `What ${label} does`,
});

async function openMenu(props: Partial<ModeMenuProps>) {
  const onToggle = vi.fn();
  const onAdd = vi.fn();
  await mount(
    h(ModeMenu, {
      label: "Modes",
      modes: [
        { ...item("plan", "Plan"), on: true },
        { ...item("review", "Review"), on: false },
      ],
      words: { add: "Add", adding: "Adding" },
      onToggle,
      onAdd,
      ...props,
    }),
  );
  await click(document.querySelector<HTMLElement>("button")!);
  return { onToggle, onAdd };
}
const text = (words: string) =>
  [...document.querySelectorAll<HTMLElement>("span, label")].find(
    (el) => el.textContent === words,
  )!;
const switches = () => [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')];

it("says what is on, and flips a mode from its name with the menu left open", async () => {
  const { onToggle } = await openMenu({});
  expect(document.querySelector("button")!.getAttribute("aria-label")).toBe("Modes: Plan");
  expect(switches().map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  await click(text("Review"));
  expect(onToggle.mock.calls).toEqual([["review"]]);
  await click(switches()[0]!);
  expect(onToggle.mock.calls).toEqual([["review"], ["plan"]]);
});

it('explains a mode from the "?" beside its name, without flipping it', async () => {
  const { onToggle } = await openMenu({});
  expect(document.body.textContent).not.toContain("What Review does");
  await click(document.querySelector<HTMLElement>('button[aria-label*="Review"]:not([role])')!);
  expect(document.querySelector('[role="tooltip"]')!.textContent).toBe("What Review does");
  expect(onToggle).not.toHaveBeenCalled();
});

it("adds an offer from its row, once", async () => {
  const offers = [
    { ...item("explore", "Explore"), adding: false },
    { ...item("evolve", "Evolve"), adding: true },
  ];
  const { onAdd } = await openMenu({ modes: [], offers });
  await click(text("Explore"));
  await click(text("Evolve"));
  expect(onAdd.mock.calls).toEqual([["explore"]]);
});

it("changes nothing while held, and says why", async () => {
  const { onToggle, onAdd } = await openMenu({
    held: true,
    note: "A goal runs without modes.",
    offers: [{ ...item("explore", "Explore"), adding: false }],
  });
  expect(document.querySelector("button")!.getAttribute("aria-label")).toBe("Modes");
  expect(document.querySelector('[role="status"]')!.textContent).toBe("A goal runs without modes.");
  await click(switches()[1]!);
  await click(text("Explore"));
  expect(onToggle).not.toHaveBeenCalled();
  expect(onAdd).not.toHaveBeenCalled();
});

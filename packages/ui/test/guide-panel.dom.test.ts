// @vitest-environment jsdom
/**
 * How much of its list a guide panel shows in the room it is given (guide-panel.tsx), on a page
 * whose rows have heights.
 *
 * - Given room for every step, all of them are shown and nothing says there are more.
 * - Given less, the list ends at the end of a step, never inside one, with the open step in view,
 *   and a line under it counts the steps out of sight; the line leads to them and back.
 * - Given another step opened after that, it is the open one that is in view.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { GuidePanel } from "../src/components/overlays/guide-panel/guide-panel";
import type { GuidePanelStep } from "../src/components/overlays/guide-panel/guide-panel";
import { mount, unmountAll } from "./helpers/dom";

const ROW = 24;
const OPEN_ROW = 84;
const PAD = 4;
const HEADER = 40;
const LINE = 28;
const LIST = 5 * ROW + OPEN_ROW + 2 * PAD;

const heightOf = (el: Element): number => {
  if (el.matches("[data-guide-step]")) return el.matches('[data-open="true"]') ? OPEN_ROW : ROW;
  if (el.matches("[data-guide-more]")) return LINE;
  if (el.matches("[data-corner-scroll]"))
    return parseFloat((el as HTMLElement).style.height) || LIST;
  if (el.matches("[data-guide-panel]"))
    return HEADER + [...el.children].slice(1).reduce((sum, child) => sum + heightOf(child), 0);
  return 0;
};
const topOf = (el: Element): number =>
  el.previousElementSibling === null
    ? PAD
    : topOf(el.previousElementSibling) + heightOf(el.previousElementSibling);

const steps: GuidePanelStep[] = ["a", "b", "c", "d", "e", "f"].map((id) => ({
  id,
  title: `Step ${id}`,
  state: "todo",
  stateLabel: "To do",
  description: "What it gives.",
}));
const panel = (openId: string, maxHeight: number) =>
  h(GuidePanel, {
    title: "Get started",
    steps,
    openId,
    maxHeight,
    onOpen: () => undefined,
    skipLabel: "Skip",
    onFold: () => undefined,
    foldLabel: "Fold",
    onClose: () => undefined,
    closeLabel: "Close",
    moreLabel: (count) => `${count} more`,
  });

const more = () => document.querySelector<HTMLElement>("[data-guide-more]");
/** The steps in view; throws when one is cut. */
function inView(): string[] {
  const box = document.querySelector<HTMLElement>("[data-corner-scroll]")!;
  const top = box.scrollTop;
  const bottom = top + heightOf(box);
  return [...document.querySelectorAll<HTMLElement>("[data-guide-step]")].flatMap((row) => {
    const from = topOf(row);
    const to = from + heightOf(row);
    if (to <= top + PAD || from >= bottom - PAD) return [];
    if (from < top || to > bottom) throw new Error(`${row.dataset.guideStep} is cut`);
    return [row.dataset.guideStep!];
  });
}
const press = (el: HTMLElement) => act(async () => el.click());

beforeEach(() => {
  const proto = HTMLElement.prototype;
  vi.spyOn(proto, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return heightOf(this);
  });
  vi.spyOn(proto, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return heightOf(this);
  });
  vi.spyOn(proto, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
    return topOf(this);
  });
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

describe("a guide panel's list", () => {
  it("shows every step where there is room", async () => {
    await mount(panel("a", HEADER + LIST));
    expect(inView()).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(more()).toBeNull();
  });

  it.each([-1, -20, -50, -70])("ends at a whole step with %ipx to spare", async (less) => {
    for (const open of ["a", "c", "f"]) {
      await mount(panel(open, HEADER + LIST + less));
      const shown = inView();
      expect(shown).toContain(open);
      expect(shown.length).toBeLessThan(steps.length);
      expect(more()!.textContent).toContain(`${steps.length - shown.length} more`);
      await unmountAll();
    }
  });

  it("leads to the steps out of sight and back, and to one that is opened", async () => {
    const { rerender } = await mount(panel("a", HEADER + OPEN_ROW + ROW + 2 * PAD + LINE));
    const first = inView();
    expect(first).toEqual(["a", "b"]);
    const seen = new Set(first);
    for (let i = 0; i < steps.length && seen.size < steps.length; i++) {
      await press(more()!);
      for (const id of inView()) seen.add(id);
    }
    expect(seen.size).toBe(steps.length);
    await press(more()!);
    expect(inView()).toEqual(first);
    await rerender(panel("e", HEADER + OPEN_ROW + ROW + 2 * PAD + LINE));
    expect(inView()).toContain("e");
  });
});

// @vitest-environment jsdom
/**
 * When a press answers the approval block (approval-block.tsx, stood.ts). jsdom lays nothing out,
 * so where the block and its buttons are is given.
 *
 * - Given two presses in the same place, 100 to 800 ms apart, in a low, a narrow and a wide window,
 *   with the next question there after 0, 100 or 300 ms, then the second one answers only a
 *   question that has stood for 700 ms.
 * - Given a press that comes too early, then nothing is decided, the block is ringed and takes the
 *   focus unless that is on a button already, and the buttons look as before.
 * - Given the same call asked again, or a block that has moved, then the time starts anew.
 * - Given the block never comes to rest, then it answers after 2 s, each question after its own.
 * - Given the person scrolls, then the time goes on.
 * - Given a block that fits and begins above the edge, then the first press brings it into view.
 * - The two buttons of the API tab hold a press back in the same way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import {
  ApprovalBlock,
  StandingApprovalButtons,
} from "../src/components/chat/approval-block/approval-block";
import { mount, unmountAll } from "./helpers/dom";

const onDecide = vi.fn(async (_asked: string, _decision: string) => {});
const labels = { allow: "Allow", deny: "Deny" };

/** A pane from the window's top edge down; the block starts 100 px below its start, its buttons at the foot. */
const LAID_OUT = { height: 600, scrolled: 0, block: 160 };
let pane = { ...LAID_OUT };

const button = (label = "Allow") =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === label);
const block = () => document.querySelector<HTMLElement>("[data-tone=warning]")!;
function rectOf(el: Element): DOMRect {
  if (el.matches("[data-pane]")) return new DOMRect(0, 0, 400, pane.height);
  const top = 100 - pane.scrolled;
  if (el.matches("button")) return new DOMRect(0, top + pane.block - 30, 100, 20);
  return el === block() ? new DOMRect(0, top, 400, pane.block) : new DOMRect(0, top + 10, 400, 20);
}

const page = (...asked: string[]) =>
  h(
    "div",
    { "data-pane": "", style: { overflowY: "auto" } },
    asked.map((id) =>
      h(ApprovalBlock, {
        key: id.split(" ")[0],
        name: "Write file",
        fields: [{ label: "file_path", lines: [[id]] }],
        asked: id,
        onDecide: (decision) => onDecide(id, decision),
        labels,
      }),
    ),
  );
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = (label?: string) => act(async () => void button(label)?.click());

beforeEach(() => {
  vi.useFakeTimers();
  pane = { ...LAID_OUT };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rectOf(this);
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
    return this.matches("[data-pane]") ? pane.height : 0;
  });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return this.matches("[data-pane]") ? 9999 : 0;
  });
  Element.prototype.scrollBy = function (_x?: unknown, y?: number) {
    pane.scrolled += y ?? 0;
  };
  document.elementFromPoint = (_x, y) => {
    if (y < 0 || y >= pane.height) return null;
    const at = block();
    return at && rectOf(at).top <= y && y < rectOf(at).bottom ? at : document.body;
  };
});
afterEach(async () => {
  await unmountAll();
  onDecide.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

describe("a press on the approval's buttons", () => {
  // The low window shows the end of the page, as a conversation does.
  const PANES = { low: { height: 140, scrolled: 120 }, narrow: { block: 420 }, wide: {} };
  const twice = Object.keys(PANES).flatMap((size) =>
    [0, 100, 300].flatMap((after) =>
      [100, 250, 400, 450, 600, 800].map(
        (gap) => [size as keyof typeof PANES, after, gap] as const,
      ),
    ),
  );
  it.each(twice)(
    "answers one question in a %s window, the next one %i ms after it and the second press after %i",
    async (size, after, gap) => {
      Object.assign(pane, PANES[size]);
      const view = await mount(page("a"));
      await pass(1000);
      await press();
      expect(onDecide.mock.calls).toEqual([["a", "allow"]]);
      await view.rerender(page());
      await pass(Math.min(after, gap));
      await view.rerender(page("b"));
      await pass(Math.max(0, gap - after));
      await press();
      expect(onDecide).toHaveBeenCalledTimes(gap - after >= 700 ? 2 : 1);
    },
  );

  it("decides nothing too early, which the block shows, and the buttons look the same all along", async () => {
    await mount(page("a"));
    const look = () => [button()!.className, button()!.disabled];
    const before = look();
    await pass(600);
    await press("Deny");
    expect(onDecide).not.toHaveBeenCalled();
    expect(block().hasAttribute("data-early")).toBe(true);
    expect(document.activeElement).toBe(block());
    expect(look()).toEqual(before);
    await pass(100);
    await press("Deny");
    expect(onDecide.mock.calls).toEqual([["a", "deny"]]);
  });

  it("leaves the keyboard on the button it was on when a press comes too early", async () => {
    await mount(page("a"));
    button()!.focus();
    await press();
    await pass(1000);
    expect(block().hasAttribute("data-early")).toBe(false);
    expect(document.activeElement).toBe(button());
  });

  it("starts anew for the same call asked again, and for a block that has moved", async () => {
    const view = await mount(page("a"));
    await pass(2000);
    await view.rerender(page("a again"));
    await press();
    expect(onDecide).not.toHaveBeenCalled();
    await pass(600);
    pane.scrolled = 40;
    await pass(400);
    await press();
    expect(onDecide).not.toHaveBeenCalled();
    await pass(900);
    await press();
    expect(onDecide.mock.calls).toEqual([["a again", "allow"]]);
  });

  it("answers a block that never comes to rest, each question after its own 2 s", async () => {
    const view = await mount(page("a"));
    const answeredAfter = async () => {
      for (let at = 200; at <= 20_000; at += 200) {
        pane.scrolled = (at / 10) % 80;
        await pass(200);
        await press();
        if (onDecide.mock.calls.length > 0) return at;
      }
      return Infinity;
    };
    for (const question of ["a", "a again"]) {
      await view.rerender(page(question));
      const after = await answeredAfter();
      expect(after).toBeGreaterThanOrEqual(2000);
      expect(after).toBeLessThanOrEqual(2600);
      onDecide.mockClear();
    }
  });

  it("answers right after the person has scrolled a block that has stood", async () => {
    pane.scrolled = 60;
    await mount(page("a"));
    await pass(1000);
    window.dispatchEvent(new WheelEvent("wheel"));
    pane.scrolled = 0;
    await pass(150);
    await press();
    expect(onDecide).toHaveBeenCalledTimes(1);
  });

  it("brings a block that begins above the edge into view first", async () => {
    pane.scrolled = 180;
    await mount(page("a"));
    await pass(1000);
    await press();
    expect(onDecide).not.toHaveBeenCalled();
    expect(rectOf(block()).top).toBeGreaterThanOrEqual(0);
    await pass(1000);
    await press();
    expect(onDecide).toHaveBeenCalledTimes(1);
  });

  it("holds the two buttons on their own back, too", async () => {
    document.elementFromPoint = () => button() ?? null;
    await mount(
      h(StandingApprovalButtons, {
        asked: "a",
        warnings: ["leads outside"],
        onDecide: (d) => onDecide("a", d),
        labels,
      }),
    );
    expect(document.body.textContent).toContain("leads outside");
    await pass(300);
    await press();
    expect(onDecide).not.toHaveBeenCalled();
    await pass(400);
    await press();
    expect(onDecide.mock.calls).toEqual([["a", "allow"]]);
  });
});

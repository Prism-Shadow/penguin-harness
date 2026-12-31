// @vitest-environment jsdom
/**
 * The approval band (src/components/chat/approval-block/approval-block.tsx, stood.ts) and the box
 * it shows the call in (content/exact-text). jsdom lays nothing out, so where the buttons are and
 * what the box measures is given here.
 *
 * - The band names its tone as a notice does and declares itself a tone surface.
 * - Every argument stands there whole, under its own name; the model's account of the call comes
 *   after them, and what the reader has to know next to the buttons, a policy rule that asked
 *   with its explanation on hover. An alias has the tool's own name beside it.
 * - A press counts once the buttons have stood in sight, in one place, for 0.7 s. An earlier one
 *   decides nothing and rings them. The same call asked again and a move start the time anew.
 * - Buttons that never come to rest can still be pressed: after an early press no move counts.
 * - A decision is handed over once, and both buttons hold still until the caller has settled it.
 * - A call longer than its box says how many lines are below, and opens to its full length.
 * - Marks are told apart from the text's own characters, and a tab keeps its width.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { ApprovalBlock } from "../src/components/chat/approval-block/approval-block";
import type { ApprovalBlockProps } from "../src/components/chat/approval-block/approval-block";
import { button, hasButton, mount, unmountAll } from "./helpers/dom";

const onDecide = vi.fn(async (_decision: string) => {});
const page = (over: Partial<ApprovalBlockProps> = {}) =>
  h(ApprovalBlock, {
    name: "Run command",
    fields: [{ label: "cmd", lines: [["ls -la"]] }],
    onDecide,
    labels: { allow: "Allow", deny: "Deny" },
    ...over,
  });

/** Where the buttons are, or null when something lies over them. */
let top: number | null;
const row = () => button("Allow").parentElement!;
const isRinged = () => row().className.includes("ring");
const click = (el: HTMLElement) => act(async () => el.click());
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  top = 100;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, top ?? 100, 100, 20),
  );
  document.elementFromPoint = () => (top === null ? document.body : row());
});
afterEach(async () => {
  await unmountAll();
  onDecide.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

describe("what the band says", () => {
  it("shows every argument whole, then the model's word, then what to know before deciding", async () => {
    const { container } = await mount(
      page({
        toolName: "exec_command",
        fields: [
          { label: "cmd", lines: [["echo hallo"], ["  rm -f note.txt"]], code: true },
          { label: "workdir", lines: [["../a/long/way/off"]], code: true },
        ],
        said: { label: "The agent says:", lines: [["Look at the files"]] },
        warnings: ["Outside the workspace: /srv/off"],
        reason: { text: "A rule asks", hint: "It asks every time." },
      }),
    );
    expect(container.textContent).toBe(
      "Run commandexec_command" +
        "cmdecho hallo  rm -f note.txtworkdir../a/long/way/off" +
        "The agent says: Look at the files" +
        "Outside the workspace: /srv/offA rule asksAllowDeny",
    );
    expect(container.querySelector("[data-tooltip]")?.getAttribute("data-tooltip")).toBe(
      "It asks every time.",
    );
    const band = container.firstElementChild!;
    expect(band.getAttribute("data-wallpaper-surface")).toBe("tone");
    expect(band.getAttribute("data-tone")).toBe("warning");
  });

  it("tells marks from the text itself, and keeps a tab's width", async () => {
    const line = [
      { mark: "→", hidden: false },
      "\tcat x",
      { mark: "U+202E", hidden: true },
      "gpj.sh",
    ];
    const { container } = await mount(page({ fields: [{ label: "cmd", lines: [line] }] }));
    expect(container.textContent).toContain("→\tcat xU+202Egpj.sh");
    const marks = [...container.querySelectorAll("[data-exact-mark]")].map((m) => m.textContent);
    expect(marks).toEqual(["U+202E"]);
  });

  it("says how many lines are below the box until they are scrolled to, or opened", async () => {
    const size = { full: 40, shown: 16 };
    const rowHeight = 22;
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) =>
      Object.assign(real(el, pseudo), { lineHeight: `${rowHeight}px` }),
    );
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(size.full * rowHeight);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(
      () => size.shown * rowHeight,
    );
    const lines = Array.from({ length: 40 }, (_, i) => [`line ${i + 1}`]);
    const { container } = await mount(page({ fields: [{ label: "cmd", lines }] }));
    expect(container.textContent).toContain("line 40");
    expect(container.textContent).toContain("24 more lines below");
    const box = container.querySelector('[role="region"]')!;
    await act(async () => {
      box.scrollTop = 24 * rowHeight;
      box.dispatchEvent(new Event("scroll"));
    });
    expect(container.textContent).not.toContain("below");
    size.shown = 40;
    await click(button("Show all"));
    expect(button("Collapse").getAttribute("aria-expanded")).toBe("true");
  });

  it("offers nothing to open when the whole call is in sight", async () => {
    await mount(page());
    expect(hasButton("Show all")).toBe(false);
  });
});

describe("a press on its buttons", () => {
  it("counts after 0.7 s; an earlier one decides nothing and rings them", async () => {
    await mount(page());
    await pass(600);
    await click(button("Allow"));
    expect(onDecide).not.toHaveBeenCalled();
    expect(isRinged()).toBe(true);
    await pass(700);
    expect(isRinged()).toBe(false);
    await click(button("Deny"));
    expect(onDecide.mock.calls).toEqual([["deny"]]);
  });

  it.each([
    ["the same call is asked again", async (again: () => Promise<void>) => again()],
    ["they have moved", async () => void (top = 160)],
  ])("starts anew when %s", async (_what, change) => {
    const view = await mount(page({ id: "first" }));
    await pass(1000);
    await change(() => view.rerender(page({ id: "second" })));
    await click(button("Allow"));
    expect(onDecide).not.toHaveBeenCalled();
    await pass(700);
    await click(button("Allow"));
    expect(onDecide).toHaveBeenCalledTimes(1);
  });

  it("does not count while something lies over them", async () => {
    top = null;
    await mount(page());
    await pass(1000);
    top = 100;
    await click(button("Allow"));
    expect(onDecide).not.toHaveBeenCalled();
  });

  it("counts on the second try when they never come to rest", async () => {
    await mount(page());
    const drift = async (ms: number) => {
      for (let at = 0; at < ms; at += 100) {
        top = top! + 20;
        await pass(100);
      }
    };
    await drift(3000);
    await click(button("Allow"));
    expect(onDecide).not.toHaveBeenCalled();
    await drift(800);
    await click(button("Allow"));
    expect(onDecide).toHaveBeenCalledTimes(1);
  });

  it("is handed over once, and both hold still until the caller has settled it", async () => {
    let settle!: () => void;
    onDecide.mockReturnValue(new Promise<void>((done) => (settle = done)));
    await mount(page());
    await pass(700);
    await click(button("Allow"));
    await click(button("Allow"));
    expect(onDecide.mock.calls).toEqual([["allow"]]);
    expect(button("Deny").disabled).toBe(true);
    await act(async () => settle());
    expect(button("Deny").disabled).toBe(false);
  });
});

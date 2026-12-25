// @vitest-environment jsdom
/**
 * The approval block while its start is out of sight (approval-block.tsx, `RequestStart`): of a tall
 * call a conversation shows the end, and with it the buttons. jsdom lays nothing out, so what the
 * browser would report of the block's first line is given.
 *
 * - Given that line above what is in sight, then the buttons' row says that the call starts above,
 *   after the two buttons, and a press brings it into view and puts the focus on the block.
 * - Given it in sight, or not reached yet, then nothing is said.
 * - Given a quick scroll that reports two places of it at once, then the newer one counts.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { ApprovalBlock } from "../src/components/chat/approval-block/approval-block";
import { button, click, hasButton, mount, unmountAll } from "./helpers/dom";

/** What the browser says of the block's first line: whether it is in sight, and its top; oldest first. */
let report: (...places: [inSight: boolean, top: number][]) => Promise<void>;

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(tell: (entries: unknown[]) => void) {
        report = (...places) =>
          act(async () =>
            tell(
              places.map(([isIntersecting, top]) => ({
                isIntersecting,
                boundingClientRect: { top },
                rootBounds: { top: 72 },
              })),
            ),
          );
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("says next to the buttons that the call starts above, and brings its start", async () => {
  const { container } = await mount(
    h(ApprovalBlock, {
      name: "Edit file",
      fields: [{ label: "file_path", lines: [["../.zshrc"]] }],
      onDecide: async () => {},
      labels: { allow: "Allow", deny: "Deny" },
    }),
  );
  expect(hasButton("Starts above")).toBe(false);

  await report([false, -300]);
  const names = [...container.querySelectorAll("button")].map((b) => b.textContent);
  expect(names).toEqual(["Allow", "Deny", "Starts above"]);

  const block = container.firstElementChild!;
  vi.spyOn(block, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -320, 300, 900));
  const scrolled = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  await click(button("Starts above"));
  expect(scrolled).toHaveBeenCalledWith({ top: -320 - 72 });
  expect(document.activeElement).toBe(block);

  await report([true, 100]);
  expect(hasButton("Starts above")).toBe(false);
  // Below what is in sight it has not been passed yet.
  await report([false, 900]);
  expect(hasButton("Starts above")).toBe(false);

  await report([true, 100], [false, -300]);
  expect(hasButton("Starts above")).toBe(true);
  await report([false, -300], [true, 100]);
  expect(hasButton("Starts above")).toBe(false);
});

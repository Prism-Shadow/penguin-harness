// @vitest-environment jsdom
/**
 * The download panel docked in the app window's dock column (shell/download-panel,
 * shell/app-shell/dock-column.tsx) on a real page (test/helpers/dom.ts).
 *
 * - Given the list scrolled down and the keyboard focus in a text field, when a new download
 *   becomes the row to reveal, the list scrolls back to it, and the focus stays in the field.
 * - Given a 1024px window, the dock column draws a stored width wider than the window allows at
 *   the window's ceiling, without asking to change the stored width.
 * - Given the column's handle, an arrow key steps the width (toward the page widens it, toward
 *   the window's edge narrows it), within the bounds, and a double click goes back to the theme's
 *   width.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { AppShell } from "../src/components/shell/app-shell/app-shell";
import { DownloadPanel } from "../src/components/shell/download-panel/download-panel";
import type { DownloadRowView } from "../src/components/shell/download-panel/download-panel";
import { fire, mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const noop = () => undefined;

function rows(ids: readonly string[]): DownloadRowView[] {
  return ids.map((id) => ({ id, name: `${id}.zip`, phase: "done", status: "1 MB", actions: [] }));
}

/** Gives the list a 100px window over 40px rows, and a scroll position the test can read. */
function layOut(list: HTMLElement): void {
  Object.defineProperty(list, "clientHeight", { configurable: true, value: 100 });
  Object.defineProperty(list, "scrollTop", { configurable: true, writable: true, value: 0 });
  [...list.children].forEach((row, index) => {
    Object.defineProperty(row, "offsetTop", { configurable: true, value: index * 40 });
    Object.defineProperty(row, "offsetHeight", { configurable: true, value: 40 });
  });
}

const panel = (ids: readonly string[], revealId: string | null) =>
  h(
    "div",
    null,
    h("textarea", { "aria-label": "Message" }),
    h(DownloadPanel, {
      title: "Downloads",
      rows: rows(ids),
      listLabel: "Downloads",
      onClose: noop,
      closeLabel: "Close downloads",
      revealId,
    }),
  );

describe("the docked download panel", () => {
  it("scrolls a new download into view without taking the keyboard focus", async () => {
    const page = await mount(panel(["c", "b", "a"], null));
    const list = page.container.querySelector("ul")!;
    const field = page.container.querySelector("textarea")!;
    field.focus();
    layOut(list);
    list.scrollTop = 80;

    // The newest row is the list's first; jsdom lays it at the list's top (offsetTop 0).
    await page.rerender(panel(["d", "c", "b", "a"], "d"));

    expect(list.scrollTop).toBe(0);
    expect(document.activeElement).toBe(field);
  });
});

describe("the dock column at a 1024px window", () => {
  const shell = (width: number | null, onChange = vi.fn()) =>
    h(AppShell, {
      nav: h("span", null, "Sidebar"),
      children: h("span", null, "Page"),
      dock: h("span", null, "Downloads"),
      dockResize: { width, label: "Resize the downloads panel", onChange },
    });
  const column = () => document.querySelector<HTMLElement>('[data-slot="dock"]')!;
  const handle = () => document.querySelector<HTMLElement>('[role="separator"]')!;

  it("draws a stored width past the window's ceiling at the ceiling, leaving the stored one", async () => {
    window.innerWidth = 1024;
    const onChange = vi.fn();
    await mount(shell(600, onChange));
    expect(column().style.width).toBe("307px");
    expect(handle().getAttribute("aria-valuemax")).toBe("307");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("steps the width with the arrow keys within the bounds, and resets on a double click", async () => {
    window.innerWidth = 1024;
    const onChange = vi.fn();
    await mount(shell(300, onChange));
    await fire(handle(), new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith(284);
    await fire(handle(), new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith(307);
    await fire(handle(), new MouseEvent("dblclick", { bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

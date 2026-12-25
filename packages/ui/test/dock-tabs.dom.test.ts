// @vitest-environment jsdom
/**
 * DockTabs (src/components/navigation/dock-tabs/dock-tabs.tsx) keeping the shown tab in view, on a
 * real page (test/helpers/dom.ts).
 *
 * - Given a strip showing one of its tabs, when an app's speaker appears on a tab (widening it),
 *   the shown tab is brought into view again; when it goes, again.
 * - A re-render for a new title, or for a speaker turning to its muted form, leaves the strip
 *   where it is.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { DockTabs, type DockTabItem } from "../src/components/navigation/dock-tabs/dock-tabs";
import { mount, unmountAll } from "./helpers/dom";

/** The tabs jsdom was asked to bring into view (it lays nothing out). */
let scrolled: string[] = [];

beforeEach(() => {
  scrolled = [];
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value(this: Element) {
      scrolled.push(this.getAttribute("data-tab-id") ?? "");
    },
  });
});

afterEach(async () => {
  await unmountAll();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

const tab = (key: string, label: string, audio?: DockTabItem["audio"]): DockTabItem => ({
  key,
  label,
  glyph: "A",
  closeLabel: "Close tab",
  ...(audio !== undefined ? { audio } : {}),
});
const strip = (tabs: DockTabItem[]) =>
  h(DockTabs, { tabs, active: "notes", onSelect: () => {}, onClose: () => {} });
const sounding = { state: "playing" as const, label: "Mute app", onToggle: () => {} };
const muted = { state: "muted" as const, label: "Unmute app", onToggle: () => {} };

it("brings the shown tab back into view when a speaker comes or goes, not for a new title", async () => {
  const { rerender } = await mount(strip([tab("board", "Board"), tab("notes", "Notes")]));
  expect(scrolled).toEqual(["notes"]);

  await rerender(strip([tab("board", "Board", sounding), tab("notes", "Notes")]));
  expect(scrolled).toEqual(["notes", "notes"]);

  await rerender(strip([tab("board", "Board", muted), tab("notes", "Notes · draft")]));
  expect(scrolled).toEqual(["notes", "notes"]);

  await rerender(strip([tab("board", "Board"), tab("notes", "Notes · draft")]));
  expect(scrolled).toEqual(["notes", "notes", "notes"]);
});

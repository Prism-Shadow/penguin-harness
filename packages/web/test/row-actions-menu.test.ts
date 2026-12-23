/** @vitest-environment jsdom */
/**
 * The menu of a sidebar row's "more" button (components/ui/session-row-menu.tsx) as it closes.
 *
 * - Given an entry is pressed, the entries stay in the menu until it has faded out, so the pressed
 *   one does not take the keyboard with it; then they are gone, and are built anew the next time.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "@prismshadow/penguin-kit";
import { RowActionsMenu } from "../src/components/ui/session-row-menu";
import { click, menuItem, mount, run, unmountAll, waitFor } from "./helpers/dom";

let fadedOut: () => void;

beforeEach(() => {
  const fade = new Promise<void>((resolve) => (fadedOut = resolve));
  HTMLElement.prototype.getAnimations = function () {
    const closing = this.matches('[role="menu"][data-closed]');
    return closing ? [{ finished: fade } as unknown as Animation] : [];
  };
});
afterEach(async () => {
  await unmountAll();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
});

it("keeps the pressed entry until the menu has faded out", async () => {
  let built = 0;
  let pressed = 0;
  const getItems = () => {
    built += 1;
    return [{ id: "new", label: "New chat", icon: null, onSelect: () => void (pressed += 1) }];
  };
  const row = h(SidebarMenuItem, null, h(RowActionsMenu, { getItems, label: "Folder" }));
  await mount(h(SidebarProvider, null, h(SidebarMenu, null, row)));
  expect(built).toBe(0);

  await click(document.querySelector('[aria-label="Folder"]')!);
  await waitFor(() => document.querySelector('[role="menuitem"]') !== null);
  const entry = menuItem("New chat");
  await click(entry);
  expect(pressed).toBe(1);
  expect(entry.closest("[role=menu]")!.hasAttribute("data-open")).toBe(false);
  expect(entry.isConnected).toBe(true);

  await run(() => fadedOut());
  await waitFor(() => !entry.isConnected);
  const before = built;
  await click(document.querySelector('[aria-label="Folder"]')!);
  await waitFor(() => document.querySelector('[role="menuitem"]') !== null);
  expect(built).toBeGreaterThan(before);
});

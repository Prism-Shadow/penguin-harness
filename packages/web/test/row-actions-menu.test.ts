// @vitest-environment jsdom
/**
 * The "…" button at a sidebar row's end (components/ui/session-row-menu.tsx). Its menu is built at
 * the first press, and then the button is another element.
 *
 * - Given an entry is pressed, the entries stay in the menu until it has faded out, so the pressed
 *   one does not take the keyboard with it; then they are gone, and are built anew the next time.
 * - It takes the focus over from the plain button, and from nothing else.
 */
import { Fragment, act, createElement as h, useState } from "react";
import { afterEach, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  SidebarMenu,
  SidebarMenuItem,
  SidebarProvider,
  TooltipProvider,
} from "@prismshadow/penguin-kit";
import { RowActionsMenu } from "../src/components/ui/session-row-menu";
import {
  click,
  dialogs,
  menuItem,
  mount,
  run,
  unmountAll,
  waitFor,
  waitForMotion,
} from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
});

/** A closing menu stays on the page until the function this returns is called. */
function holdFade(): () => void {
  let fadedOut = () => {};
  const finished = new Promise<void>((resolve) => (fadedOut = resolve));
  HTMLElement.prototype.getAnimations = function () {
    const closing = this.matches('[role="menu"][data-closed]');
    return closing ? [{ finished } as unknown as Animation] : [];
  };
  return fadedOut;
}

function Row() {
  const [renaming, setRenaming] = useState(false);
  const items = [{ id: "rename", icon: null, label: "Rename", onSelect: () => setRenaming(true) }];
  return h(
    TooltipProvider,
    null,
    h(SidebarProvider, null, h(RowActionsMenu, { items, label: "More" })),
    h(
      Dialog,
      { open: renaming, onOpenChange: setRenaming },
      h(DialogContent, null, h(DialogTitle, null, "Rename"), h("input", { autoFocus: true })),
    ),
  );
}

const more = () => document.querySelector<HTMLElement>('button[aria-label="More"]')!;
const menu = () => document.querySelector<HTMLElement>('[role="menu"]');
const escape = () =>
  act(async () => {
    const press = { key: "Escape", bubbles: true, cancelable: true };
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", press));
  });
const pressMore = async () => {
  await act(async () => {
    more().focus();
    more().click();
  });
  await waitForMotion(() => menu()?.contains(document.activeElement) === true);
};

it("has the focus again when its first menu closes", async () => {
  await mount(h(Row));
  await pressMore();
  await escape();
  await waitForMotion(() => menu() === null);
  expect(document.activeElement).toBe(more());
});

it("has the focus again when a dialog of its first menu closes", async () => {
  await mount(h(Row));
  await pressMore();
  await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')!.click());
  await waitForMotion(() => document.activeElement instanceof HTMLInputElement);
  await escape();
  await waitForMotion(() => dialogs().length === 0);
  expect(document.activeElement).toBe(more());
});

it("leaves the focus in the field that had it when its first menu opened", async () => {
  await mount(h(Fragment, null, h("textarea", { "aria-label": "Message" }), h(Row)));
  const message = document.querySelector("textarea")!;
  // The press takes the focus from no field (the kit's rule), so the button never has it.
  await act(async () => {
    message.focus();
    more().click();
  });
  await waitForMotion(() => menu()?.contains(document.activeElement) === true);
  await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')!.click());
  await waitForMotion(() => document.activeElement instanceof HTMLInputElement);
  await escape();
  await waitForMotion(() => dialogs().length === 0);
  expect(document.activeElement).toBe(message);
});

it("keeps the pressed entry until the menu has faded out", async () => {
  const fadedOut = holdFade();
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

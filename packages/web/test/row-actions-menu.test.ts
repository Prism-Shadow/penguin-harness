// @vitest-environment jsdom
/**
 * The "…" button at a sidebar row's end (components/ui/session-row-menu.tsx). Its menu is built at
 * the first press, and then the button is another element.
 */
import { act, createElement as h, useState } from "react";
import { afterEach, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  SidebarProvider,
  TooltipProvider,
} from "@prismshadow/penguin-kit";
import { RowActionsMenu } from "../src/components/ui/session-row-menu";
import { dialogs, mount, unmountAll, waitForMotion } from "./helpers/dom";

afterEach(unmountAll);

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

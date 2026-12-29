// @vitest-environment jsdom
/**
 * Given a button of the page that was used last, when a row's right-click menu opens the question
 * before a delete and Escape answers it, then the button has the focus again if a key used it. If the
 * mouse pressed it, nothing has: Space would press it once more.
 */
import { createElement as h, Fragment, useState } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
  ContextMenuTrigger,
} from "@prismshadow/penguin-kit";
import { RowContextMenu } from "../src/components/ui/session-row-menu";
import { mount, pressEscape, run, unmountAll } from "./helpers/dom";

// In a browser the menu and the question fade out; jsdom plays nothing.
beforeEach(() => {
  HTMLElement.prototype.getAnimations = () => [
    { finished: new Promise((done) => setTimeout(done, 40)) } as unknown as Animation,
  ];
});
afterEach(async () => {
  await unmountAll();
  Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
});

function Page() {
  const [asking, setAsking] = useState(false);
  const items = [{ id: "delete", label: "Delete", icon: null, onSelect: () => setAsking(true) }];
  return h(
    Fragment,
    null,
    h("button", { id: "tool" }, "Panel"),
    h(RowContextMenu, {
      getItems: () => items,
      children: h(ContextMenuTrigger, { id: "row" }, "A row"),
    }),
    h(
      AlertDialog,
      { open: asking, onOpenChange: setAsking },
      // The app's own windows say `undefined` for "as usual" (useCloseOutsidePages).
      h(
        AlertDialogContent,
        { finalFocus: undefined },
        h(AlertDialogTitle, null, "Delete it?"),
        h(AlertDialogCancel, null, "Cancel"),
      ),
    ),
  );
}

const one = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const settled = () => run(() => new Promise((done) => setTimeout(done, 100)));

/** A press as the browser tells of it: a mouse begins it with a pointer, a key doesn't. */
async function press(element: HTMLElement, by: "mouse" | "key", type = "click") {
  const init = { bubbles: true, cancelable: true, detail: by === "mouse" ? 1 : 0 };
  await run(() => {
    if (by === "mouse") {
      const down = new MouseEvent("pointerdown", init);
      element.dispatchEvent(Object.assign(down, { pointerType: "mouse" }));
      element.dispatchEvent(new MouseEvent("mousedown", init));
    }
    if (type === "click") element.focus();
    element.dispatchEvent(new MouseEvent(type, init));
  });
  await settled();
}

it.each(["key", "mouse"] as const)("after a button used by the %s", async (by) => {
  await mount(h(Page));
  await press(one("#tool"), by);
  await press(one("#row"), by, "contextmenu");
  await press(one('[role="menuitem"]'), by);
  expect(one('[role="alertdialog"]').contains(document.activeElement)).toBe(true);
  await pressEscape();
  await settled();
  expect(one('[role="alertdialog"]')).toBeNull();
  expect(document.activeElement).toBe(by === "key" ? one("#tool") : document.body);
});

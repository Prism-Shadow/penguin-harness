// @vitest-environment jsdom
/**
 * What a person typed into a form of the kit (`useFormDraft`), with the app's one question and its
 * route guard (lib/unsaved): no way out loses it unasked.
 *
 * - A dialog's Escape, × and Cancel ask; "Keep editing" leaves the dialog open with the words in it.
 * - A form with edits on the page below neither holds the dialog's close nor loses its own words by
 *   it; leaving that page then asks about them.
 * - A link to another page, and closing or reloading the window, are held.
 * - A dialog that holds a form of the kit beside one of the old library (older-plugins/unsaved.ts) asks once and
 *   settles both, and a save of either holds it.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createElement as h, useState, type ChangeEvent } from "react";
import { Link, Outlet, RouterProvider, createMemoryRouter } from "react-router";
import * as kit from "@prismshadow/penguin-kit";
import * as old from "@prismshadow/penguin-ui";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { NavigationGuard } from "../src/lib/unsaved/navigation-guard";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  pressEscape,
  settle,
  type,
  unmountAll,
} from "./helpers/dom";

const LIBRARIES = { kit, old };

function Form({ from, saving }: { from: "kit" | "old"; saving?: boolean }) {
  const { useFormDraft, useSaving } = LIBRARIES[from];
  const form = useFormDraft("stored", { scope: "dialog" });
  useSaving(saving ?? false, "dialog");
  return h("input", {
    "aria-label": from,
    value: form.draft,
    onChange: (e: ChangeEvent<HTMLInputElement>) => form.setDraft(e.target.value),
  });
}

function Close({ from, onClose }: { from: "kit" | "old"; onClose: () => void }) {
  return h(
    "button",
    { type: "button", onClick: LIBRARIES[from].useGuardedClose(onClose, "dialog") },
    "Close",
  );
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it.each(["kit", "old"] as const)("the %s close finds both forms and asks once", async (from) => {
  const onClose = vi.fn();
  await mount(
    h(
      "div",
      null,
      h(Form, { from: "kit" }),
      h(Form, { from: "old" }),
      h(Close, { from, onClose }),
      h(UnsavedPrompt),
    ),
  );
  await type(field("kit"), "one");
  await type(field("old"), "two");
  await click(button("Close"));
  expect(dialogs()).toHaveLength(1);
  expect(onClose).not.toHaveBeenCalled();
  await click(button("Discard changes"));
  expect(onClose).toHaveBeenCalledOnce();
  expect([field("kit").value, field("old").value]).toEqual(["stored", "stored"]);
  expect([kit.hasUnsaved(), old.hasUnsaved()]).toEqual([false, false]);
});

it.each([
  ["kit", "old"],
  ["old", "kit"],
] as const)("a save of the %s form holds the %s close", async (saves, closes) => {
  const onClose = vi.fn();
  await mount(
    h(
      "div",
      null,
      h(Form, { from: saves, saving: true }),
      h(Close, { from: closes, onClose }),
      h(UnsavedPrompt),
    ),
  );
  await type(field(saves), "one");
  await click(button("Close"));
  expect(dialogs()).toHaveLength(0);
  expect(onClose).not.toHaveBeenCalled();
});

/** One typed field on the kit's draft. */
function Field({ name }: { name: string }) {
  const form = kit.useFormDraft("stored");
  return h("input", {
    "aria-label": name,
    value: form.draft,
    onChange: (e: ChangeEvent<HTMLInputElement>) => form.setDraft(e.target.value),
  });
}

function RenameDialog({ onClose }: { onClose: () => void }) {
  const form = kit.useFormDraft("stored");
  const close = kit.useGuardedClose(onClose, form.scope);
  return h(
    kit.Dialog,
    { open: true, onOpenChange: (next: boolean) => void (next || close()) },
    h(
      kit.DialogContent,
      null,
      h(kit.DialogTitle, null, "Rename"),
      h("input", {
        "aria-label": "Dialog",
        value: form.draft,
        onChange: (e: ChangeEvent<HTMLInputElement>) => form.setDraft(e.target.value),
      }),
      h("button", { type: "button", onClick: close }, "Cancel"),
    ),
  );
}

function PageWithForm() {
  const [open, setOpen] = useState(false);
  return h(
    "div",
    null,
    h(Field, { name: "Page" }),
    h("button", { type: "button", onClick: () => setOpen(true) }, "Open"),
    h(Link, { to: "/other" }, "Other page"),
    open && h(RenameDialog, { onClose: () => setOpen(false) }),
  );
}

async function openPage() {
  const router = createMemoryRouter([
    {
      element: h("div", null, h(NavigationGuard), h(Outlet)),
      children: [
        { path: "/", element: h(PageWithForm) },
        { path: "/other", element: h("p", null, "Elsewhere") },
      ],
    },
  ]);
  await mount(h("div", null, h(RouterProvider, { router }), h(UnsavedPrompt)));
  return router;
}
const link = () => document.querySelector<HTMLElement>('a[href="/other"]')!;
const dialogOpen = () => document.querySelector('input[aria-label="Dialog"]') !== null;
/** Whether the browser would ask before the window closes. */
const windowHeld = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it.each([
  ["Escape", () => pressEscape()],
  ["the ×", () => click(document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!)],
  ["Cancel", () => click(button("Cancel"))],
] as const)("%s asks before a dialog's words are lost, and keeps the page's", async (_, leave) => {
  await openPage();
  await type(field("Page"), "below");
  await click(button("Open"));
  await type(field("Dialog"), "typed");
  await leave();
  await settle();
  expect(hasButton("Discard changes")).toBe(true);
  await click(button("Keep editing"));
  await settle();
  expect(field("Dialog").value).toBe("typed");

  await leave();
  await settle();
  await click(button("Discard changes"));
  await settle();
  expect(dialogOpen()).toBe(false);
  expect(field("Page").value).toBe("below");
  expect(windowHeld()).toBe(true);
});

it("a dialog without edits closes at once over a page with some", async () => {
  await openPage();
  await type(field("Page"), "below");
  await click(button("Open"));
  await click(button("Cancel"));
  await settle();
  expect([dialogOpen(), hasButton("Discard changes")]).toEqual([false, false]);
  expect(field("Page").value).toBe("below");
});

it("a link to another page is held until the person has answered", async () => {
  const router = await openPage();
  await type(field("Page"), "typed");
  await click(link());
  await settle();
  await click(button("Keep editing"));
  await settle();
  expect([router.state.location.pathname, field("Page").value]).toEqual(["/", "typed"]);
  await click(link());
  await settle();
  await click(button("Discard changes"));
  await settle();
  expect(router.state.location.pathname).toBe("/other");
});

it("the window is held while a form has edits, and only then", async () => {
  await openPage();
  expect(windowHeld()).toBe(false);
  await type(field("Page"), "typed");
  expect(windowHeld()).toBe(true);
  await type(field("Page"), "stored");
  expect(windowHeld()).toBe(false);
});

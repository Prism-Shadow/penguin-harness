// @vitest-environment jsdom
/**
 * Renaming a folder of apps (app-center/folder-name-dialog.tsx): the field has the focus, and leaving
 * the dialog gives it back to where it was. This dialog and the one that makes a folder
 * (app-center/new-folder-dialog.tsx) close at once while nothing is typed, and ask first after that.
 */
import { act, createElement as h, useState } from "react";
import { LocaleProvider, S, UnsavedPrompt } from "@prismshadow/penguin-web/internal";
import "@prismshadow/penguin-web/test-helpers/kit-beside";
import {
  button,
  click,
  dialogs,
  hasButton,
  mount,
  pressEscape,
  type,
  unmountAll,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { FolderNameDialog } from "../app-center/folder-name-dialog";
import { NewFolderDialog } from "../app-center/new-folder-dialog";

afterEach(unmountAll);

function Folder() {
  const [name, setName] = useState<string | null>(null);
  return h(
    "div",
    null,
    h("button", { id: "folder", onClick: () => setName("Harbour") }),
    h(FolderNameDialog, { name, onSave: () => setName(null), onClose: () => setName(null) }),
  );
}

it("gives the focus back to the folder on Escape", async () => {
  await mount(h(MemoryRouter, null, h(LocaleProvider, null, h(Folder))));
  const folder = document.querySelector<HTMLElement>("#folder")!;
  folder.focus();
  await act(async () => folder.click());
  await waitForMotion(() => document.activeElement instanceof HTMLInputElement);
  const press = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => void document.activeElement!.dispatchEvent(press));
  await waitForMotion(() => dialogs().length === 0);
  expect(document.activeElement).toBe(folder);
});

it.each([
  [
    "renames a folder",
    (onClose: () => void) => h(FolderNameDialog, { name: "Harbour", onSave: () => {}, onClose }),
  ],
  [
    "makes a folder",
    (onClose: () => void) =>
      h(NewFolderDialog, {
        picked: [],
        grid: [],
        titleOf: () => "",
        onCreate: () => {},
        onClose,
        finalFocus: undefined,
      }),
  ],
])("the dialog that %s asks before it drops a typed name", async (_, dialog) => {
  const onClose = vi.fn();
  await mount(h(MemoryRouter, null, h(LocaleProvider, null, dialog(onClose), h(UnsavedPrompt))));
  await waitForMotion(() => dialogs().length === 1);
  await pressEscape();
  expect(onClose).toHaveBeenCalledOnce();

  await type(document.querySelector("input")!, "Pier");
  await pressEscape();
  await waitForMotion(() => hasButton(S.common.discard));
  expect(onClose).toHaveBeenCalledOnce();
  await click(button(S.common.discard));
  await waitForMotion(() => onClose.mock.calls.length === 2);
  expect(onClose).toHaveBeenCalledTimes(2);
});

// @vitest-environment jsdom
/**
 * Renaming a folder of apps (app-center/folder-name-dialog.tsx): the field has the focus, and leaving
 * the dialog gives it back to where it was.
 */
import { act, createElement as h, useState } from "react";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { FolderNameDialog } from "@prismshadow/penguin-library-workbench/web/app-center/folder-name-dialog";
import {
  dialogs,
  mount,
  unmountAll,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";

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

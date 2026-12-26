/**
 * The Files panel's menus as data (files/file-menus.tsx).
 *
 * - A file is opened, shown in its folder, renamed, handed to the message box, copied, downloaded
 *   and deleted, in the menus' one order; the deletion is the destructive entry and stands last.
 * - A folder takes new things in, and is renamed and copied; it has no download and no deletion.
 * - What the panel cannot do is left out: opening the file on screen, renaming a protected one,
 *   the message box where there is no conversation.
 * - Words selected in the preview come first: C copies them, and the path keeps an entry with L.
 * - Every entry has a letter of its own within its menu.
 * - While an upload runs, the entry is off and counts it.
 */
import { MENU_KEY, menuGroups } from "@prismshadow/penguin-web/internal";
import type { RowActionItem } from "@prismshadow/penguin-web/internal";
import { describe, expect, it, vi } from "vitest";

import {
  fileMenu,
  newMenu,
  type FileMenuActs,
} from "@prismshadow/penguin-library-workspace/web/files/file-menus";

const noop = () => {};
const into = () => ({ onNewFile: noop, onNewFolder: noop, onUpload: noop });
const acts: FileMenuActs = {
  onOpen: noop,
  onReveal: noop,
  onCopyPath: noop,
  onDownload: noop,
  onAddToChat: noop,
  into,
  onRename: noop,
  onDelete: noop,
};
const shown = (items: readonly RowActionItem[]) =>
  menuGroups(items).map((group) => group.map((item) => item.id));
const file = { path: "docs/plan.md", kind: "file" } as const;
const folder = { path: "docs", kind: "dir" } as const;

describe("a file's menu", () => {
  it("opens, changes, copies and removes, in that order", () => {
    expect(shown(fileMenu(file, acts))).toEqual([
      ["open", "reveal"],
      ["rename"],
      ["add", "copy-path", "download"],
      ["delete"],
    ]);
    expect(fileMenu(file, acts).filter((item) => item.danger)).toHaveLength(1);
  });

  it("leaves out what the panel cannot do with it", () => {
    const bare: FileMenuActs = { onCopyPath: noop, onDownload: noop };
    expect(shown(fileMenu(file, bare))).toEqual([["copy-path", "download"]]);
  });

  it("acts on the file it was opened on", () => {
    const onDownload = vi.fn();
    const onDelete = vi.fn();
    const items = fileMenu(file, { ...acts, onDownload, onDelete });
    items.find((item) => item.hotkey === MENU_KEY.download)!.onSelect();
    items.find((item) => item.hotkey === MENU_KEY.remove)!.onSelect();
    expect(onDownload).toHaveBeenCalledExactlyOnceWith("docs/plan.md");
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(file);
  });
});

describe("with words selected in the preview", () => {
  it("copies the words with C, and the path with L", () => {
    const onCopySelection = vi.fn();
    const onCopyPath = vi.fn();
    const items = fileMenu(file, { ...acts, onCopySelection, onCopyPath, onAddSelection: noop });
    expect(shown(items)[0]).toEqual(["copy-selection", "add-selection"]);
    items.find((item) => item.hotkey === MENU_KEY.copy)!.onSelect();
    expect(onCopySelection).toHaveBeenCalledOnce();
    expect(onCopyPath).not.toHaveBeenCalled();
    items.find((item) => item.hotkey === MENU_KEY.copyLink)!.onSelect();
    expect(onCopyPath).toHaveBeenCalledExactlyOnceWith(file);
  });
});

describe("a folder's menu", () => {
  it("takes new things in, and has no download and no deletion", () => {
    expect(shown(fileMenu(folder, acts))).toEqual([
      ["new-file", "new-folder", "upload"],
      ["rename"],
      ["add", "copy-path"],
    ]);
  });
});

describe("the letters", () => {
  it.each([
    ["a file", fileMenu(file, acts)],
    [
      "a file with words selected",
      fileMenu(file, { ...acts, onCopySelection: noop, onAddSelection: noop }),
    ],
    ["a folder", fileMenu(folder, acts)],
    ["the empty space", newMenu({ ...into(), onRefresh: noop })],
  ])("gives each entry of %s one of its own", (_what, items) => {
    const keys = items.map((item) => item.hotkey);
    expect(keys).not.toContain(undefined);
    expect(new Set(keys).size).toBe(items.length);
  });
});

describe("an upload on its way", () => {
  it("takes the entry off and counts it", () => {
    const [, , upload] = newMenu({ ...into(), uploading: "2/5" });
    expect(upload).toMatchObject({ id: "upload", disabled: "2/5" });
    expect(newMenu(into())[2]!.disabled).toBeUndefined();
  });
});

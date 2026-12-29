/** What a file's and a folder's menu offer, and that an entry acts on the file it was opened on. */
import { MENU_KEY, menuGroups } from "@prismshadow/penguin-web/internal";
import { expect, it, vi } from "vitest";
import { fileMenu, type FileMenuActs } from "../files/file-menus";

const noop = () => {};
const acts: FileMenuActs = {
  onOpen: noop,
  onReveal: noop,
  onCopyPath: noop,
  onDownload: noop,
  onAddToChat: noop,
  into: () => ({ onNewFile: noop, onNewFolder: noop, onUpload: noop }),
  onRename: noop,
  onDelete: noop,
};
const file = { path: "docs/plan.md", kind: "file" } as const;
const shown = (...menu: Parameters<typeof fileMenu>) =>
  menuGroups(fileMenu(...menu)).map((group) => group.map((item) => item.id));

it("offers what can be done, and never to delete a folder", () => {
  expect(shown(file, acts)).toEqual([
    ["open", "reveal"],
    ["rename"],
    ["add", "copy-path", "download"],
    ["delete"],
  ]);
  expect(shown(file, { onCopyPath: noop, onDownload: noop })).toEqual([["copy-path", "download"]]);
  expect(shown({ path: "docs", kind: "dir" }, acts)).toEqual([
    ["new-file", "new-folder", "upload"],
    ["rename"],
    ["add", "copy-path"],
  ]);
});

it("deletes the file it was opened on, with the key of a deletion only", () => {
  const onDelete = vi.fn();
  const items = fileMenu(file, { ...acts, onDelete });
  for (const item of items) if (item.hotkey !== MENU_KEY.remove) item.onSelect();
  expect(onDelete).not.toHaveBeenCalled();
  items.find((item) => item.hotkey === MENU_KEY.remove)!.onSelect();
  expect(onDelete).toHaveBeenCalledExactlyOnceWith(file);
});

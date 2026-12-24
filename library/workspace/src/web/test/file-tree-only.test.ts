// @vitest-environment jsdom
/**
 * The first draw of a long list (file-tree.tsx, `only`).
 *
 * - The rows asked for are drawn; those before and after them keep their room, in one piece each.
 * - An open folder and the selected row are drawn wherever they are. A closed folder is like a file.
 * - Drawn whole afterwards, the rows that were there are the same elements, and no room is left.
 */
import { afterEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { TooltipProvider } from "@prismshadow/penguin-kit";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  FileTree,
  type FileTreeRow,
} from "@prismshadow/penguin-library-workspace/web/files/file-tree";

afterEach(unmountAll);

const row = (path: string, kind: "dir" | "file", expanded = false): FileTreeRow => ({
  path,
  name: path.split("/").at(-1)!,
  kind,
  depth: path.split("/").length - 1,
  expanded,
  loaded: kind === "dir",
  empty: false,
});
const files = (dir: string, count: number) =>
  Array.from({ length: count }, (_, i) => row(`${dir}${i}.txt`, "file"));
const rows = [
  row("docs", "dir", true),
  ...files("docs/", 5),
  row("lib", "dir"),
  row("src", "dir", true),
  ...files("src/", 20),
  ...files("", 5),
];
const tree = (only: { from: number; to: number } | null) =>
  h(
    TooltipProvider,
    null,
    h(FileTree, {
      rows,
      only,
      label: "Files",
      selectedPath: "3.txt",
      onToggleDir: () => undefined,
      onOpenFile: () => undefined,
    }),
  );
const drawn = () =>
  [...document.querySelectorAll<HTMLElement>("[data-tree-path]")].map((el) => el.dataset.treePath);
const rooms = () => document.querySelectorAll('[role="tree"] li:not([role="treeitem"])').length;

it("draws the rows in view and keeps the room of the others", async () => {
  const view = await mount(tree({ from: 12, to: 15 }));
  expect(drawn()).toEqual(["docs", "src", "src/4.txt", "src/5.txt", "src/6.txt", "3.txt"]);
  // In docs, the closed folder, before and after the three in src, and around the selected one.
  expect(rooms()).toBe(6);
  const there = document.querySelector('[data-tree-path="src/5.txt"]');
  await view.rerender(tree(null));
  expect(drawn()).toEqual(rows.map((one) => one.path));
  expect(rooms()).toBe(0);
  expect(document.querySelector('[data-tree-path="src/5.txt"]')).toBe(there);
});

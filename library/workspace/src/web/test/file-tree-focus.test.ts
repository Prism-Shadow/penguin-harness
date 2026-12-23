// @vitest-environment jsdom
/**
 * Where the focus goes after an entry was renamed or moved (file-tree.tsx, `scrollTo.focus`): on its
 * row under the new name, also when the listing that has that row is drawn after the wish to go
 * there, once, and never away from a field the reader has gone to since.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { TooltipProvider } from "@prismshadow/penguin-kit";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { FileTree } from "@prismshadow/penguin-library-workspace/web/files/file-tree";

const rows = (...names: string[]) =>
  names.map((name) => ({
    path: name,
    name,
    kind: "file" as const,
    depth: 0,
    expanded: false,
    loaded: true,
    empty: false,
  }));
const focused = () =>
  document.activeElement
    ?.closest("[role=treeitem]")
    ?.querySelector("[data-tree-path]")
    ?.getAttribute("data-tree-path");
/** Past the frame in which the tree goes to the row. */
const frames = () => new Promise((done) => setTimeout(done, 60));
const row = (name: string) =>
  document.querySelector(`[data-tree-path="${name}"]`)!.closest<HTMLElement>("[role=treeitem]")!;

/** The tree beside a field, drawn again with `next`. */
const tree = (names: string[], scrollTo: { path: string; focus?: string } | null) =>
  h(
    TooltipProvider,
    null,
    h("input", { "data-field": "" }),
    h(FileTree, {
      rows: rows(...names),
      label: "Files",
      selectedPath: null,
      scrollTo,
      onToggleDir: () => undefined,
      onOpenFile: () => undefined,
    }),
  );

describe("the row of a renamed file", () => {
  afterEach(unmountAll);

  it("has the focus once the listing that has it is drawn", async () => {
    const view = await mount(tree(["intro.txt", "other.txt"], null));
    row("intro.txt").focus();
    const wish = { path: "prologue.txt", focus: "prologue.txt" };
    await view.rerender(tree(["intro.txt", "other.txt"], wish));
    await frames();
    expect(focused()).toBe("intro.txt");
    await view.rerender(tree(["other.txt", "prologue.txt"], wish));
    await frames();
    expect(focused()).toBe("prologue.txt");
    // Read again later, the listing asks for nothing any more.
    row("other.txt").focus();
    row("other.txt").blur();
    await view.rerender(tree(["other.txt"], wish));
    await view.rerender(tree(["other.txt", "prologue.txt"], wish));
    await frames();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves a field the reader has gone to alone", async () => {
    const view = await mount(tree(["intro.txt"], null));
    document.querySelector<HTMLInputElement>("[data-field]")!.focus();
    await view.rerender(tree(["prologue.txt"], { path: "prologue.txt", focus: "prologue.txt" }));
    await frames();
    expect(document.activeElement?.matches("[data-field]")).toBe(true);
  });
});

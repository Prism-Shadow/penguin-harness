/**
 * The App Center's search (app-search.ts) and its recently used list (recent-apps.ts), as rules.
 *
 * - A search matches a name in either language, ignoring case and the spaces around the query;
 *   it opens folders in place, keeps the grid's order, then the machines' apps it is handed, each
 *   app once. An empty query matches nothing.
 * - Opening an app puts it first in the recent list and drops its earlier place; the list holds
 *   the last eight.
 */
import { describe, expect, it } from "vitest";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import type {
  GridApp,
  GridItem,
} from "@prismshadow/penguin-library-workbench/web/app-center/arrangement";
import { searchApps } from "@prismshadow/penguin-library-workbench/web/app-center/app-search";
import {
  RECENT_MAX,
  withRecent,
} from "@prismshadow/penguin-library-workbench/web/app-center/recent-apps";

const app = (id: string, title: string, titleZh?: string, machineId?: string): GridApp => {
  const shortcut: AppCenterShortcut & { machineId?: string } = {
    agentId: "a1",
    agentName: "Helper",
    workbenchId: id,
    title,
    ...(titleZh !== undefined ? { titleZh } : {}),
    path: `/app/p/a1/${id}`,
    build: "ready",
    ...(machineId !== undefined ? { machineId } : {}),
  };
  return { type: "app", id: machineId ? `${machineId}:a1/${id}` : `a1/${id}`, shortcut };
};

describe("searchApps", () => {
  const board = app("board", "Board", "看板");
  const notes = app("notes", "Notes", "笔记");
  const todo = app("todo", "Todo", "待办");
  const grid: GridItem[] = [{ type: "folder", id: "f1", name: "Work", apps: [notes, todo] }, board];

  it("matches either language, across folders, in grid order", () => {
    expect(searchApps(grid, [], "  O ").map((a) => a.id)).toEqual([
      "a1/notes",
      "a1/todo",
      "a1/board",
    ]);
    expect(searchApps(grid, [], "笔记").map((a) => a.id)).toEqual(["a1/notes"]);
    expect(searchApps(grid, [], "   ")).toEqual([]);
  });

  it("puts the machines' apps it is handed after the grid's", () => {
    const remote = app("board", "Board", undefined, "office");
    expect(searchApps(grid, [remote], "board").map((a) => a.id)).toEqual([
      "a1/board",
      "office:a1/board",
    ]);
  });
});

describe("withRecent", () => {
  it("puts the opened app first, once, and keeps the last eight", () => {
    expect(withRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    const many = Array.from({ length: RECENT_MAX }, (_, i) => `app${i}`);
    const next = withRecent(many, "new");
    expect(next).toHaveLength(RECENT_MAX);
    expect(next[0]).toBe("new");
    expect(next).not.toContain(`app${RECENT_MAX - 1}`);
  });
});

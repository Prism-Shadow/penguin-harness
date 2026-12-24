// @vitest-environment jsdom
/**
 * What a change in the list draws again (session-list/main-folder.tsx): the folder it is in, with
 * its row, its menu and its moving rows, and none of the others.
 *
 * - A state, a title or a new conversation draws its own folder; a list read again that says the
 *   same draws none.
 * - A folded one is drawn for none of its conversations, and folds away with the rows it had.
 * - A folder that a change reaches out of view draws the row that changed, and no other row: its
 *   list stands still there, which is no news for the rows.
 * - What all rows are drawn from (a pin, what was read, a drag) draws every folder.
 * - A folder that was not drawn for a while still acts on the list as it is now: its fold keeps
 *   the other folds, its menu names what the list holds by then.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, useState, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S } from "@prismshadow/penguin-web/internal";
import { mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import type { GroupBlock } from "../session-list/main-group-block";
import { createSidebarActiveSessionStore } from "../session-list/active-session-store";
import { MainRowExtensions } from "../session-list/main-sidebar-fragments";
import { useMainSidebarFolderActs } from "../session-list/main-folder";
import { renderMainGroupByAgent } from "../session-list/main-group-by-agent";
import { renderMainGroupByWorkspace } from "../session-list/main-group-by-workspace";
import { useMainSidebarRenderGroupBody } from "../session-list/main-sidebar-render-group-body";
import { useMainSidebarRenderRows } from "../session-list/main-sidebar-render-rows";
import { useMainSidebarShowMore } from "../session-list/main-sidebar-show-more";

type Block = ComponentProps<typeof GroupBlock>;

/** The folders drawn since the last look, and each one as it was drawn last. */
const { drawn, blocks } = vi.hoisted(() => ({
  drawn: [] as string[],
  blocks: new Map<string, unknown>(),
}));
vi.mock("../session-list/main-group-block", async (importActual) => {
  const actual = await importActual<typeof import("../session-list/main-group-block")>();
  return {
    ...actual,
    GroupBlock: (props: Block) => {
      drawn.push(props.groupKey!);
      blocks.set(props.groupKey!, props);
      return actual.GroupBlock(props);
    },
  };
});
const block = (key: string) => blocks.get(key) as Block;
const drawnNow = () => [...new Set(drawn.splice(0))].sort();

const row = (sessionId: string, workspace: string, over: Partial<SessionInfo> = {}) =>
  ({
    sessionId,
    projectId: "p",
    agentId: `agent-${workspace}`,
    workspace: `/${workspace}`,
    title: sessionId,
    createdAt: "2026-12-23T09:00:00.000Z",
    lastActiveAt: "2026-12-23T09:00:00.000Z",
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    ...over,
  }) as SessionInfo;

const deleting = vi.fn();
const NAMES = ["a", "b", "c"];
const nothing = () => {};
/** What stays the same object in the app too. */
const STEADY = {
  loading: false,
  searching: false,
  machineNameOf: () => undefined,
  filterRows: (rows: SessionInfo[]) => rows,
  hasMoreFor: () => false,
  activityWatermarkFor: () => null,
  isLoadedFor: () => true,
  keepsRow: () => false,
  sessionOrder: [],
  pendingLoads: new Set(),
  openLists: new Set(),
  unreadLists: new Set(),
  effectiveSortMode: "recent",
  fetchScope: () => null,
  setOpenLists: nothing,
  loadRest: nothing,
  activeSessionStore: createSidebarActiveSessionStore(null),
  sessionSeen: { seededAt: 0, seen: new Map() },
  pinnedSessions: new Set(),
  dragSession: null,
  setDragSession: nothing,
  dropHint: null,
  setDropHint: nothing,
  commitManualDrop: nothing,
  gone: new Set(),
  agentNameById: new Map(),
  openSession: nothing,
  rowActs: () => ({}),
  newChat: nothing,
  go: nothing,
  openRenameWorkspace: nothing,
  setDeletingWorkspace: deleting,
  rowNow: (s: SessionInfo) => s,
  avatarSrc: () => undefined,
};

interface World {
  mode?: "workspace" | "agent";
  rows: SessionInfo[];
  over?: Record<string, unknown>;
}
/** The list as the controller hands it on: everything a render makes anew is new here too. */
function List({ mode = "workspace", rows, over = {} }: World) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());
  const add = (to: ReadonlySet<string>, key: string) => new Set([...to, key]);
  const groups = NAMES.map((name) => ({
    key: `/${name}`,
    label: name,
    fullPath: `/${name}`,
    machineId: null,
    temp: false,
    sessions: rows.filter((s) => s.workspace === `/${name}`),
  }));
  const agents = NAMES.map((name) => ({ agentId: `agent-${name}`, name, employments: [] }));
  const scope = {
    ...STEADY,
    groupMode: mode,
    sessions: rows,
    collapsedGroups: collapsed,
    pinnedGroups: pinned,
    toggleGroup: (key: string) => setCollapsed(add(collapsed, key)),
    togglePin: (key: string) => setPinned(add(pinned, key)),
    workspaceGroupCounts: new Map(
      groups.map((g) => [g.key, { totals: { active: g.sessions.length }, agents: { active: [] } }]),
    ),
    orderedWorkspaceGroups: groups,
    workspaceGroupSequence: groups.map((g) => g.key),
    orderedAgents: agents,
    agentGroupSequence: agents.map((a) => a.agentId),
    byAgent: new Map(agents.map((a, i) => [a.agentId, groups[i]!.sessions])),
    countsByAgent: new Map(
      agents.map((a, i) => [a.agentId, { active: groups[i]!.sessions.length }]),
    ),
    groupDragProps: () => ({ header: { draggable: true }, dropEdge: null }),
    ...over,
  };
  const list = useMainSidebarFolderActs(
    useMainSidebarRenderGroupBody(
      useMainSidebarShowMore(
        useMainSidebarRenderRows(
          scope as unknown as Parameters<typeof useMainSidebarRenderRows>[0],
        ),
      ),
    ),
  );
  return mode === "agent"
    ? h("div", null, renderMainGroupByAgent(list))
    : h("div", null, ...renderMainGroupByWorkspace(list).map((section) => section.body));
}
/** The rows drawn since the last look: each asks for its contributed marks as it is drawn. */
const rowsDrawn: string[] = [];
const rowsNow = () => [...new Set(rowsDrawn.splice(0))].sort();
const EXTENSIONS = {
  rows: { sessionEntries: [], workspaceEntries: [] } as never,
  marks: (s: SessionInfo) => {
    rowsDrawn.push(s.sessionId);
    return {};
  },
};
const page = (world: World) =>
  h(
    MemoryRouter,
    null,
    h(SidebarProvider, null, h(MainRowExtensions.Provider, { value: EXTENSIONS }, h(List, world))),
  );

const ROWS = () => NAMES.flatMap((name) => [row(`${name}1`, name), row(`${name}2`, name)]);
const withRow = (sessionId: string, over: Partial<SessionInfo>) =>
  ROWS().map((s) => (s.sessionId === sessionId ? { ...s, ...over } : s));

beforeEach(() => {
  drawn.length = 0;
  rowsDrawn.length = 0;
  blocks.clear();
  deleting.mockReset();
  // jsdom has none, and a list that changed asks for reduced motion.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: nothing,
    removeEventListener: nothing,
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe.each([
  ["by Workspace", "workspace" as const, (name: string) => `/${name}`],
  ["by Agent", "agent" as const, (name: string) => `agent-${name}`],
])("the list %s", (_, mode, keyOf) => {
  it("draws the folder in which something changed, and no other", async () => {
    const view = await mount(page({ mode, rows: ROWS() }));
    expect(drawnNow()).toEqual(NAMES.map(keyOf));

    await view.rerender(page({ mode, rows: withRow("b1", { status: "running" }) }));
    expect(drawnNow()).toEqual([keyOf("b")]);
    await view.rerender(page({ mode, rows: withRow("b1", { title: "named" }) }));
    expect(drawnNow()).toEqual([keyOf("b")]);
    expect(view.container.textContent).toContain("named");
    await view.rerender(page({ mode, rows: [...ROWS(), row("c3", "c")] }));
    expect(drawnNow()).toEqual([keyOf("b"), keyOf("c")]);
    expect(view.container.textContent).toContain("c3");
  });

  it("draws the row that changed, and no other, as its folder goes out of view and back", async () => {
    const rows = ROWS();
    const view = await mount(page({ mode, rows }));
    const list = [...view.container.querySelectorAll("[data-session-rows]")][1]!;
    expect(list.textContent).toContain("b1");
    const scrolled = (skipped: boolean) =>
      run(() =>
        list.dispatchEvent(
          Object.assign(new Event("contentvisibilityautostatechange"), { skipped }),
        ),
      );
    for (const [skipped, title] of [
      [true, "out of view"],
      [false, "in view"],
    ] as const) {
      await scrolled(skipped);
      rowsNow();
      const next = rows.map((s) => (s.sessionId === "b1" ? { ...s, title } : s));
      await view.rerender(page({ mode, rows: next }));
      expect(rowsNow()).toEqual(["b1"]);
    }
  });

  it("draws nothing for a list read again that says the same", async () => {
    const view = await mount(page({ mode, rows: ROWS() }));
    drawnNow();
    await view.rerender(page({ mode, rows: ROWS() }));
    expect(drawnNow()).toEqual([]);
  });

  it("draws every folder for a change of what all rows are drawn from", async () => {
    const view = await mount(page({ mode, rows: ROWS() }));
    drawnNow();
    for (const over of [
      { pinnedSessions: new Set(["a1"]) },
      { sessionSeen: { seededAt: 0, seen: new Map([["a1", Date.now()]]) } },
      { dragSession: { scope: keyOf("a"), id: "a1" } },
    ]) {
      await view.rerender(page({ mode, rows: ROWS(), over }));
      expect(drawnNow()).toEqual(NAMES.map(keyOf));
    }
  });

  it("folds a folder that was not drawn since another was folded, and keeps both", async () => {
    await mount(page({ mode, rows: ROWS() }));
    const later = block(keyOf("b"));
    await run(() => block(keyOf("a")).onToggle());
    drawnNow();
    await run(() => later.onToggle());
    expect(drawnNow()).toEqual([keyOf("b")]);
    expect([block(keyOf("a")).open, block(keyOf("b")).open]).toEqual([false, false]);
  });

  it("folds away with its rows, and is not drawn for them while it is closed", async () => {
    const view = await mount(page({ mode, rows: ROWS() }));
    await run(() => block(keyOf("a")).onToggle());
    expect(block(keyOf("a")).open).toBe(false);
    expect(block(keyOf("a")).children()).toMatchObject({
      props: { shown: { list: { rows: [{ sessionId: "a2" }, { sessionId: "a1" }] } } },
    });
    drawnNow();
    await view.rerender(page({ mode, rows: withRow("a1", { title: "named" }) }));
    expect(drawnNow()).toEqual([]);
  });

  it("pins from its menu, which then says the opposite", async () => {
    await mount(page({ mode, rows: ROWS() }));
    const entry = () => block(keyOf("a")).menu!({} as never);
    const pin = () => entry().find((item) => item.id === "pin")!;
    expect(pin().label).toBe(S.chat.pinSession);
    await run(() => pin().onSelect!());
    expect(pin().label).toBe(S.chat.unpinSession);
    expect(block(keyOf("a")).pinned).toBe(true);
  });
});

describe("the menu of a folder that was not drawn again", () => {
  it("counts what the list holds when it is opened", async () => {
    const view = await mount(page({ rows: ROWS() }));
    const opened = block("/a").menu!;
    drawnNow();
    // One more that the server counts and the list has not read yet.
    const counts = new Map([["/a", { totals: { active: 3 }, agents: { active: [] } }]]);
    const newChat = vi.fn();
    await view.rerender(
      page({
        rows: ROWS(),
        over: { workspaceGroupCounts: counts, newChat, hasMoreFor: () => true },
      }),
    );
    drawnNow();
    const pick = (id: string) =>
      run(() => opened({} as never).find((item) => item.id === id)!.onSelect!());
    await pick("new-chat");
    expect(newChat).toHaveBeenCalledWith({ workspace: "/a" });
    await pick("delete");
    expect(deleting).toHaveBeenCalledWith(expect.objectContaining({ key: "/a", count: 3 }));
  });

  it("says of its conversations what goes on by then, which the list is not drawn for", async () => {
    const rowNow = (s: SessionInfo) =>
      s.sessionId === "a1" ? { ...s, pendingApprovalCount: 1 } : s;
    await mount(page({ rows: withRow("a1", { status: "running" }), over: { rowNow } }));
    const entries = block("/a").menu!({} as never);
    await run(() => entries.find((item) => item.id === "delete")!.onSelect!());
    expect(deleting).toHaveBeenCalledWith(expect.objectContaining({ running: 0, waiting: 1 }));
  });
});

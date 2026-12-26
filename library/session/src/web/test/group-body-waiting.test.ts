// @vitest-environment jsdom
/**
 * A folder whose conversations are on their way (session-list/main-sidebar-render-group-body.tsx):
 * the server's count is already here, so it holds the room of the rows it is about to show, and
 * nothing under it moves when they come.
 *
 * - A short folder holds one row per conversation and offers no "show more".
 * - A long one holds its first page, and the row under it counts only what that page will hide.
 * - A folder with some of its rows holds only the rest of its first page; one the reader opened
 *   holds nothing, for what it waits for may be hundreds of rows.
 * - A server that did not answer leaves no placeholder, and the row that asks again.
 * - The open conversation keeps its row past the first page, and the row that asks for the rest
 *   counts it as shown.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  GroupBody,
  useMainSidebarRenderGroupBody,
} from "../session-list/main-sidebar-render-group-body";

type Scope = Parameters<typeof useMainSidebarRenderGroupBody>[0];

/** What the row under the folder was told it hides. */
let hidden: number | null = null;
/** The rows it drew. */
let drawn: string[] = [];
interface Folder {
  total: number;
  pending?: boolean;
  /** How many of its conversations are here already. */
  here?: number;
  opened?: boolean;
  /** Drawn for the first time: nothing was asked for yet. */
  unasked?: boolean;
  /** The conversation that is open. */
  open?: string;
}
const Body = ({
  total,
  pending = true,
  here = 0,
  opened = false,
  unasked = false,
  open,
}: Folder) => {
  const shown = useMainSidebarRenderGroupBody({
    hasMoreFor: () => true,
    activityWatermarkFor: () => null,
    isLoadedFor: () => !unasked,
    groupMode: "workspace",
    loading: false,
    keepsRow: (s: SessionInfo) => s.sessionId === open,
    pinnedSessions: new Set(),
    sessionOrder: [],
    pendingLoads: new Set(pending ? ["folder"] : []),
    openLists: new Set(opened ? ["folder"] : []),
    searching: false,
    effectiveSortMode: "recent",
    fetchScope: () => null,
    revealOf: (_key: string, plan: { hidden: number }) => plan,
  } as unknown as Scope).groupBody("folder", SESSIONS.slice(0, here), false, total, ["agent"]);
  drawn = shown.list.rows.map((s) => s.sessionId);
  hidden = shown.reveal!.hidden;
  // The rows themselves are drawn elsewhere (folder-isolation.test.ts).
  return h(GroupBody, {
    shown: { ...shown, list: { ...shown.list, rows: [] }, reveal: null },
    from: { searching: false },
    acts: {},
  } as unknown as Parameters<typeof GroupBody>[0]);
};

const SESSIONS = Array.from({ length: 30 }, (_, i) => ({
  sessionId: `s${i}`,
  agentId: "agent",
  lastActiveAt: new Date(Date.UTC(2026, 0, 1, 0, 60 - i)).toISOString(),
})) as unknown as SessionInfo[];

const show = async (props: Folder) => {
  await mount(h(SidebarProvider, null, h(Body, props)));
  return document.querySelectorAll('[data-sidebar="menu-skeleton"]').length;
};
afterEach(unmountAll);

describe("a folder waiting for its conversations", () => {
  it("holds a row for each conversation of a short folder", async () => {
    expect(await show({ total: 5 })).toBe(5);
    expect(hidden).toBe(0);
  });

  it("holds it from its first frame, before anything was asked for", async () => {
    expect(await show({ total: 5, pending: false, unasked: true })).toBe(5);
    expect(hidden).toBe(0);
  });

  it("holds the first page of a long one, and counts what that page will hide", async () => {
    expect(await show({ total: 137 })).toBe(10);
    expect(hidden).toBe(127);
  });

  it("holds only the rest of a first page that is partly here", async () => {
    expect(await show({ total: 8, here: 2 })).toBe(6);
    expect(hidden).toBe(0);
  });

  it("holds nothing under a list the reader opened", async () => {
    expect(await show({ total: 137, here: 10, opened: true })).toBe(0);
    expect(hidden).toBe(127);
  });

  it("holds nothing once a server did not answer, and offers the whole folder again", async () => {
    expect(await show({ total: 5, pending: false })).toBe(0);
    expect(hidden).toBe(5);
  });

  it("keeps the open conversation's row past the first page", async () => {
    await show({ total: 137, here: 30, pending: false, open: "s24" });
    expect(drawn).toEqual([...SESSIONS.slice(0, 10).map((s) => s.sessionId), "s24"]);
    expect(hidden).toBe(126);
    await show({ total: 137, here: 30, pending: false, open: "s4" });
    expect(drawn).toHaveLength(10);
    expect(hidden).toBe(127);
  });
});

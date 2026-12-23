/**
 * @vitest-environment jsdom
 *
 * What the sidebar's list is while the reader has a hand on it (session-list/
 * main-sidebar-settled-rows.tsx): the whole of it is of one moment. A reload that brought one new
 * chat also moved the edge of what is loaded, so the last row above the pointer went.
 */
import { act, createElement as h, useRef } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

import { useMainSidebarFetchScope } from "../session-list/main-sidebar-fetch-scope";
import { useMainSidebarSettledRows } from "../session-list/main-sidebar-settled-rows";

type Scope = Parameters<typeof useMainSidebarSettledRows>[0];
type List = ReturnType<typeof useMainSidebarSettledRows>;

const chat = (sessionId: string, more: Partial<SessionInfo> = {}) =>
  ({
    sessionId,
    agentId: "a1",
    workspace: "/w",
    source: "user",
    archived: false,
    status: "idle",
    lastActiveAt: `2026-01-01T00:00:0${sessionId.length}.000Z`,
    ...more,
  }) as SessionInfo;
/** One answer of the server: its rows, and an edge of its own. */
const answer = (...sessions: SessionInfo[]) => ({
  allSessions: sessions,
  sessions: sessions.filter((s) => !s.archived),
  byAgent: new Map([["a1", sessions.filter((s) => !s.archived)]]),
  countsByAgent: new Map([["a1", { active: sessions.length, archived: 0 }]]),
  workspaceCountsByAgent: new Map(),
  workspaceLatestActiveByAgent: new Map(),
  hasMoreFor: () => true,
  activityWatermarkFor: () => null,
  isLoadedFor: () => true,
});

const NONE: ReadonlySet<string> = new Set();
let list: List;
let show: (more: object) => Promise<void>;
let scope: object;
function Probe({ given }: { given: object }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  list = useMainSidebarSettledRows({ ...given, rootRef } as unknown as Scope);
  // It says whether the rows to come are ones the reader asked for.
  useMainSidebarFetchScope({
    groupMode: "time",
    pendingLoads: NONE,
    searchAsking: false,
    ...list,
  } as unknown as Parameters<typeof useMainSidebarFetchScope>[0]);
  return h("div", { ref: rootRef, id: "list" });
}
const ids = () => list.sessions.map((s) => s.sessionId);
const point = (type: string) =>
  act(async () => void document.querySelector("#list")!.dispatchEvent(new Event(type)));

const FIRST = answer(chat("aaa"), chat("bb"), chat("c"));
const LATER = answer(chat("new!"), chat("aaa"), chat("bb", { archived: true }));

beforeEach(async () => {
  vi.useFakeTimers();
  scope = {
    currentProjectId: "p",
    activeSessionId: null,
    searchQuery: "",
    isDeleted: () => false,
    machineIds: [],
    askingMachineIds: [],
    ...FIRST,
  };
  const view = await mount(h(Probe, { given: scope }));
  show = async (more) => {
    scope = { ...scope, ...more };
    await view.rerender(h(Probe, { given: scope }));
  };
});
afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
});

describe("useMainSidebarSettledRows", () => {
  it("follows the server while nobody has a hand on the list", async () => {
    await show(LATER);
    expect(ids()).toEqual(["new!", "aaa"]);
    expect(list.activityWatermarkFor).toBe(LATER.activityWatermarkFor);
  });

  it("is of one moment while the pointer is on it: rows, counts and what is loaded", async () => {
    await point("pointerenter");
    await show(LATER);
    expect(ids()).toEqual(["aaa", "bb", "c"]);
    expect([...list.gone]).toEqual(["bb"]);
    expect(list.countsByAgent).toBe(FIRST.countsByAgent);
    expect(list.activityWatermarkFor).toBe(FIRST.activityWatermarkFor);
    expect(list.hasMoreFor).toBe(FIRST.hasMoreFor);

    await point("pointerleave");
    await act(async () => void vi.advanceTimersByTime(600));
    expect(ids()).toEqual(["new!", "aaa"]);
    expect([...list.gone]).toEqual([]);
    expect(list.activityWatermarkFor).toBe(LATER.activityWatermarkFor);
  });

  it("lets a machine that connects wait as well, its first answer too", async () => {
    await show({ machineIds: ["m1"], askingMachineIds: ["m1"] });
    await point("pointerenter");
    await show({
      ...answer(chat("far!", { machineId: "m1" }), ...FIRST.sessions),
      askingMachineIds: [],
    });
    expect(ids()).toEqual(["aaa", "bb", "c"]);

    await point("pointerleave");
    await act(async () => void vi.advanceTimersByTime(600));
    expect(ids()).toEqual(["far!", "aaa", "bb", "c"]);
  });

  it("has what the reader asked for, what they made and what they took off at once", async () => {
    await point("pointerenter");
    await show({ pendingLoads: new Set(["folder"]) });
    await show(answer(chat("aaa"), chat("bb"), chat("c"), chat("older")));
    expect(ids()).toEqual(["aaa", "bb", "c", "older"]);
    await show({ pendingLoads: NONE });

    await show(LATER);
    expect(ids()).toEqual(["aaa", "bb", "c", "older"]);
    await show({ activeSessionId: "new!" });
    expect(ids()).toEqual(["new!", "aaa"]);

    list.mineRef.current.add("aaa");
    await show(answer(chat("new!")));
    expect(ids()).toEqual(["new!"]);
  });

  it("loses only the row the reader archives; undone, it is back at its place", async () => {
    await point("pointerenter");
    const waiting = chat("new!");
    list.mineRef.current.add("bb");
    await show(answer(waiting, chat("aaa"), chat("bb", { archived: true }), chat("c")));
    expect(ids()).toEqual(["aaa", "c"]);
    expect([...list.gone]).toEqual([]);
    expect(list.countsByAgent.get("a1")!.active).toBe(2);

    await show(answer(waiting, chat("aaa"), chat("bb"), chat("c")));
    expect(ids()).toEqual(["aaa", "bb", "c"]);
    expect(list.countsByAgent.get("a1")!.active).toBe(3);

    await point("pointerleave");
    await act(async () => void vi.advanceTimersByTime(600));
    expect(ids()).toEqual(["new!", "aaa", "bb", "c"]);
  });

  it("starts from what there is with every letter of a search, waiting chats included", async () => {
    await point("pointerenter");
    await show(LATER);
    await show({ searchQuery: "n" });
    expect(ids()).toEqual(["new!", "aaa"]);
  });

  it("shows another Project's list, and a list that was still empty, at once", async () => {
    await point("pointerenter");
    await show({ currentProjectId: "q", ...answer() });
    expect(ids()).toEqual([]);
    await show(LATER);
    expect(ids()).toEqual(["new!", "aaa"]);
  });
});

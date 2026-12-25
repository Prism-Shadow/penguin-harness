// @vitest-environment jsdom
/**
 * A list that gets or loses a conversation (main-sidebar-render-rows.tsx) draws that row alone. The
 * others only move, so the set of rows reaches what moves them and nothing else in them, and a row
 * that is on its way out is told of no later change.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import { createSidebarActiveSessionStore } from "@prismshadow/penguin-library-session/web/session-list/active-session-store";
import { MainRowExtensions } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-fragments";
import {
  SessionRows,
  type RowsFrom,
} from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-render-rows";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const told = vi.hoisted(() => new Map<string, unknown>());
/** The rows whose place in the motion was worked out. */
const placed = vi.hoisted(() => new Set<string>());
vi.mock("@prismshadow/penguin-kit", async (original) => {
  const kit = await original<typeof import("@prismshadow/penguin-kit")>();
  return {
    ...kit,
    MotionItem: (props: Parameters<typeof kit.MotionItem>[0] & { id?: string }) => {
      const row = JSON.stringify(props.children, (key, value) =>
        key.startsWith("_") ? undefined : (value as unknown),
      ).match(/"data-session-id":"(\w+)"/)?.[1];
      if (row !== undefined) {
        told.set(row, props.layoutDependency);
        placed.add(row);
      }
      return kit.MotionItem(props);
    },
  };
});

beforeEach(() =>
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })),
);
afterEach(async () => {
  told.clear();
  placed.clear();
  await unmountAll();
  vi.unstubAllGlobals();
});

const chat = (sessionId: string) =>
  ({
    sessionId,
    agentId: "a1",
    title: sessionId,
    pendingApprovalCount: 0,
  }) as unknown as LaidOutSession;
const [a, b, c, d] = [chat("a"), chat("b"), chat("c"), chat("d")];

async function list(first: LaidOutSession[]) {
  const drawn: string[] = [];
  const extensions = {
    rows: { sessionEntries: [] } as never,
    marks: (s: { sessionId: string }) => {
      drawn.push(s.sessionId);
      return {};
    },
  };
  const from = {
    activeSessionStore: createSidebarActiveSessionStore(null),
    sessionSeen: {},
    pinnedSessions: new Set<string>(),
    dragSession: null,
    dropHint: null,
    gone: new Set<string>(),
    searching: false,
    agentNameById: new Map<string, string>(),
    openSession: () => {},
    rowActs: () => ({}),
    dragScopeByRowRef: { current: new Map() },
    drag: {},
  } as unknown as RowsFrom;
  const of = (rows: LaidOutSession[]) =>
    h(
      SidebarProvider,
      null,
      h(
        MainRowExtensions.Provider,
        { value: extensions },
        h(SessionRows, { shown: { rows, withAgentHint: false }, from }),
      ),
    );
  const view = await mount(of(first));
  return async (rows: LaidOutSession[]) => {
    drawn.length = 0;
    placed.clear();
    await view.rerender(of(rows));
    return [...new Set(drawn)];
  };
}

it("draws a new conversation's row alone, and moves the others", async () => {
  const show = await list([a!, b!, c!]);
  const before = told.get("a");
  expect(before).toBeDefined();
  expect(await show([d!, a!, b!, c!])).toEqual(["d"]);
  expect(told.get("a")).not.toBe(before);
  expect(new Set(told.values()).size).toBe(1);
});

it("draws no row for one that leaves, nor for another order, which the rows' motion sits out", async () => {
  const show = await list([a!, b!, c!]);
  const before = told.get("a");
  expect(await show([c!, a!, b!])).toEqual([]);
  expect(told.get("a")).toBe(before);
  expect(await show([c!, a!])).toEqual([]);
  expect(told.get("a")).not.toBe(before);
  // The one on its way out: neither its own leaving nor what comes after it.
  expect(told.get("b")).toBe(before);
  expect(await show([d!, c!, a!])).toEqual(["d"]);
  expect(told.get("b")).toBe(before);
});

it("leaves the others alone, their motion too, when one says something new or the order changes", async () => {
  const show = await list([a!, b!, c!]);
  expect(await show([a!, { ...b!, title: "renamed" }, c!])).toEqual(["b"]);
  expect([...placed]).toEqual(["b"]);
  const renamed = { ...b!, title: "renamed" };
  await show([c!, a!, renamed]);
  expect(placed.has("a")).toBe(false);
  expect(placed.has("c")).toBe(false);
});

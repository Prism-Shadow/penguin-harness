// @vitest-environment jsdom
/**
 * The one mark on a conversation's row (main-session-row.tsx, row-glyph.ts): the most pressing
 * thing it has to say, by its name.
 */
import { createElement as h } from "react";

import { afterEach, describe, expect, it } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { SidebarProvider, SidebarMenu } from "@prismshadow/penguin-kit";
import { MainRowExtensions } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-fragments";
import { SidebarSessionRow } from "@prismshadow/penguin-library-session/web/session-list/main-session-row";
import { rowGlyph } from "@prismshadow/penguin-library-session/web/session-list/row-glyph";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(() => unmountAll());

const session = (over: Partial<SessionInfo> = {}): SessionInfo =>
  ({
    sessionId: "s1",
    agentId: "a1",
    title: "Greeting",
    pendingApprovalCount: 0,
    ...over,
  }) as SessionInfo;

const noop = () => {};

interface RowState {
  active?: boolean;
  agentHint?: string;
  activity?: "running" | "completedUnread" | null;
  background?: number;
  pinned?: boolean;
  s?: SessionInfo;
}

async function rowWith(first: RowState) {
  const list = (props: RowState) =>
    h(
      SidebarProvider,
      null,
      h(
        MainRowExtensions.Provider,
        { value: { rows: { sessionEntries: [] } as never, marks: () => ({}) } },
        h(
          SidebarMenu,
          null,
          h(SidebarSessionRow, {
            s: props.s ?? session(),
            active: props.active ?? false,
            activity: props.activity ?? null,
            background: props.background ?? 0,
            pinned: props.pinned ?? false,
            ...(props.agentHint !== undefined ? { agentHint: props.agentHint } : {}),
            onOpen: noop,
            acts: () => ({}),
          }),
        ),
      ),
    );
  const view = await mount(list(first));
  return {
    row: document.querySelector<HTMLElement>('[data-testid="session-row"]')!,
    show: (next: RowState) => view.rerender(list(next)),
  };
}
const renderRow = async (props: RowState) => (await rowWith(props)).row;

describe("the session row", () => {
  it("shows one mark, the most pressing, named for a screen reader", async () => {
    const row = await renderRow({
      activity: "running",
      pinned: true,
      s: session({ pendingApprovalCount: 2 }),
    });
    const marks = row.querySelectorAll('[data-row-part="glyph"] [role="img"]');
    expect(marks).toHaveLength(1);
    expect(row.querySelector('[data-row-part="glyph"]')!.getAttribute("data-glyph")).toBe(
      "approvals",
    );
  });
});

describe("rowGlyph", () => {
  const base = {
    approvals: 0,
    activity: null,
    background: 0,
    pinned: false,
    source: null,
  } as const;
  it("puts approvals before live work, live work before unread, unread before standing facts", () => {
    expect(rowGlyph({ ...base, approvals: 1, activity: "running" })?.kind).toBe("approvals");
    expect(rowGlyph({ ...base, activity: "running", pinned: true })?.kind).toBe("running");
    expect(rowGlyph({ ...base, activity: "compacting" })?.kind).toBe("compacting");
    expect(rowGlyph({ ...base, activity: "completedUnread", scheduled: "Daily" })?.kind).toBe(
      "unread",
    );
  });
});

// @vitest-environment jsdom
/**
 * A conversation's sidebar row (main-session-row.tsx, row-glyph.ts), as the reference sidebar
 * draws it:
 *
 * - The row is a plain line: a reserved slot of one icon's width, so the title starts under its
 *   folder's name, then the title. No avatar and no time.
 * - At its end, one box: at most one mark, the most pressing one (approvals, running,
 *   compacting, unread, then the standing facts), named by its `aria-label` and tooltip. The box
 *   is kept on every row, so titles end on one column.
 * - The mark gives way to the "more" button on hover, keyboard focus or an open menu, through a
 *   bare `transition-opacity` (the theme's state timing), with no duration of its own.
 * - The row's accessible name starts with its title, then the Agent and the mark's words.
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

async function renderRow(props: {
  active?: boolean;
  agentHint?: string;
  activity?: "running" | "completedUnread" | null;
  pinned?: boolean;
  s?: SessionInfo;
}) {
  await mount(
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
            background: 0,
            pinned: props.pinned ?? false,
            ...(props.agentHint !== undefined ? { agentHint: props.agentHint } : {}),
            onOpen: noop,
            onTogglePin: noop,
            onRename: noop,
            onMessaging: noop,
            onDelete: noop,
            onArchive: noop,
          }),
        ),
      ),
    ),
  );
  return document.querySelector<HTMLElement>('[data-testid="session-row"]')!;
}

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("the session row", () => {
  it("is the title one icon in, with no avatar and no time", async () => {
    const row = await renderRow({ agentHint: "Helper" });
    const title = row.querySelector('[data-row-part="title"]')!;
    expect(title.textContent).toBe("Greeting");
    const slot = title.previousElementSibling!;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect((slot as HTMLElement).style.width).toBe("16px");
    expect(row.querySelector('[data-row-part="avatar"]')).toBeNull();
    expect(row.querySelector('[data-row-part="time"]')).toBeNull();
  });

  it("keeps an empty end box on a row with nothing to say", async () => {
    const row = await renderRow({});
    const box = row.querySelector('[data-row-part="glyph"]')!;
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(box.querySelector('[role="img"]')).toBeNull();
  });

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

  it("gives the mark's box to the more button on hover, focus or an open menu", async () => {
    const row = await renderRow({ activity: "running" });
    const cls = classesOf(row.querySelector('[data-row-part="glyph"]'));
    expect(cls).toContain("md:group-hover/menu-item:opacity-0");
    expect(cls).toContain("md:group-focus-within/menu-item:opacity-0");
    expect(cls).toContain("md:group-data-menu-open/menu-item:opacity-0");
    expect(cls).toContain("transition-opacity");
    expect(cls.some((c) => /^duration-|^ease-|\d+m?s\b/.test(c))).toBe(false);
  });

  it("names itself by its title first, then the Agent and the mark", async () => {
    const row = await renderRow({ agentHint: "Helper", activity: "completedUnread" });
    const name = row.getAttribute("aria-label")!;
    expect(name.startsWith("Greeting, Helper, ")).toBe(true);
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
  it("is nothing when there is nothing to say", () => {
    expect(rowGlyph(base)).toBeNull();
  });
  it("puts approvals before live work, live work before unread, unread before standing facts", () => {
    expect(rowGlyph({ ...base, approvals: 1, activity: "running" })?.kind).toBe("approvals");
    expect(rowGlyph({ ...base, activity: "running", pinned: true })?.kind).toBe("running");
    expect(rowGlyph({ ...base, activity: "compacting" })?.kind).toBe("compacting");
    expect(rowGlyph({ ...base, activity: "completedUnread", scheduled: "Daily" })?.kind).toBe(
      "unread",
    );
  });
  it("orders the standing facts: scheduled, background, relayed, pinned, its source", () => {
    const source = { sourceLabel: "CLI", sourceGlyph: "M0 0" };
    const all = {
      ...base,
      scheduled: "Daily",
      background: 1,
      relay: "Telegram",
      pinned: true,
      source,
    };
    expect(rowGlyph(all)?.kind).toBe("scheduled");
    expect(rowGlyph({ ...all, scheduled: "" })?.kind).toBe("background");
    expect(rowGlyph({ ...all, scheduled: "", background: 0 })?.kind).toBe("relay");
    expect(rowGlyph({ ...all, scheduled: "", background: 0, relay: "" })?.kind).toBe("pinned");
    expect(rowGlyph({ ...all, scheduled: "", background: 0, relay: "", pinned: false })?.kind).toBe(
      "source",
    );
  });
});

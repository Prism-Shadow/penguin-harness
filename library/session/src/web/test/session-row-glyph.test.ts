// @vitest-environment jsdom
/**
 * A conversation's sidebar row (main-session-row.tsx, row-glyph.ts), as the reference sidebar
 * draws it:
 *
 * - The row is a plain line: a reserved slot of one icon's width, so the title starts under its
 *   folder's name, then the title. No avatar and no time.
 * - At its end, one box: at most one mark, the most pressing one (approvals, running,
 *   compacting, unread, then the standing facts), named by its `aria-label` and tooltip.
 * - The mark stays on screen on hover (its tooltip says what it means); the "more" button stands
 *   in a box of its own before it, kept empty from `md` up, so the title never moves. On a phone a
 *   row with no mark keeps no box for one.
 * - A mark stays while what it says goes on: several approvals answered one after the other are one
 *   wait, drawn once, and a count that changes redraws nothing.
 * - The row's accessible name starts with its title, then the Agent and the mark's words.
 */
import { act, createElement as h } from "react";
import { TerminalIcon } from "kubai-icons-react/line";
import { afterEach, describe, expect, it, vi } from "vitest";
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

const classesOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("the session row", () => {
  it("is the title one icon in, with no avatar and no time", async () => {
    const row = await renderRow({ agentHint: "Helper" });
    const title = row.querySelector('[data-row-part="title"]')!;
    expect(title.textContent).toBe("Greeting");
    const slot = title.previousElementSibling!;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect((slot as HTMLElement).style.width).toBe("1rem");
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

  it("keeps the hourglass while one question after another is answered", async () => {
    vi.useFakeTimers();
    try {
      const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
      const asked = { activity: "running", s: session({ pendingApprovalCount: 1 }) } as const;
      const answered = { activity: "running", s: session() } as const;
      const { row, show } = await rowWith(asked);
      const box = row.querySelector('[data-row-part="glyph"]')!;
      const drawn = box.querySelector("svg");
      for (let i = 0; i < 3; i++) {
        await show(answered);
        expect(box.getAttribute("data-glyph")).toBe("approvals");
        // An allowed command runs before the next question.
        await pass(600);
        expect(box.getAttribute("data-glyph")).toBe("approvals");
        await show(asked);
        await pass(500);
      }
      // Several at once: the count goes down, and the drawing stays.
      await show({ ...asked, s: session({ pendingApprovalCount: 2 }) });
      expect(box.querySelectorAll("svg")).toHaveLength(1);
      expect(box.querySelector("svg")).toBe(drawn);

      await show(answered);
      await pass(1000);
      expect(box.getAttribute("data-glyph")).toBe("running");
      // Asked while a command goes on in the background, the run itself over.
      await show({ s: session({ pendingApprovalCount: 1 }), background: 1 });
      expect(box.getAttribute("data-glyph")).toBe("approvals");
      await show({ s: session(), background: 1 });
      expect(box.getAttribute("data-glyph")).toBe("approvals");
      // Over with the answer: from the wait to what came of it.
      await show({ activity: "completedUnread" });
      expect(box.getAttribute("data-glyph")).toBe("approvals");
      await pass(500);
      expect(box.getAttribute("data-glyph")).toBe("unread");
      // The message that waited starts as a run ends.
      await show({ activity: "running" });
      await show({ activity: "completedUnread" });
      await pass(85);
      expect(box.getAttribute("data-glyph")).toBe("running");
      await show({ activity: "running" });
      await pass(500);
      expect(box.getAttribute("data-glyph")).toBe("running");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a mark on screen on hover, with the more button in a box of its own before it", async () => {
    const row = await renderRow({ activity: "running" });
    const box = row.querySelector('[data-row-part="glyph"]')!;
    // Never faded on hover or focus: its tooltip has to be reachable.
    expect(classesOf(box).some((c) => c.includes("opacity-0"))).toBe(false);
    // The empty box before it, kept from md up, is the "more" button's place.
    const slot = box.previousElementSibling!;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(classesOf(slot)).toEqual(expect.arrayContaining(["w-5", "max-md:hidden"]));
    const more = row.parentElement!.querySelector('[data-sidebar="menu-action"]')!;
    expect(classesOf(more)).toContain("md:right-8");
  });

  it("keeps no mark box on a phone when there is nothing to say", async () => {
    const row = await renderRow({});
    expect(classesOf(row.querySelector('[data-row-part="glyph"]'))).toContain("max-md:hidden");
    const more = row.parentElement!.querySelector('[data-sidebar="menu-action"]')!;
    expect(classesOf(more)).not.toContain("md:right-8");
  });

  it("shows an unread reply by a heavier title and a mark with a shape and a name of its own", async () => {
    const read = classesOf((await renderRow({})).querySelector('[data-row-part="title"]'));
    await unmountAll();
    const row = await renderRow({ activity: "completedUnread" });
    const title = row.querySelector('[data-row-part="title"]');
    expect(classesOf(title).filter((c) => !read.includes(c))).toEqual(["font-semibold"]);
    // Drawn as an icon, never as a bare dot: a dot says nothing but its colour.
    const mark = row.querySelector('[data-glyph="unread"] [role="img"]')!;
    expect(mark.querySelector("svg")).not.toBeNull();
    expect(mark.querySelector(".rounded-full")).toBeNull();
    expect(mark.getAttribute("aria-label")).toBeTruthy();
  });

  it("draws every mark at one size, which follows the text size", async () => {
    const marks = [
      { activity: "completedUnread" as const },
      { pinned: true },
      { s: session({ pendingApprovalCount: 1 }) },
      { s: session({ source: "cli" }) },
      { s: session({ source: "api" }) },
    ];
    const sizes = [];
    for (const props of marks) {
      const row = await renderRow(props);
      const svg = row.querySelector<SVGElement>('[data-row-part="glyph"] svg')!;
      sizes.push([svg.style.width, svg.getAttribute("stroke-width")]);
      await unmountAll();
    }
    expect(new Set(sizes.map(String)).size).toBe(1);
    expect(sizes[0]![0]).toMatch(/rem$/);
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
    const source = { sourceLabel: "CLI", sourceIcon: TerminalIcon };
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

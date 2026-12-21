// @vitest-environment jsdom
/**
 * The Agent's avatar on a sidebar Session row (main-session-row.tsx), as the original list drew it:
 *
 * - It rests hidden and shows only while the row is hovered, holds keyboard focus (focus-visible,
 *   not a mouse click's focus) or has its menu open. The selected row is no exception.
 * - Hidden is `opacity-0`, never removal: the slot keeps its width, so the title does not move
 *   when the avatar appears. A row without an Agent hint keeps an empty slot of the same width.
 * - It fades through a bare `transition-opacity` (the theme's state duration and curve, instant
 *   under reduced motion), with no duration of its own.
 * - The state marks (running, approvals waiting) carry no hover gate: they show at rest.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { SidebarProvider, SidebarMenu } from "@prismshadow/penguin-kit";
import { MainRowExtensions } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-fragments";
import { SidebarSessionRow } from "@prismshadow/penguin-library-session/web/session-list/main-session-row";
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
  activity?: "running" | null;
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
            pinned: false,
            lastActive: "5 天前",
            locale: "zh",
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

describe("session row avatar", () => {
  for (const active of [false, true]) {
    it(`rests hidden and reveals on hover, keyboard focus or an open menu (active=${active})`, async () => {
      const row = await renderRow({ agentHint: "Helper", active });
      const avatar = row.querySelector('[data-row-part="avatar"]');
      expect(avatar).not.toBeNull();
      expect(avatar!.getAttribute("aria-label")).toBe("Helper");
      const cls = classesOf(avatar);
      expect(cls).toContain("opacity-0");
      expect(cls).toContain("group-hover/menu-item:opacity-100");
      expect(cls).toContain("group-has-focus-visible/menu-item:opacity-100");
      expect(cls).toContain("group-data-menu-open/menu-item:opacity-100");
      // A mouse click's focus must not hold it shown: only focus-visible does.
      expect(cls.some((c) => c.startsWith("group-focus-within"))).toBe(false);
      // Hidden by opacity only, so the slot keeps its width and the title never shifts.
      expect(cls).not.toContain("hidden");
      expect(cls).not.toContain("invisible");
      expect(cls).toContain("shrink-0");
      // The theme's state timing; nothing spelled here.
      expect(cls).toContain("transition-opacity");
      expect(cls.some((c) => /^duration-|^ease-|ms\b/.test(c))).toBe(false);
      // The avatar leads the title.
      expect(avatar!.nextElementSibling?.getAttribute("data-row-part")).toBe("title");
    });
  }

  it("keeps an empty slot of the avatar's width where there is no Agent hint", async () => {
    const row = await renderRow({});
    expect(row.querySelector('[data-row-part="avatar"]')).toBeNull();
    const title = row.querySelector('[data-row-part="title"]')!;
    const slot = title.previousElementSibling as HTMLElement;
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(slot.style.width).toBe("16px");
  });

  it("shows the state marks whatever the hover", async () => {
    const row = await renderRow({
      agentHint: "Helper",
      activity: "running",
      s: session({ pendingApprovalCount: 2 }),
    });
    for (const part of ["state", "approvals"]) {
      const el = row.querySelector(`[data-row-part="${part}"]`);
      expect(el, part).not.toBeNull();
      const cls = classesOf(el);
      expect(cls).not.toContain("opacity-0");
      expect(cls.some((c) => c.includes("hover"))).toBe(false);
    }
  });
});

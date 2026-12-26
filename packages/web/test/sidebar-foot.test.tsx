/**
 * The sidebar's foot keeps its three quick icons beside the account's row: help, the archived chats
 * and Settings, one press away while the sidebar is open and while it is folded. The stylesheet
 * shows one set per state (`data-only`), so the markup holds both.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { SidebarProvider } from "@prismshadow/penguin-kit";

const waiting = vi.hoisted(() => ({ count: 0 }));
vi.mock("../src/state/auth", () => ({
  useAuth: () => ({ user: { userId: "harbour", displayName: "Harbour Master", isAdmin: true } }),
}));
vi.mock("../src/state/sessions", () => ({ useArchivedWaiting: () => waiting.count }));

const { SidebarAccountFooter } = await import("../src/web-app/sidebar/account-footer");
const { S } = await import("../src/lib/strings");

function render(open: boolean): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SidebarProvider open={open}>
        <SidebarAccountFooter note={null} />
      </SidebarProvider>
    </MemoryRouter>,
  );
}

/** The accessible names of the buttons only `state` shows, in order. */
function names(markup: string, state: "open" | "rail"): string[] {
  const start = markup.indexOf(`data-only="${state}"`);
  const other = markup.indexOf(`data-only="${state === "open" ? "rail" : "open"}"`);
  const part = markup.slice(start, other > start ? other : undefined);
  return [...part.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map(([, name]) => name!);
}

describe("the sidebar's foot", () => {
  beforeEach(() => {
    waiting.count = 0;
  });

  for (const [state, open] of [
    ["open", true],
    ["rail", false],
  ] as const) {
    it(`has help, the archived chats and Settings (${state})`, () => {
      const markup = render(open);
      expect(names(markup, state).slice(0, 3)).toEqual([
        S.nav.help,
        S.nav.archivedChats,
        S.settings.title,
      ]);
      expect(markup).toContain("Harbour Master");
    });
  }

  it("counts the chats that wait on the archive's icon, and says so in its name", () => {
    waiting.count = 3;
    const markup = render(true);
    const says = `${S.nav.archivedChats}: ${S.chat.start.waitingCount(3)}`;
    expect(names(markup, "open")).toContain(says);
    expect(names(markup, "rail")).toContain(says);
    expect(markup.match(/data-slot=\"corner-count\"/g)).toHaveLength(1);
    expect(markup.match(/data-slot=\"corner-dot\"/g)).toHaveLength(1);
    // A longer number would cover the small icon: the name has it.
    waiting.count = 12;
    expect(render(true)).toMatch(/data-slot=\"corner-count\"[^>]*>9\+</);
    expect(names(render(true), "open")).toContain(
      `${S.nav.archivedChats}: ${S.chat.start.waitingCount(12)}`,
    );
    // Not on the account's own row any more.
    expect(markup).toContain(`aria-label="Harbour Master · ${S.admin.roleAdmin}"`);
  });
});

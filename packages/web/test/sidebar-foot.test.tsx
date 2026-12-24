/**
 * The sidebar's foot keeps its three quick icons beside the account's row: help, the archived chats
 * and Settings, one press away.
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

function render(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SidebarProvider>
        <SidebarAccountFooter note={null} />
      </SidebarProvider>
    </MemoryRouter>,
  );
}

/** The accessible names of the buttons after the account's row, in order. */
const names = (markup: string) =>
  [
    ...markup
      .slice(markup.indexOf("sidebar-foot-buttons"))
      .matchAll(/<button[^>]*aria-label="([^"]*)"/g),
  ].map(([, name]) => name!);

describe("the sidebar's foot", () => {
  beforeEach(() => {
    waiting.count = 0;
  });

  it("has help, the archived chats and Settings beside the account", () => {
    const markup = render();
    expect(names(markup)).toEqual([S.nav.help, S.nav.archivedChats, S.settings.title]);
    expect(markup).toContain("Harbour Master");
  });

  it("counts the chats that wait on the archive's icon, and says so in its name", () => {
    waiting.count = 3;
    const markup = render();
    expect(names(markup)).toContain(`${S.nav.archivedChats}: ${S.chat.start.waitingCount(3)}`);
    expect(markup.match(/data-corner-count/g)).toHaveLength(1);
    // A longer number would cover the small icon: the name has it.
    waiting.count = 12;
    expect(render()).toMatch(/data-corner-count[^>]*>9\+</);
    expect(names(render())).toContain(`${S.nav.archivedChats}: ${S.chat.start.waitingCount(12)}`);
    // Not on the account's own row any more.
    expect(markup).toContain(`aria-label="Harbour Master · ${S.admin.roleAdmin}"`);
  });
});

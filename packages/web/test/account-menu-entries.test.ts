// @vitest-environment jsdom
/**
 * The account menu (web-app/sidebar/user-menu.tsx) holds what the three icons beside its row don't:
 * the account, the downloads, signing out. Where a low window leaves no room for the icons, it holds
 * what they do as well, so nothing gets out of reach.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({ desktop: false, settings: [] as unknown[] }));
vi.mock("../src/lib/account-menu", async (original) => ({
  ...(await original<typeof import("../src/lib/account-menu")>()),
  isDesktopShellWindow: () => seen.desktop,
}));
vi.mock("../src/lib/settings-request", async (original) => ({
  ...(await original<typeof import("../src/lib/settings-request")>()),
  requestSettings: (request: unknown) => seen.settings.push(request),
}));

import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mountAppWindow } from "./helpers/app-window";
import { click, unmountAll, waitFor } from "./helpers/dom";

const NAME = ADMIN_ME.user.displayName ?? ADMIN_ME.user.userId;
const accountRow = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-slot="sidebar"] [data-sidebar="footer"] button',
    ),
  ].find((button) => (button.getAttribute("aria-label") ?? "").startsWith(NAME));
const entries = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? "");

/** jsdom lays nothing out: this one says how high the rail's three icons are. */
const height = { of: 90 };
class Sizes {
  constructor(private readonly tell: (entries: unknown[]) => void) {}
  observe(target: Element) {
    if (target.classList.contains("sidebar-foot-rail"))
      this.tell([{ contentRect: { height: height.of } }]);
  }
  unobserve() {}
  disconnect() {}
}

/** Opens the app, the sidebar folded where the icons have no room, and presses the account's row. */
async function press({ room }: { room: boolean }) {
  height.of = room ? 90 : 0;
  if (!room) localStorage.setItem("penguin.sidebarCollapsed", "1");
  await mountAppWindow();
  await waitFor(() => accountRow() !== undefined);
  await click(accountRow()!);
}

describe("the account menu", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", Sizes);
    Object.assign(seen, { desktop: false, settings: [] });
  });
  afterEach(async () => {
    await unmountAll();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("has the account and Sign out, and nothing the icons beside it do", async () => {
    await press({ room: true });
    expect(entries()).toHaveLength(2);
    expect(entries()[0]).toContain(NAME);
    expect(entries()[1]).toBe(en.auth.logout);
  });

  it("has all that the icons do while they are not on screen", async () => {
    await press({ room: false });
    for (const words of [
      en.settings.title,
      en.nav.archivedChats,
      en.nav.help,
      en.nav.shortcuts,
      en.nav.releaseNotes,
      en.appInfo.menuEntry,
    ])
      expect(entries().some((entry) => entry.startsWith(words))).toBe(true);
  });

  it("opens the account's settings at once where it would hold nothing else", async () => {
    seen.desktop = true;
    await press({ room: true });
    expect(entries()).toEqual([]);
    expect(seen.settings).toEqual([{ section: "account" }]);
    // Nor does the row say that it has a menu: it says where it leads.
    expect(accountRow()!.hasAttribute("aria-haspopup")).toBe(false);
    expect(accountRow()!.hasAttribute("aria-expanded")).toBe(false);
    expect(accountRow()!.getAttribute("aria-label")).toContain(en.nav.accountSettings);
  });
});

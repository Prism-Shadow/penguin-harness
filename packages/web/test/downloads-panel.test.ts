// @vitest-environment jsdom
/**
 * The download panel in the app (components/downloads/downloads-panel.tsx, floated by
 * web-app/corner-stack.tsx), how the account menu brings it back (web-app/sidebar/user-menu.tsx),
 * and what signing out does to the list (state/auth.tsx, lib/downloads/). The app window is the
 * real layout on the fake server, with the app's corner column beside it.
 *
 * - Given the panel open, it floats in the bottom-right corner column over the page — portaled
 *   out of the shell, not docked in a column of the window — so the shell's columns are the same
 *   with it open as with it closed: opening it resizes nothing.
 * - Given the panel open, a reload opens the window with it open again; closed with its cross, it
 *   stays closed across a reload, and the next download opens it again.
 * - Given a closed panel and a list with rows, the account menu offers Downloads, which opens it;
 *   with an empty list the menu has no such row.
 * - The header names the panel and, beside it, counts the running downloads and the waiting ones
 *   apart, naming each only when there are some, and nothing when none is under way.
 * - Signing out empties the list, takes the panel away and removes the stored list
 *   (`penguin.downloads`) and the panel's state, so the next person on a shared browser finds no
 *   file names behind.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import {
  DownloadsPanel,
  useDownloadsPanelShown,
} from "../src/components/downloads/downloads-panel";
import { downloadsStore, startDownload } from "../src/lib/downloads";
import type { DownloadItem } from "../src/lib/downloads";
import { PANEL_KEY, STORAGE_KEY } from "../src/lib/downloads/download-store";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { AuthProvider, useAuth } from "../src/state/auth";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mountAppWindow } from "./helpers/app-window";
import { json, stubFetch } from "./helpers/fetch";
import { click, mount, run, unmountAll, waitFor } from "./helpers/dom";

function row(id: string, state: DownloadItem["state"]): DownloadItem {
  return {
    id,
    url: `/api/files/${id}`,
    name: `${id}.bin`,
    state,
    received: state === "done" ? 10 : 0,
    total: 10,
    speed: null,
    remaining: null,
    failure: null,
    engine: "browser",
    openable: false,
    revealable: false,
    createdAt: 0,
  };
}

const panel = () => document.querySelector<HTMLElement>("[data-download-panel]");
const header = () => panel()?.querySelector("h2")?.textContent;
/** The shell's columns, as the window lays them out: which slots, and what each holds. */
const columns = () =>
  Array.from(
    document.querySelector('[data-slot="sidebar-inset"]')?.parentElement?.children ?? [],
    (child) => `${child.getAttribute("data-slot") ?? child.tagName}:${child.children.length}`,
  );

/** Opens the app window, or opens it again as a reload does: the list and the store stay. */
async function load() {
  await unmountAll();
  await mountAppWindow();
  await waitFor(() => document.querySelector('[data-slot="sidebar-inset"]') !== null);
}

/** Opens the account menu from the sidebar's account row; resolves to its rows' names. */
async function openAccountMenu(): Promise<string[]> {
  // The footer's account row: the menu button that names the account (after the Project).
  const trigger = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      '[data-slot="sidebar"] [data-sidebar="footer"] button[aria-haspopup="menu"]',
    ),
  ).find((button) =>
    (button.getAttribute("aria-label") ?? button.textContent ?? "").includes(
      ADMIN_ME.user.displayName ?? ADMIN_ME.user.userId,
    ),
  );
  if (trigger === undefined) throw new Error("no account row in the sidebar");
  await click(trigger);
  await waitFor(() => document.querySelector('[role="menuitem"]') !== null);
  return Array.from(document.querySelectorAll('[role="menuitem"]'), (item) =>
    (item.textContent ?? "").trim(),
  );
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  downloadsStore.setState({ items: [], visible: false, latest: null });
  localStorage.clear();
});

describe("the download panel in the app window", () => {
  it("floats in the corner column over the page, so opening it resizes none of the window's columns", async () => {
    downloadsStore.setState({ items: [row("a", "done")], visible: false });
    await load();
    const closed = columns();

    await run(() => downloadsStore.setState({ visible: true }));
    await waitFor(() => panel() !== null);
    const column = panel()!.closest<HTMLElement>("[data-corner-column]");
    expect(column).not.toBeNull();
    expect(column!.parentElement).toBe(document.body);
    expect(panel()!.closest('[data-slot="sidebar-inset"]')).toBeNull();
    expect(document.querySelector('[data-slot="dock"]')).toBeNull();
    expect(columns()).toEqual(closed);
  });

  it("stays open across a reload until it is closed, then stays closed until the next download", async () => {
    downloadsStore.setState({ items: [row("a", "done")], visible: true });
    await load();
    await load();
    await waitFor(() => panel() !== null);
    expect(localStorage.getItem(PANEL_KEY)).toBe("open");

    await click(panel()!.querySelector(`button[aria-label="${en.downloads.close}"]`)!);
    expect(panel()).toBeNull();
    await load();
    expect(panel()).toBeNull();
    expect(localStorage.getItem(PANEL_KEY)).toBe("closed");

    await run(() => startDownload({ url: "/api/files/b.bin", name: "b.bin" }));
    await waitFor(() => panel() !== null);
    expect(panel()!.textContent).toContain("b.bin");
  });

  it("comes back from the account menu's Downloads row, offered only while the list has rows", async () => {
    downloadsStore.setState({ items: [row("a", "done")], visible: false });
    await load();
    expect(panel()).toBeNull();
    expect(await openAccountMenu()).toContain(en.downloads.menuEntry);

    const entry = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (item) => item.textContent?.trim() === en.downloads.menuEntry,
    );
    await click(entry!);
    await waitFor(() => panel() !== null);
    expect(panel()!.textContent).toContain("a.bin");
    expect(document.querySelector('[role="menuitem"]')).toBeNull();

    await run(() => downloadsStore.setState({ items: [], visible: false }));
    expect(await openAccountMenu()).not.toContain(en.downloads.menuEntry);
  });
});

let signOut: (() => Promise<void>) | null = null;
function SignOut() {
  signOut = useAuth().logout;
  return null;
}

/** The panel as the corner column shows it: only while it is shown. */
function Shown() {
  return useDownloadsPanelShown() ? h(DownloadsPanel) : null;
}

async function signedIn(items: DownloadItem[]) {
  stubFetch((request) => (request.path === "/api/me" ? json(ADMIN_ME) : json({})));
  await mount(h(AuthProvider, null, h(Shown), h(SignOut)));
  await run(() => downloadsStore.setState({ items, visible: true }));
  await waitFor(() => panel() !== null);
}

describe("the download panel's header and sign-out", () => {
  it("counts the running and the waiting downloads apart, naming each only when there are some", async () => {
    await signedIn([row("a", "running"), row("b", "running"), row("c", "waiting")]);
    expect(header()).toBe("Downloads 2 active, 1 waiting");
    await run(() => downloadsStore.setState({ items: [row("c", "waiting"), row("d", "done")] }));
    expect(header()).toBe("Downloads 1 waiting");
    await run(() => downloadsStore.setState({ items: [row("d", "done")] }));
    expect(header()).toBe("Downloads");
  });

  it("leaves no list, no panel and no stored file names behind after signing out", async () => {
    await signedIn([row("report", "done"), row("dump", "failed")]);
    expect(localStorage.getItem(STORAGE_KEY)).toContain("report.bin");

    await run(() => signOut!());
    expect(downloadsStore.getState().items).toEqual([]);
    expect(panel()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(PANEL_KEY)).toBeNull();
  });
});

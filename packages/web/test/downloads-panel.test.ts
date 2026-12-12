// @vitest-environment jsdom
/**
 * The download panel in the app (components/downloads/downloads-panel.tsx, docked by
 * web-app/app-layout.tsx) and what signing out does to the list (state/auth.tsx, lib/downloads/).
 * The app window is the real layout on the fake server.
 *
 * - Given the panel open in a window 1024px or wider, it is docked on the window's right edge in
 *   the shell's dock column, beside the page rather than in it; in a narrower window it is docked
 *   at the bottom of the main column instead, and there is no dock column.
 * - Given the panel open, a reload opens the window with it open again.
 * - Given the panel closed with its cross, it stays closed across a reload; the next download
 *   opens it again.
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

/** Opens the app window, or opens it again as a reload does: the list and the store stay. */
async function load(wide: boolean) {
  await unmountAll();
  await mountAppWindow({ wide });
  await waitFor(() => document.querySelector('[data-slot="main"]') !== null);
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  downloadsStore.setState({ items: [], visible: false, latest: null });
  localStorage.clear();
});

describe("the download panel in the app window", () => {
  it("docks on the window's right edge beside the page, and at the page's bottom in a narrow window", async () => {
    downloadsStore.setState({ items: [row("a", "done")], visible: true });
    await load(true);
    await waitFor(() => panel() !== null);
    expect(panel()!.closest('[data-slot="dock"]')).not.toBeNull();
    expect(panel()!.closest('[data-slot="main"]')).toBeNull();
    expect(panel()!.dataset.placement).toBe("side");

    await load(false);
    await waitFor(() => panel() !== null);
    expect(document.querySelector('[data-slot="dock"]')).toBeNull();
    expect(panel()!.closest('[data-slot="main"]')).not.toBeNull();
    expect(panel()!.dataset.placement).toBe("bottom");
  });

  it("stays open across a reload until it is closed, then stays closed until the next download", async () => {
    downloadsStore.setState({ items: [row("a", "done")], visible: true });
    await load(true);
    await load(true);
    await waitFor(() => panel() !== null);
    expect(localStorage.getItem(PANEL_KEY)).toBe("open");

    await click(panel()!.querySelector(`button[aria-label="${en.downloads.close}"]`)!);
    expect(panel()).toBeNull();
    await load(true);
    expect(panel()).toBeNull();
    expect(localStorage.getItem(PANEL_KEY)).toBe("closed");

    await run(() => startDownload({ url: "/api/files/b.bin", name: "b.bin" }));
    await waitFor(() => panel() !== null);
    expect(panel()!.textContent).toContain("b.bin");
  });
});

let signOut: (() => Promise<void>) | null = null;
function SignOut() {
  signOut = useAuth().logout;
  return null;
}

/** The panel as the layout shows it: only while it is shown. */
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

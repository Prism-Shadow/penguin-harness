// @vitest-environment jsdom
/**
 * The download panel in the app (components/downloads/downloads-layer.tsx) and what signing out
 * does to the list (state/auth.tsx, lib/downloads/).
 *
 * - The header counts the running downloads and the waiting ones apart, naming each only when
 *   there are some.
 * - Signing out empties the list, takes the panel away and removes the stored list
 *   (`penguin.downloads`), so the next person on a shared browser finds no file names behind.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { DownloadsLayer } from "../src/components/downloads/downloads-layer";
import { downloadsStore } from "../src/lib/downloads";
import type { DownloadItem } from "../src/lib/downloads";
import { STORAGE_KEY } from "../src/lib/downloads/download-store";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { AuthProvider, useAuth } from "../src/state/auth";
import { ADMIN_ME } from "./helpers/admin-settings";
import { json, stubFetch } from "./helpers/fetch";
import { mount, run, unmountAll, waitFor } from "./helpers/dom";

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

let signOut: (() => Promise<void>) | null = null;
function SignOut() {
  signOut = useAuth().logout;
  return null;
}

async function signedIn(items: DownloadItem[]) {
  stubFetch((request) => (request.path === "/api/me" ? json(ADMIN_ME) : json({})));
  await mount(h(AuthProvider, null, h(DownloadsLayer), h(SignOut)));
  await run(() => downloadsStore.setState({ items, visible: true, expanded: true }));
  await waitFor(() => document.querySelector("[data-download-panel]") !== null);
}

const header = () => document.querySelector("[data-download-panel] h2")?.textContent;

describe("the download panel in the app", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    downloadsStore.setState({ items: [], visible: false, expanded: false });
    localStorage.clear();
  });

  it("counts the running and the waiting downloads apart, naming each only when there are some", async () => {
    await signedIn([row("a", "running"), row("b", "running"), row("c", "waiting")]);
    expect(header()).toBe("Downloads (2 in progress, 1 waiting)");
    await run(() => downloadsStore.setState({ items: [row("c", "waiting"), row("d", "done")] }));
    expect(header()).toBe("Downloads (1 waiting)");
    await run(() => downloadsStore.setState({ items: [row("d", "done")] }));
    expect(header()).toBe("Downloads");
  });

  it("leaves no list, no panel and no stored file names behind after signing out", async () => {
    await signedIn([row("report", "done"), row("dump", "failed")]);
    expect(localStorage.getItem(STORAGE_KEY)).toContain("report.bin");

    await run(() => signOut!());
    expect(downloadsStore.getState().items).toEqual([]);
    expect(document.querySelector("[data-download-panel]")).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

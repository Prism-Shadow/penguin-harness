// @vitest-environment jsdom
/**
 * The update button beside the account, its update dialog and the one-time notice after an
 * update, rendered for real; only HTTP is replaced. The desktop window's updater is faked at the
 * seam the page already talks to — the server's `/api/desktop/update` routes, which relay the
 * shell's snapshot and its check / download / install commands.
 *
 * - The button appears only while the update has something to do or something moving, says where
 *   it stands, and opens a dialog whose one button is the next step.
 * - "Install and restart" in that dialog sends the shell's install command (the same one the App
 *   info dialog sends, so the shell's pre-install sweep still runs); a failed final check closes
 *   the dialog and drops the button.
 * - The desktop window never has its server look for a release: the app's own updater does that.
 * - On a server, a member who cannot run the update sees no button; an administrator does.
 * - After a newer version starts, each account is told once; a fresh account, the same version and
 *   a downgrade only record what ran.
 */
import { act, createElement as h, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesktopUpdateStatus, MeResponse } from "@prismshadow/penguin-server/api";
import { ADMIN_ME } from "./helpers/admin-settings";
import { apiError, json, stubFetch, type FetchRequest } from "./helpers/fetch";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { AppInfoDialog } from "../src/components/account/app-info-dialog";
import { UpdateDialog } from "../src/components/account/update-dialog";
import { UpdateNotice } from "../src/components/account/update-notice";
import { SidebarUpdate } from "../src/web-app/sidebar/update-button";
import {
  resetVersionInfoForTest,
  useReleaseCheck,
  useVersionInfo,
} from "../src/lib/use-version-info";
import { noteLocalShown, resetLocalShownForTest } from "../src/lib/local-first";
import * as actions from "../src/lib/use-update-flow";
import * as desktop from "../src/lib/use-desktop-update";
import { button, hasButton, mount, settle, unmountAll, waitFor } from "./helpers/dom";

const MEMBER_ME: MeResponse = { ...ADMIN_ME, user: { ...ADMIN_ME.user, isAdmin: false } };

/** The update button beside the account, found by the full sentence it carries as its name. */
const updateButton = (): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>('[data-slot="update-button"]');

/** The open dialog's title, or null when no dialog is open. */
const dialogTitle = (): string | null =>
  document.querySelector('[role="dialog"] h2')?.textContent ?? null;

async function render(tree: (m: Modules) => ReactNode, modules: Modules): Promise<void> {
  await mount(
    h(modules.LocaleProvider, null, h(modules.AuthProvider, null, tree(modules) as never)),
  );
  await settle();
}

type Modules = Awaited<ReturnType<typeof load>>;

async function load() {
  actions.resetUpdateFlowForTest();
  desktop.resetDesktopUpdateForTest();
  resetVersionInfoForTest();
  resetLocalShownForTest();
  localStorage.setItem("penguin.lang", "en");
  /** What the app layout's badge owner does on load: fetch the version and the release check. */
  function VersionOwner() {
    useVersionInfo(true);
    useReleaseCheck();
    return null;
  }
  return {
    AuthProvider,
    LocaleProvider,
    AppInfoDialog,
    UpdateDialog,
    UpdateNotice,
    SidebarUpdate,
    VersionOwner,
    noteLocalShown,
    actions,
    desktop,
  };
}

/** The sidebar's button with the two dialogs the app layout mounts beside it. */
const shell = (m: Modules) =>
  h("div", null, h(m.SidebarUpdate), h(m.AppInfoDialog), h(m.UpdateDialog), h(m.VersionOwner));

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the update button in the desktop window", () => {
  async function desktopFixture(initial: DesktopUpdateStatus) {
    let status = initial;
    const fetch = stubFetch((request) => {
      if (request.path === "/api/me") return json({ ...ADMIN_ME, sessionVia: "desktop" });
      if (request.path === "/api/desktop/update") return json({ status });
      if (request.path === "/api/desktop/update/install") return json({}, 202);
      if (request.path === "/api/desktop/update/download") {
        status = { ...status, state: "downloading", percent: 42, seq: (status.seq ?? 0) + 1 };
        return json({}, 202);
      }
      if (request.path === "/api/version") return json({ version: "0.2.16", buildDate: null });
      return apiError(404, "not_found");
    });
    const m = await load();
    await render(shell, m);
    await waitFor(() => updateButton() !== null);
    return {
      m,
      fetch,
      set: async (next: DesktopUpdateStatus) => {
        status = next;
        await act(async () => {
          m.desktop.refreshDesktopUpdate();
        });
        await settle();
      },
    };
  }

  it("asks to restart once a release is downloaded, and installs through the shell from its dialog", async () => {
    const f = await desktopFixture({
      appVersion: "0.2.16",
      state: "downloaded",
      version: "99.0.0",
      seq: 3,
    });
    expect(updateButton()!.textContent).toBe("Restart to update");
    expect(updateButton()!.getAttribute("aria-label")).toBe("Restart to update to v99.0.0");
    // Its words already say the state and its dialog names the version: no hover panel repeats them.
    expect(updateButton()!.hasAttribute("data-tooltip")).toBe(false);

    await act(async () => updateButton()!.click());
    expect(dialogTitle()).toBe("New version v99.0.0 is ready");
    expect(document.body.textContent).toContain(
      "The app closes while it updates and opens again when it is done.",
    );

    await act(async () => button("Install and restart").click());
    await settle();
    expect(f.fetch.requests.filter((r) => r.path === "/api/desktop/update/install")).toHaveLength(
      1,
    );
    expect(updateButton()!.textContent).toContain("Restarting…");

    // The shell's final check refuses the build: the restart wait ends, the dialog closes
    // itself and the button goes — the failure is the App info dialog's (and a toast's) to tell.
    await f.set({ appVersion: "0.2.16", state: "error", message: "verification failed", seq: 4 });
    expect(updateButton()).toBeNull();
    expect(dialogTitle()).toBeNull();
  });

  it("offers a release, downloads it only when asked, and shows the progress on the button", async () => {
    const f = await desktopFixture({
      appVersion: "0.2.16",
      state: "available",
      version: "99.0.0",
      seq: 1,
    });
    expect(updateButton()!.textContent).toBe("New version");
    expect(f.fetch.requests.some((r) => r.path === "/api/desktop/update/download")).toBe(false);

    await act(async () => updateButton()!.click());
    expect(dialogTitle()).toBe("New version v99.0.0 available");
    await act(async () => button("Download and update").click());
    await settle();
    expect(f.fetch.requests.filter((r) => r.path === "/api/desktop/update/download")).toHaveLength(
      1,
    );
    await f.set({
      appVersion: "0.2.16",
      state: "downloading",
      version: "99.0.0",
      percent: 42,
      seq: 2,
    });
    expect(updateButton()!.textContent).toContain("Downloading 42%");
    expect(dialogTitle()).toBe("Downloading v99.0.0…");
    expect(hasButton("Download and update")).toBe(false);
  });

  it("shows nothing while the app is up to date", async () => {
    stubFetch((request) => {
      if (request.path === "/api/me") return json({ ...ADMIN_ME, sessionVia: "desktop" });
      if (request.path === "/api/desktop/update") {
        return json({ status: { appVersion: "0.2.16", state: "up-to-date", seq: 1 } });
      }
      return apiError(404, "not_found");
    });
    const m = await load();
    await render(shell, m);
    await settle();
    expect(updateButton()).toBeNull();
  });
});

describe("the release check in the desktop window", () => {
  it("is left to the app: the server is never asked to look", async () => {
    const fetch = stubFetch((request) => {
      if (request.path === "/api/me") return json({ ...ADMIN_ME, sessionVia: "desktop" });
      if (request.path === "/api/version") return json({ version: "0.2.16", buildDate: null });
      if (request.path === "/api/desktop/update") return json({ status: null });
      return apiError(404, "not_found");
    });
    const m = await load();
    await render(shell, m);
    await act(async () => m.noteLocalShown());
    await settle();
    await settle();
    expect(fetch.requests.some((r) => r.path === "/api/desktop/update")).toBe(true);
    expect(fetch.requests.some((r) => r.path === "/api/version/update-check")).toBe(false);
  });
});

describe("the update button on a server", () => {
  async function serverFixture(me: MeResponse) {
    stubFetch((request) => {
      if (request.path === "/api/me") return json(me);
      if (request.path === "/api/version") return json({ version: "0.2.16", buildDate: null });
      if (request.path === "/api/version/update-check") {
        return json({
          currentVersion: "0.2.16",
          buildDate: null,
          latestVersion: "99.0.0",
          updateAvailable: true,
          releaseUrl: null,
          publishedAt: null,
          checkedAt: "2026-12-14T00:00:00.000Z",
        });
      }
      if (request.path === "/api/version/update") return json({ state: "idle" });
      return apiError(404, "not_found");
    });
    const m = await load();
    await render(shell, m);
    await act(async () => m.noteLocalShown());
    await settle();
    await settle();
  }

  it("offers the release to an administrator", async () => {
    await serverFixture(ADMIN_ME);
    await waitFor(() => updateButton() !== null);
    expect(updateButton()!.getAttribute("aria-label")).toBe("New version v99.0.0 available");
  });

  it("shows a member nothing: the update is not theirs to run", async () => {
    await serverFixture(MEMBER_ME);
    expect(updateButton()).toBeNull();
  });
});

describe("the notice after an update", () => {
  async function noticeFixture(stored: Record<string, unknown>, me: MeResponse = ADMIN_ME) {
    const fetch = stubFetch((request: FetchRequest) => {
      if (request.path === "/api/me") return json(me);
      if (request.path === "/api/version") return json({ version: "0.3.1", buildDate: null });
      if (request.path === "/api/desktop/update") {
        return json({ status: { appVersion: "0.4.0", state: "up-to-date", seq: 1 } });
      }
      if (request.path === "/api/me/prefs" && request.method === "GET") {
        return json({ prefs: stored });
      }
      if (request.path === "/api/me/prefs" && request.method === "PUT") {
        return json({ prefs: { ...stored, ...(request.body as object) } });
      }
      return apiError(404, "not_found");
    });
    const m = await load();
    await render(
      (mm) => h("div", null, h(mm.UpdateNotice), h(mm.AppInfoDialog), h(mm.VersionOwner)),
      m,
    );
    await settle();
    await settle();
    const writes = () =>
      fetch.requests
        .filter((r) => r.path === "/api/me/prefs" && r.method === "PUT")
        .map((r) => r.body as Record<string, unknown>)
        // The account's settings sync writes its own keys (the language); only the record counts.
        .filter((body) => "lastSeenVersion" in body);
    return { m, writes };
  }

  it("tells the account once that it now runs a newer version, and opens the release notes", async () => {
    const f = await noticeFixture({ lastSeenVersion: "0.3.0" });
    await waitFor(() => dialogTitle() !== null);
    expect(dialogTitle()).toBe("Updated to v0.3.1");
    // Recorded as it shows: closing the window now still counts as told.
    expect(f.writes()).toEqual([{ lastSeenVersion: "0.3.1" }]);

    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    await act(async () => button("See what's new").click());
    await settle();
    expect(dialogTitle()).toBe("About PenguinHarness");
    expect(scrolled).toHaveBeenCalled();
  });

  it("says nothing on a fresh account and only records the running version", async () => {
    const f = await noticeFixture({});
    await waitFor(() => f.writes().length > 0);
    expect(dialogTitle()).toBeNull();
    expect(f.writes()).toEqual([{ lastSeenVersion: "0.3.1" }]);
  });

  it("says and writes nothing when the version has not changed", async () => {
    const f = await noticeFixture({ lastSeenVersion: "0.3.1" });
    expect(dialogTitle()).toBeNull();
    expect(f.writes()).toEqual([]);
  });

  it("does not announce a downgrade, but records what ran", async () => {
    const f = await noticeFixture({ lastSeenVersion: "0.4.0" });
    await waitFor(() => f.writes().length > 0);
    expect(dialogTitle()).toBeNull();
    expect(f.writes()).toEqual([{ lastSeenVersion: "0.3.1" }]);
  });

  it("takes the desktop app's own version in its window", async () => {
    const f = await noticeFixture(
      { lastSeenVersion: "0.3.1" },
      { ...ADMIN_ME, sessionVia: "desktop" },
    );
    await act(async () => f.m.desktop.refreshDesktopUpdate());
    await waitFor(() => dialogTitle() !== null);
    expect(dialogTitle()).toBe("Updated to v0.4.0");
  });
});

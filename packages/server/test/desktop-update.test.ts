/**
 * The shell relay on the assembled server: the page-facing desktop routes and the host commands
 * ride the desktop link, which every server has and a desktop shell links to whoever started the
 * server (a fake shell here, linked as the desktop app links over `/api/desktop/link`).
 *
 * - The update and tray routes answer the desktop app's window alone: a browser's session, even
 *   the admin's, is 403 `desktop_shell_only` and reaches no shell; with no session the POSTs are
 *   401.
 * - With no shell linked the window reads no status and `linked: false` (the page says the app
 *   is not connected yet), and every relayed command is 503 `shell_unreachable`; the host offers
 *   no commands, so running one is 409 `command_unavailable` — it was never offered.
 * - Once a shell links, the window's commands reach it as frames, and what it pushes is what the
 *   window reads; its host commands are listed to an admin and run through it (a non-admin is
 *   refused).
 * - When the shell leaves, its pushes are forgotten and the relay answers 503 again; the host
 *   offers nothing any more.
 * - A second shell replaces the first: the first is closed with 4001 and hears nothing more, a
 *   frame still arriving from it changes nothing, and the second starts from nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  DesktopTrayStatusResponse,
  DesktopUpdateStatus,
  DesktopUpdateStatusResponse,
  ErrorBody,
  HostCommandsResponse,
} from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  desktopLoginCookie,
  linkDesktopShell,
  loginAdmin,
  provisionUser,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import type { FakeLinkSocket } from "./helpers/fake-link-socket.js";

const STATUS: DesktopUpdateStatus = {
  appVersion: "0.2.3",
  seq: 7,
  state: "downloaded",
  version: "0.3.0",
};
const INSTALL_CLI = { command: "install-cli", label: "Install it", labelZh: "装上它" };

const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as ErrorBody).error.code;

type Frame = Record<string, unknown>;
const framesOf = (shell: FakeLinkSocket, type: string): Frame[] =>
  (shell.sent as Frame[]).filter((frame) => frame.type === type);

let t: TestApp;
let window: ReturnType<typeof apiClient>;
let browser: ReturnType<typeof apiClient>;

beforeAll(async () => {
  t = await createTestApp();
  window = apiClient(t.app, desktopLoginCookie(t));
  browser = apiClient(t.app, (await loginAdmin(t.app)).cookie);
});
afterAll(async () => {
  await t.cleanup();
});

const updateLinked = async () =>
  ((await (await window.get("/api/desktop/update")).json()) as DesktopUpdateStatusResponse).linked;
const updateStatus = async () =>
  ((await (await window.get("/api/desktop/update")).json()) as DesktopUpdateStatusResponse).status;
const trayStatus = async () =>
  ((await (await window.get("/api/desktop/tray")).json()) as DesktopTrayStatusResponse).status;

/** Asserts the relay has no shell to reach: no status, every command 503, no host commands. */
async function expectNoShell(): Promise<void> {
  expect(await updateStatus()).toBeNull();
  expect(await updateLinked()).toBe(false);
  expect(await trayStatus()).toBeNull();
  for (const res of [
    await window.post("/api/desktop/update/check", {}),
    await window.put("/api/desktop/tray", { showTrayIcon: false }),
  ]) {
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("shell_unreachable");
  }
  expect(await (await browser.get("/api/command")).json()).toEqual({ commands: [], offers: [] });
  const run = await browser.post("/api/command/install-cli", {});
  expect(run.status).toBe(409);
  expect(await errorCode(run)).toBe("command_unavailable");
}

describe("the shell relay", () => {
  it("answers the desktop app's window alone, and needs a session at all", async () => {
    const shell = linkDesktopShell(t);
    try {
      for (const res of [
        await browser.get("/api/desktop/update"),
        await browser.post("/api/desktop/update/install", {}),
        await browser.get("/api/desktop/tray"),
        await browser.put("/api/desktop/tray", { showTrayIcon: false }),
      ]) {
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe("desktop_shell_only");
      }
      for (const action of ["check", "download", "install"]) {
        const res = await t.app.request(`/api/desktop/update/${action}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        expect(res.status, action).toBe(401);
      }
      // Install replaces the running app: nothing of the above may have reached the shell.
      expect(shell.sent).toEqual([]);
    } finally {
      shell.leave();
    }
  });

  it("has no shell to reach before one links", async () => {
    await expectNoShell();
  });

  it("carries the window's commands to a linked shell and serves what the shell pushes", async () => {
    const shell = linkDesktopShell(t);
    try {
      expect(await updateLinked()).toBe(true);
      expect((await window.post("/api/desktop/update/check", {})).status).toBe(202);
      expect(framesOf(shell, "desktop-updater-command")).toEqual([
        { type: "desktop-updater-command", action: "check" },
      ]);
      expect((await window.put("/api/desktop/tray", { showTrayIcon: false })).status).toBe(202);
      expect(framesOf(shell, "desktop-tray-command")).toEqual([
        { type: "desktop-tray-command", showTrayIcon: false },
      ]);

      shell.emit({ type: "desktop-updater-status", status: STATUS });
      shell.emit({ type: "desktop-tray-status", status: { showTrayIcon: false, locale: "zh" } });
      expect(await updateStatus()).toEqual(STATUS);
      expect(await trayStatus()).toEqual({ showTrayIcon: false, locale: "zh" });

      // The host commands: offered by the shell, listed to an admin, run through the shell.
      shell.emit({ type: "host-commands", commands: [INSTALL_CLI] });
      expect(await (await browser.get("/api/command")).json()).toMatchObject({
        offers: [INSTALL_CLI],
      } satisfies Partial<HostCommandsResponse>);
      expect((await browser.post("/api/command/install-cli", {})).status).toBe(202);
      expect(framesOf(shell, "host-command")).toEqual([
        { type: "host-command", command: "install-cli" },
      ]);
      const { cookie } = await provisionUser(t.app, "bob");
      expect((await apiClient(t.app, cookie).get("/api/command")).status).toBe(403);
    } finally {
      shell.leave();
    }
  });

  it("forgets a departed shell's pushes and refuses again once it leaves", async () => {
    const shell = linkDesktopShell(t);
    shell.emit({ type: "desktop-updater-status", status: STATUS });
    shell.emit({ type: "desktop-tray-status", status: { showTrayIcon: true, locale: "en" } });
    shell.emit({ type: "host-commands", commands: [INSTALL_CLI] });
    expect(await updateStatus()).toEqual(STATUS);

    shell.leave();
    await expectNoShell();
    expect(framesOf(shell, "desktop-updater-command")).toEqual([]);
  });

  it("lets a second shell replace the first, which hears nothing more", async () => {
    const first = linkDesktopShell(t);
    first.emit({ type: "desktop-updater-status", status: STATUS });
    const second = linkDesktopShell(t);
    try {
      expect(first.closedWith).toBe(4001);
      // The second starts from nothing: the first one's push is not its state.
      expect(await updateStatus()).toBeNull();
      // A frame still in flight from the replaced shell changes nothing.
      first.emit({ type: "desktop-updater-status", status: { ...STATUS, seq: 8 } });
      expect(await updateStatus()).toBeNull();

      expect((await window.post("/api/desktop/update/check", {})).status).toBe(202);
      expect(framesOf(second, "desktop-updater-command")).toEqual([
        { type: "desktop-updater-command", action: "check" },
      ]);
      expect(framesOf(first, "desktop-updater-command")).toEqual([]);
      second.emit({ type: "desktop-updater-status", status: { ...STATUS, seq: 9 } });
      expect(await updateStatus()).toEqual({ ...STATUS, seq: 9 });
    } finally {
      second.leave();
    }
  });
});

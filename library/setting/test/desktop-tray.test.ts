/**
 * The tray-icon preference relay: the /api/desktop/tray routes (the shell window's sessions
 * only) and the shell port they ride — the route group this package owns, mounted standalone
 * over a real DesktopService.
 *
 * - The tray state reads as null before the shell's first push, then as what it pushed.
 * - A PUT forwards the switch to the shell and answers 202; a field it cannot read, or a
 *   request that asks for nothing, is refused and reaches no shell.
 * - A browser's password session against the same server gets 403 (its holder may be on
 *   another machine, and must not reach into the chrome of a window it is not looking at); while
 *   no shell is linked the PUT answers 503 and reaches no shell, and the shell's last push is
 *   forgotten when it unlinks.
 * - Only a well-formed tray frame is read, defaulting a missing or unknown language to English;
 *   the updater's frames on the same port are not tray frames.
 * - Tray pushes and tray commands share one port with the updater's, neither disturbing the other.
 *
 * The assembly cases (the route behind the session gate, the real link) stay with the server
 * suite (packages/server/test/desktop.test.ts).
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { DesktopService } from "../src/desktop-service.js";
import { desktopTrayRoutes } from "../src/desktop-routes.js";
import { parseTrayStatusMessage, wireShellUpdatePort } from "../src/desktop-update-port.js";
import type { DesktopTrayPatch, DesktopTrayStatusResponse } from "../src/types.js";
import { FakePort } from "./helpers/fake-shell-port.js";
import { asUser, userRow } from "./helpers.js";

const put = (body: string) => ({
  method: "PUT",
  headers: { "content-type": "application/json" },
  body,
});

/** The tray routes over a real service with a shell linked: one app for the shell's own window, one for a password session. */
function mount() {
  const desktop = new DesktopService();
  desktop.setLinked(true);
  const shell = new Hono();
  shell.onError(handleError);
  shell.use("*", asUser(userRow("admin", true), "desktop"));
  shell.route("/api/desktop/tray", desktopTrayRoutes({ desktop }));
  const password = new Hono();
  password.onError(handleError);
  password.use("*", asUser(userRow("admin", true), "password"));
  password.route("/api/desktop/tray", desktopTrayRoutes({ desktop }));
  return { desktop, shell, password };
}

describe("GET /api/desktop/tray", () => {
  it("serves null before the shell's first push, then the stored state", async () => {
    const { desktop, shell } = mount();
    const before = await shell.request("/api/desktop/tray");
    expect(before.status).toBe(200);
    expect((await before.json()) as DesktopTrayStatusResponse).toEqual({ status: null });

    desktop.setTrayStatus({ showTrayIcon: false, locale: "en" });
    const after = await shell.request("/api/desktop/tray");
    expect((await after.json()) as DesktopTrayStatusResponse).toEqual({
      status: { showTrayIcon: false, locale: "en" },
    });
  });

  it("answers 403 desktop_shell_only to a password-established session", async () => {
    const { password } = mount();
    const res = await password.request("/api/desktop/tray");
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "desktop_shell_only",
    );
  });

  it("forgets the shell's last push once the shell unlinks", async () => {
    const { desktop, shell } = mount();
    desktop.setTrayStatus({ showTrayIcon: false, locale: "zh" });
    desktop.setLinked(false);
    const res = await shell.request("/api/desktop/tray");
    expect((await res.json()) as DesktopTrayStatusResponse).toEqual({ status: null });
  });
});

describe("PUT /api/desktop/tray", () => {
  it("forwards the switch to the registered shell sender and answers 202", async () => {
    const { desktop, shell } = mount();
    const sent: DesktopTrayPatch[] = [];
    desktop.onTrayCommand((patch) => sent.push(patch));

    const off = await shell.request("/api/desktop/tray", put('{"showTrayIcon":false}'));
    expect(off.status).toBe(202);
    const on = await shell.request("/api/desktop/tray", put('{"showTrayIcon":true}'));
    expect(on.status).toBe(202);
    expect(sent).toEqual([{ showTrayIcon: false }, { showTrayIcon: true }]);
  });

  it("refuses a field it cannot read, and a request that asks for nothing", async () => {
    const { desktop, shell } = mount();
    const sent: DesktopTrayPatch[] = [];
    desktop.onTrayCommand((patch) => sent.push(patch));
    const cases: Array<[string, string]> = [
      ['{"showTrayIcon":"off"}', "invalid_show_tray_icon"],
      ['{"showTrayIcon":0}', "invalid_show_tray_icon"],
      ['{"locale":"fr"}', "invalid_locale"],
      ['{"locale":true}', "invalid_locale"],
      // Nothing to do is a caller bug, not a no-op worth waking the shell for. An
      // unparseable body lands here too: it asks for nothing this route understands.
      ["{}", "empty_tray_patch"],
      ["not json", "empty_tray_patch"],
    ];
    for (const [body, code] of cases) {
      const res = await shell.request("/api/desktop/tray", put(body));
      expect(res.status, body).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code, body).toBe(code);
    }
    expect(sent).toEqual([]);
  });

  it("refuses a password session, and answers 503 while no shell is linked", async () => {
    const { desktop, shell, password } = mount();
    const sent: DesktopTrayPatch[] = [];
    desktop.onTrayCommand((patch) => sent.push(patch));
    const forbidden = await password.request("/api/desktop/tray", put('{"showTrayIcon":false}'));
    expect(forbidden.status).toBe(403);

    desktop.setLinked(false);
    const unreachable = await shell.request("/api/desktop/tray", put('{"showTrayIcon":false}'));
    expect(unreachable.status).toBe(503);
    expect(((await unreachable.json()) as { error: { code: string } }).error.code).toBe(
      "shell_unreachable",
    );
    expect(sent).toEqual([]);
  });
});

describe("the tray half of the shell port", () => {
  it("parses only well-formed tray status frames", () => {
    expect(
      parseTrayStatusMessage({
        type: "desktop-tray-status",
        status: { showTrayIcon: true, locale: "zh" },
      }),
    ).toEqual({ showTrayIcon: true, locale: "zh" });
    // A shell older than this server pushes no language. Reading it as English keeps the
    // icon switch working across that pairing rather than dropping the whole push.
    expect(
      parseTrayStatusMessage({ type: "desktop-tray-status", status: { showTrayIcon: true } }),
    ).toEqual({ showTrayIcon: true, locale: "en" });
    expect(
      parseTrayStatusMessage({
        type: "desktop-tray-status",
        status: { showTrayIcon: true, locale: "fr" },
      }),
    ).toEqual({ showTrayIcon: true, locale: "en" });
    for (const data of [
      null,
      "status",
      {},
      { type: "desktop-tray-status" },
      { type: "desktop-tray-status", status: null },
      { type: "desktop-tray-status", status: {} },
      { type: "desktop-tray-status", status: { showTrayIcon: "yes" } },
      // The updater's frames ride the same port and must not be read as tray ones.
      { type: "desktop-updater-status", status: { appVersion: "1", state: "idle" } },
    ]) {
      expect(parseTrayStatusMessage(data)).toBeNull();
    }
  });

  it("stores tray pushes and posts tray commands beside the updater's, on one port", () => {
    const desktop = new DesktopService();
    const port = new FakePort();
    wireShellUpdatePort(desktop, port);
    desktop.setLinked(true);

    port.emit({ type: "desktop-tray-status", status: { showTrayIcon: false, locale: "zh" } });
    expect(desktop.getTrayStatus()).toEqual({ showTrayIcon: false, locale: "zh" });
    // An updater frame on the same port leaves the tray state alone, and vice versa.
    port.emit({ type: "desktop-updater-status", status: { appVersion: "1", state: "idle" } });
    expect(desktop.getTrayStatus()).toEqual({ showTrayIcon: false, locale: "zh" });
    expect(desktop.getUpdateStatus()).toEqual({ appVersion: "1", state: "idle" });

    expect(desktop.requestTrayCommand({ showTrayIcon: true })).toBe(true);
    expect(port.sent).toEqual([{ type: "desktop-tray-command", showTrayIcon: true }]);
  });
});

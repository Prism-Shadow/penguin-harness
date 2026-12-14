/**
 * The Workspace picker's macOS folder access, server side. POST /api/projects/:p/dirs/access
 * relays a refused folder to the linked desktop shell, whose main process reads it in the app's
 * own name, and answers what that read came to. POST /api/desktop/privacy-settings has the shell
 * open a Privacy & Security pane, under the same gate as the other page-facing desktop routes.
 *
 * - The shell reads the folder and the route answers what the read came to (granted or not,
 *   packaged or not), each request carrying its own id; the errno stays in the shell's log.
 * - A path that is not absolute is refused before the shell is asked.
 * - Anything but the desktop app's own window is refused, even the same admin signed in with the
 *   password, and the shell is not asked.
 * - With no shell linked (never, or no longer) the route answers 503; with a shell that does not
 *   answer in time, 504.
 * - The Project stays the authorization anchor: a Project the caller cannot reach is a 404.
 * - The privacy pane is relayed to the shell and answered 202; an unknown pane is refused;
 *   only the shell's own window may ask; with no shell linked it is 503.
 * - The port pairs each reply with the request it answers, reads only well-formed replies, and
 *   drops a reply that arrives after its request gave up.
 *
 * The route cases link a fake shell to the app as the desktop app links over
 * `/api/desktop/link`, so the frames themselves are exercised, not just the service's seam.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  DesktopFolderAccessResult,
  DesktopPrivacyPane,
  DirAccessResponse,
  ErrorBody,
} from "../src/api/types.js";
import { DesktopService } from "@prismshadow/penguin-library-setting/desktop-service";
import {
  FOLDER_ACCESS_TIMEOUT_MS,
  parseFolderAccessResultMessage,
  wireShellUpdatePort,
} from "@prismshadow/penguin-library-setting/desktop-update-port";
import { FakePort } from "./helpers/fake-shell-port.js";
import type { FakeLinkSocket } from "./helpers/fake-link-socket.js";
import {
  apiClient,
  createTestApp,
  desktopLoginCookie,
  linkDesktopShell,
  loginAdmin,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

const DOWNLOADS = "/Users/me/Downloads";
const ACCESS = "/api/projects/default_project/dirs/access";
const SETTINGS = "/api/desktop/privacy-settings";

type Frame = Record<string, unknown>;

/**
 * Links a shell to `t` that answers every folder-access request, a tick later, the way `answer`
 * says (null: never); every frame the server sends it is kept in `sent`.
 */
function linkShell(
  t: TestApp,
  answer: ((path: string) => DesktopFolderAccessResult) | null,
): FakeLinkSocket {
  const shell = linkDesktopShell(t);
  shell.onSend = (message) => {
    const frame = message as Frame;
    if (frame.type !== "desktop-folder-access" || answer === null) return;
    // A tick later, as a real reply crosses the socket: the request is registered after it posts.
    setTimeout(() =>
      shell.emit({
        type: "desktop-folder-access-result",
        id: frame.id,
        ...answer(String(frame.path)),
      }),
    );
  };
  return shell;
}

/** The frames of one type the shell received. */
const framesOf = (shell: FakeLinkSocket, type: string): Frame[] =>
  (shell.sent as Frame[]).filter((frame) => frame.type === type);

const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as ErrorBody).error.code;

/** An app with the shell window's own session, shared by a describe. */
function desktopApp() {
  const state = {} as { t: TestApp; api: ReturnType<typeof apiClient>; cookie: string };
  beforeAll(async () => {
    state.t = await createTestApp();
    state.cookie = desktopLoginCookie(state.t);
    state.api = apiClient(state.t.app, state.cookie);
  });
  afterAll(async () => {
    await state.t.cleanup();
  });
  return state;
}

describe("POST /api/projects/:projectId/dirs/access", () => {
  const app = desktopApp();

  it("has the shell read the folder and answers what the read came to", async () => {
    let granted = false;
    const shell = linkShell(app.t, () => ({
      granted,
      ...(granted ? {} : { code: "EPERM" }),
      packaged: true,
    }));

    const refused = await app.api.post(ACCESS, { path: DOWNLOADS });
    expect(refused.status).toBe(200);
    // The errno stays in the shell's log: the page acts on the two booleans alone.
    expect((await refused.json()) as DirAccessResponse).toEqual({ granted: false, packaged: true });
    expect(framesOf(shell, "desktop-folder-access")).toEqual([
      { type: "desktop-folder-access", id: expect.any(String), path: DOWNLOADS },
    ]);

    granted = true;
    const allowed = await app.api.post(ACCESS, { path: DOWNLOADS });
    expect((await allowed.json()) as DirAccessResponse).toEqual({ granted: true, packaged: true });
    // Every request carries its own id, so a reply can only settle the one it answers.
    const ids = framesOf(shell, "desktop-folder-access").map((frame) => frame.id);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("reports an unpackaged app, whose reads macOS charges to the terminal", async () => {
    linkShell(app.t, () => ({ granted: false, code: "EPERM", packaged: false }));
    const res = await app.api.post(ACCESS, { path: DOWNLOADS });
    expect((await res.json()) as DirAccessResponse).toEqual({ granted: false, packaged: false });
  });

  it("refuses a path that is not absolute before asking the shell", async () => {
    const shell = linkShell(app.t, () => ({ granted: true, packaged: true }));
    for (const body of ['{"path":"Downloads"}', '{"path":""}', '{"path":7}', "{}", "not json"]) {
      const res = await app.t.app.request(ACCESS, {
        method: "POST",
        headers: { cookie: app.cookie, "content-type": "application/json" },
        body,
      });
      expect(res.status, body).toBe(400);
      expect(await errorCode(res), body).toBe("dir_not_absolute");
    }
    expect(framesOf(shell, "desktop-folder-access")).toEqual([]);
  });

  it("is refused to anything but the desktop app's own window", async () => {
    const shell = linkShell(app.t, () => ({ granted: true, packaged: true }));
    // A browser tab signed in with the password on the same server: the same admin, and still
    // not the window the shell is drawing.
    const admin = apiClient(app.t.app, (await loginAdmin(app.t.app)).cookie);
    const res = await admin.post(ACCESS, { path: DOWNLOADS });
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe("desktop_shell_only");
    expect(framesOf(shell, "desktop-folder-access")).toEqual([]);
  });

  it("answers 503 shell_unreachable with no shell linked, never or no longer", async () => {
    const fresh = await createTestApp();
    try {
      const api = apiClient(fresh.app, desktopLoginCookie(fresh));
      const never = await api.post(ACCESS, { path: DOWNLOADS });
      expect(never.status).toBe(503);
      expect(await errorCode(never)).toBe("shell_unreachable");

      linkShell(fresh, () => ({ granted: true, packaged: true })).leave();
      const gone = await api.post(ACCESS, { path: DOWNLOADS });
      expect(gone.status).toBe(503);
      expect(await errorCode(gone)).toBe("shell_unreachable");
    } finally {
      await fresh.cleanup();
    }
  });

  it("answers 504 timeout when the shell does not answer in time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const shell = linkShell(app.t, null);
      const asked = new Promise<void>((resolve) => {
        shell.onSend = (frame) => {
          if ((frame as Frame).type === "desktop-folder-access") resolve();
        };
      });
      const pending = app.api.post(ACCESS, { path: DOWNLOADS });
      await asked;
      vi.advanceTimersByTime(FOLDER_ACCESS_TIMEOUT_MS);
      const res = await pending;
      expect(res.status).toBe(504);
      expect(await errorCode(res)).toBe("timeout");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the Project as the authorization anchor", async () => {
    const shell = linkShell(app.t, () => ({ granted: true, packaged: true }));
    const res = await app.api.post("/api/projects/nobody_s_project/dirs/access", {
      path: DOWNLOADS,
    });
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("project_not_found");
    expect(framesOf(shell, "desktop-folder-access")).toEqual([]);
  });
});

describe("POST /api/desktop/privacy-settings", () => {
  const app = desktopApp();

  it("relays the pane to the shell and answers 202", async () => {
    const shell = linkShell(app.t, null);
    for (const pane of ["files", "fullDisk"] satisfies DesktopPrivacyPane[]) {
      const res = await app.api.post(SETTINGS, { pane });
      expect(res.status, pane).toBe(202);
    }
    expect(framesOf(shell, "desktop-open-privacy-settings")).toEqual([
      { type: "desktop-open-privacy-settings", pane: "files" },
      { type: "desktop-open-privacy-settings", pane: "fullDisk" },
    ]);
  });

  it("refuses a pane it does not know", async () => {
    const shell = linkShell(app.t, null);
    for (const body of ['{"pane":"camera"}', '{"pane":true}', "{}", "not json"]) {
      const res = await app.t.app.request(SETTINGS, {
        method: "POST",
        headers: { cookie: app.cookie, "content-type": "application/json" },
        body,
      });
      expect(res.status, body).toBe(400);
      expect(await errorCode(res), body).toBe("invalid_privacy_pane");
    }
    expect(framesOf(shell, "desktop-open-privacy-settings")).toEqual([]);
  });

  it("answers only the shell's own window, like the other desktop routes", async () => {
    const shell = linkShell(app.t, null);
    // A password session against the same server may be on another machine: System Settings
    // springing open on this one means nothing there.
    const admin = apiClient(app.t.app, (await loginAdmin(app.t.app)).cookie);
    const forbidden = await admin.post(SETTINGS, { pane: "files" });
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("desktop_shell_only");
    const anonymous = await app.t.app.request(SETTINGS, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"pane":"files"}',
    });
    expect(anonymous.status).toBe(401);
    expect(framesOf(shell, "desktop-open-privacy-settings")).toEqual([]);
  });

  it("answers 503 once the shell has unlinked", async () => {
    linkShell(app.t, null).leave();
    const res = await app.api.post(SETTINGS, { pane: "files" });
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("shell_unreachable");
  });
});

describe("the folder-access half of the shell port", () => {
  const reply = (fields: Record<string, unknown>) => ({
    type: "desktop-folder-access-result",
    ...fields,
  });

  it("parses only well-formed replies", () => {
    expect(
      parseFolderAccessResultMessage(
        reply({ id: "a", granted: false, code: "EPERM", packaged: true }),
      ),
    ).toEqual(reply({ id: "a", granted: false, code: "EPERM", packaged: true }));
    // A code that is not a string is left out rather than failing the whole reply.
    expect(
      parseFolderAccessResultMessage(reply({ id: "a", granted: true, code: 1, packaged: false })),
    ).toEqual(reply({ id: "a", granted: true, packaged: false }));
    for (const data of [
      null,
      {},
      reply({ granted: true, packaged: true }),
      reply({ id: "a", packaged: true }),
      reply({ id: "a", granted: "yes", packaged: true }),
      reply({ id: "a", granted: true }),
      // The request's own shape, and the other frames on the same port, are not replies.
      { type: "desktop-folder-access", id: "a", path: DOWNLOADS },
      { type: "desktop-tray-status", status: { showTrayIcon: true, locale: "en" } },
    ]) {
      expect(parseFolderAccessResultMessage(data)).toBeNull();
    }
  });

  it("settles a request only with the reply carrying its id", async () => {
    const desktop = new DesktopService();
    const port = new FakePort();
    wireShellUpdatePort(desktop, port);
    desktop.setLinked(true);
    const pending = desktop.requestFolderAccess(DOWNLOADS);
    expect(pending).not.toBeNull();
    const id = (port.sent[0] as { id: string }).id;
    let settled = false;
    void pending!.then(() => {
      settled = true;
    });
    port.emit(reply({ id: `${id}-other`, granted: true, packaged: true }));
    await Promise.resolve();
    expect(settled).toBe(false);
    port.emit(reply({ id, granted: false, code: "EPERM", packaged: true }));
    await expect(pending).resolves.toEqual({ granted: false, code: "EPERM", packaged: true });
  });

  it("gives up after the timeout, and drops the reply that comes later", async () => {
    vi.useFakeTimers();
    try {
      const desktop = new DesktopService();
      const port = new FakePort();
      wireShellUpdatePort(desktop, port);
      desktop.setLinked(true);
      const pending = desktop.requestFolderAccess(DOWNLOADS)!;
      vi.advanceTimersByTime(FOLDER_ACCESS_TIMEOUT_MS - 1);
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);
      vi.advanceTimersByTime(1);
      await expect(pending).resolves.toBeNull();
      // Nobody waits for it any more: the late reply is dropped without a trace.
      const { id } = port.sent[0] as { id: string };
      expect(() => port.emit(reply({ id, granted: true, packaged: true }))).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});

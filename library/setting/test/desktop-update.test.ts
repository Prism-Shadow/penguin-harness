/**
 * The client-update relay (/api/desktop/update, the shell window's sessions only), the host
 * commands under /api/command, and the shell port they all ride — the route groups this
 * package owns, mounted standalone over a real DesktopService.
 *
 * - The update status reads as null before the shell's first push, then as the pushed snapshot.
 * - check / download / install are forwarded to the shell and answered 202.
 * - The automatic-check switch travels to the shell and the shell's answer is what the page reads
 *   next; anything but a boolean, another session, or no linked shell is refused and sends nothing.
 * - A browser's password session against the same server gets 403, and nothing reaches the
 *   shell (install replaces the running app, so its gate is pinned every way); while no shell is
 *   linked a command answers 503 even with the relay wired, and nothing is sent; a layer with no
 *   desktop service reads no status and answers 503 too.
 * - /api/command lists what the host offers and forwards a run, for any admin session; whatever
 *   the host offers is forwarded, words included, and an id it did not offer answers 409; a
 *   non-admin session is refused.
 * - Only a well-formed updater frame is read; a wired port stores pushed frames, ignores
 *   garbage, and carries commands out while a shell is linked; the process's published desktop
 *   link is the shell port, and a plain Node process with none has no shell port to wire.
 *
 * The assembly cases (the routes behind the session gate, the real link) stay with the server
 * suite (packages/server/test/desktop.test.ts).
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { CommandError, CommandRegistry } from "@prismshadow/penguin-core/commands";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { DesktopService } from "../src/desktop-service.js";
import { desktopUpdateRoutes } from "../src/desktop-routes.js";
import { commandRoutes } from "../src/command-routes.js";
import {
  parseUpdaterStatusMessage,
  shellPortOf,
  wireShellUpdatePort,
} from "../src/desktop-update-port.js";
import { DesktopLink, publishDesktopLink } from "../src/desktop-link.js";
import type {
  DesktopUpdateStatus,
  DesktopUpdateStatusResponse,
  HostCommandsResponse,
} from "../src/types.js";
import { FakePort } from "./helpers/fake-shell-port.js";
import { asUser, userRow } from "./helpers.js";

const STATUS: DesktopUpdateStatus = {
  appVersion: "0.2.3",
  seq: 7,
  state: "downloaded",
  version: "0.3.0",
};

/**
 * The relay over a real service with a shell linked. `shell` is the desktop's own window;
 * `password` a browser signed into the same server; `admin` any admin session (host commands are
 * not the window's alone); `plain` the desktop's window on a layer with no desktop service.
 */
function mount() {
  const desktop = new DesktopService();
  desktop.setLinked(true);
  const make = (via: "desktop" | "password") => {
    const app = new Hono();
    app.onError(handleError);
    app.use("*", asUser(userRow("admin", true), via));
    app.route("/api/desktop/update", desktopUpdateRoutes({ desktop }));
    return app;
  };
  const shell = make("desktop");
  const password = make("password");
  const admin = new Hono();
  admin.onError(handleError);
  admin.use("*", asUser(userRow("admin", true), "password"));
  admin.route("/api/command", commandRoutes({ shell: () => shellFrames }));
  const member = new Hono();
  member.onError(handleError);
  member.use("*", asUser(userRow("norm", false), "password"));
  member.route("/api/command", commandRoutes({ shell: () => shellFrames }));
  const plain = new Hono();
  plain.onError(handleError);
  plain.use("*", asUser(userRow("admin", true), "desktop"));
  plain.route("/api/desktop/update", desktopUpdateRoutes({ desktop: null }));
  // The host's port as the platform holds it: the frames the route reads, the post it uses.
  const shellFrames = {
    hostCommands: null as unknown,
    post: null as ((frame: unknown) => void) | null,
  };
  return { desktop, shell, password, admin, member, plain, shellFrames };
}

describe("GET /api/desktop/update", () => {
  it("serves null before the shell's first push, then the stored snapshot", async () => {
    const { desktop, shell } = mount();
    const before = await shell.request("/api/desktop/update");
    expect(before.status).toBe(200);
    expect((await before.json()) as DesktopUpdateStatusResponse).toEqual({
      status: null,
      linked: true,
    });

    desktop.setUpdateStatus(STATUS);
    const after = await shell.request("/api/desktop/update");
    expect((await after.json()) as DesktopUpdateStatusResponse).toEqual({
      status: STATUS,
      linked: true,
    });
  });

  it("says no desktop app is linked once the shell unlinks", async () => {
    const { desktop, shell } = mount();
    desktop.setLinked(false);
    const res = await shell.request("/api/desktop/update");
    expect((await res.json()) as DesktopUpdateStatusResponse).toEqual({
      status: null,
      linked: false,
    });
  });

  it("answers 403 desktop_shell_only to a password-established session", async () => {
    const { password } = mount();
    const res = await password.request("/api/desktop/update");
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "desktop_shell_only",
    );
  });

  it("reads no status, and relays nothing, on a layer with no desktop service", async () => {
    const { plain } = mount();
    const res = await plain.request("/api/desktop/update");
    expect(res.status).toBe(200);
    expect((await res.json()) as DesktopUpdateStatusResponse).toEqual({
      status: null,
      linked: false,
    });
    const check = await plain.request("/api/desktop/update/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(check.status).toBe(503);
    expect(((await check.json()) as { error: { code: string } }).error.code).toBe(
      "shell_unreachable",
    );
  });
});

describe("PUT /api/desktop/update/auto-check", () => {
  const put = (body: string) => ({
    method: "PUT",
    headers: { "content-type": "application/json" },
    body,
  });

  it("carries the switch to the shell, whose next push says where it stands", async () => {
    const { desktop, shell } = mount();
    const port = new FakePort();
    wireShellUpdatePort(desktop, port);
    const res = await shell.request("/api/desktop/update/auto-check", put('{"enabled":false}'));
    expect(res.status).toBe(202);
    expect(port.sent).toEqual([{ type: "desktop-update-auto-check", enabled: false }]);

    port.emit({ type: "desktop-updater-status", status: { ...STATUS, autoCheck: "off" } });
    const read = await shell.request("/api/desktop/update");
    expect(((await read.json()) as DesktopUpdateStatusResponse).status?.autoCheck).toBe("off");
  });

  it("refuses what is not a switch position, another session and an unlinked shell", async () => {
    const { desktop, shell, password } = mount();
    const port = new FakePort();
    wireShellUpdatePort(desktop, port);
    for (const body of ["{}", '{"enabled":"off"}', "not json"]) {
      const res = await shell.request("/api/desktop/update/auto-check", put(body));
      expect(res.status, body).toBe(400);
    }
    const on = put('{"enabled":true}');
    expect((await password.request("/api/desktop/update/auto-check", on)).status).toBe(403);
    desktop.setLinked(false);
    expect((await shell.request("/api/desktop/update/auto-check", on)).status).toBe(503);
    expect(port.sent).toEqual([]);
  });
});

describe("POST /api/desktop/update/{check,download,install}", () => {
  it("forwards to the registered shell sender and answers 202", async () => {
    const { desktop, shell } = mount();
    const actions: string[] = [];
    desktop.onUpdateCommand((action) => actions.push(action));

    for (const action of ["check", "download", "install"]) {
      const res = await shell.request(`/api/desktop/update/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(res.status, action).toBe(202);
    }
    expect(actions).toEqual(["check", "download", "install"]);
  });

  it("refuses a password session with the shell-only gate, and nothing reaches the shell", async () => {
    const { desktop, password } = mount();
    let commanded = 0;
    desktop.onUpdateCommand(() => {
      commanded += 1;
    });
    for (const path of [
      "/api/desktop/update/check",
      "/api/desktop/update/download",
      "/api/desktop/update/install",
    ]) {
      const viaPassword = await password.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(viaPassword.status).toBe(403);
      expect(((await viaPassword.json()) as { error: { code: string } }).error.code).toBe(
        "desktop_shell_only",
      );
    }
    // Nothing reached the shell on any of those three attempts.
    expect(commanded).toBe(0);
  });

  it("answers 503 shell_unreachable while no shell is linked, and sends nothing", async () => {
    const { desktop, shell } = mount();
    const port = new FakePort();
    wireShellUpdatePort(desktop, port);
    desktop.setLinked(false);
    const res = await shell.request("/api/desktop/update/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "shell_unreachable",
    );
    expect(port.sent).toEqual([]);
  });
});

describe("/api/command", () => {
  it("lists what the host offers and forwards a run", async () => {
    const { admin, shellFrames } = mount();
    const installCli = { command: "install-cli", label: "Install it", labelZh: "装上它" };
    // A command this build has no words for: offered, listed, runnable.
    const revealLogs = { command: "reveal-logs", label: "Reveal logs", labelZh: "打开日志" };
    // A command this build HAS words for that the legacy page does not: offered, runnable,
    // but kept out of the legacy field — the old page's own table would throw on a miss.
    const openDevtools = { command: "open-devtools", label: "DevTools", labelZh: "开发者工具" };
    // The host's own frame, put where the host would put it: the platform reads THAT,
    // never a list the runtime parsed for it.
    shellFrames.hostCommands = {
      type: "host-commands",
      commands: [installCli, revealLogs, openDevtools],
    };
    const ran: unknown[] = [];
    shellFrames.post = (frame) => ran.push(frame);
    const listed = await admin.request("/api/command");
    expect(await listed.json()).toMatchObject({
      // The legacy field stays pinned to `LEGACY_HOST_COMMANDS`, not this build's
      // vocabulary — a page older than `offers` looks every id up in a table of its own
      // and a miss there blanks it.
      commands: ["install-cli"],
      offers: [installCli, revealLogs, openDevtools],
    } satisfies Partial<HostCommandsResponse>);
    const run = await admin.request("/api/command/install-cli", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(run.status).toBe(202);
    expect(ran).toEqual([{ type: "host-command", command: "install-cli" }]);
    // Known but not offered here, and not a command at all.
    const notOffered = await admin.request("/api/command/check-updates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(notOffered.status).toBe(409);
    const unknown = await admin.request("/api/command/format-disk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(unknown.status).toBe(409);
    // An id this build never heard of, but the host did offer: forwarded, not judged.
    const newer = await admin.request("/api/command/reveal-logs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(newer.status).toBe(202);
    expect(ran).toEqual([
      { type: "host-command", command: "install-cli" },
      { type: "host-command", command: "reveal-logs" },
    ]);
  });

  it("carries a host's suggestion with its command, and drops one with no words", async () => {
    const { admin, shellFrames } = mount();
    const notice = { text: "Needs permission.", textZh: "需要授权。" };
    shellFrames.hostCommands = {
      type: "host-commands",
      commands: [
        { command: "install-cli", label: "Install it", labelZh: "装上它", notice },
        { command: "check-updates", label: "Check", labelZh: "检查", notice: { text: 7 } },
        {
          command: "reveal-logs",
          label: "Logs",
          labelZh: "日志",
          notice: { text: "Only English" },
        },
      ],
    };
    const listed = (await (await admin.request("/api/command")).json()) as HostCommandsResponse;
    expect(listed.offers).toEqual([
      { command: "install-cli", label: "Install it", labelZh: "装上它", notice },
      { command: "check-updates", label: "Check", labelZh: "检查" },
      // One language only: shown in it either way, as a label would be.
      {
        command: "reveal-logs",
        label: "Logs",
        labelZh: "日志",
        notice: { text: "Only English", textZh: "Only English" },
      },
    ]);
  });

  it("offers nothing while the host has sent no frame, and a non-admin is refused", async () => {
    const { admin, member, shellFrames } = mount();
    shellFrames.post = null;
    const listed = await admin.request("/api/command");
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ commands: [], offers: [] });
    // An admin's alone: a command acts on the machine the server runs on.
    expect((await member.request("/api/command")).status).toBe(403);
  });

  it("merges server-contributed palette commands into offers and executes them with structured outcomes", async () => {
    const commands = new CommandRegistry();
    commands.register<{ name: string }, { greeting: string }>("server.greet", {
      descriptor: { title: "Greet", titleZh: "问候", surface: "palette", auth: "admin" },
      run: (input) => {
        if (!input?.name) throw new CommandError("invalid_input", "missing_name", "name required");
        return { greeting: `hi ${input.name}` };
      },
    });
    commands.register("server.internalOnly", {
      descriptor: { surface: "internal", auth: "admin" },
      run: () => ({ ok: true }),
    });

    const app = new Hono();
    app.onError(handleError);
    app.use("*", asUser(userRow("admin", true), "password"));
    app.route(
      "/api/command",
      commandRoutes({
        shell: () => ({ hostCommands: null, post: null }),
        commands,
      }),
    );

    const listed = (await (await app.request("/api/command")).json()) as HostCommandsResponse;
    expect(listed.offers).toEqual([{ command: "server.greet", label: "Greet", labelZh: "问候" }]);

    const ok = await app.request("/api/command/server.greet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: { name: "penguin" } }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ status: "handled", output: { greeting: "hi penguin" } });

    const invalid = await app.request("/api/command/server.greet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: {} }),
    });
    expect(invalid.status).toBe(400);

    const internal = await app.request("/api/command/server.internalOnly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(internal.status).toBe(200);
    expect(await internal.json()).toEqual({ status: "handled", output: { ok: true } });
  });
});

describe("desktop-update-port", () => {
  it("parses only well-formed status frames", () => {
    expect(parseUpdaterStatusMessage({ type: "desktop-updater-status", status: STATUS })).toEqual(
      STATUS,
    );
    for (const data of [
      null,
      "status",
      {},
      { type: "desktop-updater-status" },
      { type: "desktop-updater-status", status: null },
      { type: "desktop-updater-status", status: { state: "downloaded" } }, // no appVersion
      { type: "desktop-updater-status", status: { appVersion: "1", state: "resting" } },
      { type: "desktop-updater-status", status: { appVersion: "1", state: "idle", seq: "7" } },
      { type: "desktop-updater-command", status: STATUS },
    ]) {
      expect(parseUpdaterStatusMessage(data)).toBeNull();
    }
  });

  it("stores pushed frames and posts commands through a wired port", () => {
    const desktop = new DesktopService();
    const port = new FakePort();
    wireShellUpdatePort(desktop, port);
    desktop.setLinked(true);

    port.emit({ type: "desktop-updater-status", status: STATUS });
    expect(desktop.getUpdateStatus()).toEqual(STATUS);
    port.emit({ garbage: true });
    expect(desktop.getUpdateStatus()).toEqual(STATUS);

    expect(desktop.requestUpdateCommand("check")).toBe(true);
    expect(port.sent).toEqual([{ type: "desktop-updater-command", action: "check" }]);

    // The host's commands ride the same port: its offer in, the page's ask out. What the
    // host names is stored as the host wrote it — an id this build never heard of included,
    // since the host is the one that decides what it can do.
    const offer = { command: "reveal-logs", label: "Reveal logs", labelZh: "打开日志" };
    port.emit({
      type: "host-commands",
      commands: [{ command: "install-cli", label: "Install it", labelZh: "装上它" }, offer],
    });
    expect(desktop.getCommandOffers()).toEqual([
      { command: "install-cli", label: "Install it", labelZh: "装上它" },
      offer,
    ]);
    // The legacy list stays narrow: only ids this build also has words for.
    expect(desktop.getCommands()).toEqual(["install-cli"]);
    // A shell older than offers sends bare ids; they arrive as offers without words.
    port.emit({ type: "host-commands", commands: ["install-cli"] });
    expect(desktop.getCommandOffers()).toEqual([
      { command: "install-cli", label: "", labelZh: "" },
    ]);
    // Not a list at all: ignored, and what was stored stays.
    port.emit({ type: "host-commands", commands: "install-cli" });
    expect(desktop.getCommands()).toEqual(["install-cli"]);
    expect(desktop.requestCommand("install-cli")).toBe(true);
    expect(port.sent.at(-1)).toEqual({ type: "host-command", command: "install-cli" });
  });

  it("finds no shell port on a plain Node process without parentPort", () => {
    expect(shellPortOf(process)).toBeNull();
  });

  it("finds the process's published desktop link as the shell port", () => {
    const link = new DesktopLink(new DesktopService(), () => undefined);
    publishDesktopLink(link);
    try {
      expect(shellPortOf(process)).toBe(link);
    } finally {
      publishDesktopLink(null);
    }
    expect(shellPortOf(process)).toBeNull();
  });
});

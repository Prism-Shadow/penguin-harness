/**
 * The desktop shutdown endpoint (POST /api/desktop/shutdown), what it would cut off
 * (GET /api/desktop/work) and the second window the shell
 * opens (POST /api/desktop/window): the route groups this package owns, mounted standalone over
 * a real DesktopService.
 *
 * - The shutdown endpoint takes an admin `desktop` session (the session the shell mints into the
 *   data root), repeatedly, and runs the registered handler after answering.
 * - A browser's session, even an admin's, and a non-admin `desktop` session are refused with
 *   403 `desktop_shell_only`, and nothing is stopped; a layer with no desktop service answers
 *   503 `shell_unreachable`.
 * - What a stop would cut off is told to the caller who may stop the server, and refused to
 *   everyone else.
 * - The window route has the shell open another window, for the shell's own window only: a
 *   password session and a caller with no session are refused, a service with no shell linked
 *   says so, and a service older than the route answers as the relays do.
 *
 * The password-change gate and the route group's place behind the session gate need the
 * server's assembled app; their cases stay with the server suite
 * (packages/server/test/desktop.test.ts).
 */
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { DesktopService } from "../src/desktop-service.js";
import { desktopRoutes, desktopWindowRoutes } from "../src/desktop-routes.js";
import { FakePort } from "./helpers/fake-shell-port.js";
import { wireShellUpdatePort } from "../src/desktop-update-port.js";
import { asUser, userRow } from "./helpers.js";

const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

const WORK = { chats: 2, messages: 1, commands: 0, terminals: 1, programs: ["node"] };

/** The routes over one real service, as the given caller. */
function mountAs(
  desktop: DesktopService | null,
  isAdmin: boolean,
  via: "password" | "desktop",
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.use("*", asUser(userRow(isAdmin ? "admin" : "norm", isAdmin), via));
  app.route("/api/desktop/window", desktopWindowRoutes({ desktop }));
  app.route("/api/desktop", desktopRoutes({ desktop, work: async () => WORK }));
  return app;
}

/** Counts shutdown requests; `next` resolves on the next one. */
function watchShutdown(desktop: DesktopService) {
  let count = 0;
  let wake: (() => void) | null = null;
  desktop.onShutdownRequest(() => {
    count += 1;
    wake?.();
    wake = null;
  });
  return {
    count: () => count,
    next: () => new Promise<void>((resolve) => (wake = resolve)),
  };
}

describe("desktop shutdown endpoint", () => {
  it("stops the server for an admin desktop session, as often as it asks", async () => {
    const desktop = new DesktopService();
    const shutdown = watchShutdown(desktop);
    const shell = mountAs(desktop, true, "desktop");

    const handled = shutdown.next();
    const res = await shell.request("/api/desktop/shutdown", { method: "POST" });
    expect(res.status).toBe(202);
    // The route defers the trigger so the 202 can flush first: the handler runs after it.
    await handled;
    expect(shutdown.count()).toBe(1);

    // The session is the shell's credential for as long as it lives, not a one-shot.
    const again = shutdown.next();
    expect((await shell.request("/api/desktop/shutdown", { method: "POST" })).status).toBe(202);
    await again;
    expect(shutdown.count()).toBe(2);
  });

  it("refuses a browser's admin session and a non-admin desktop session, and stops nothing", async () => {
    vi.useFakeTimers();
    try {
      const desktop = new DesktopService();
      const shutdown = watchShutdown(desktop);
      for (const app of [mountAs(desktop, true, "password"), mountAs(desktop, false, "desktop")]) {
        const res = await app.request("/api/desktop/shutdown", { method: "POST" });
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe("desktop_shell_only");
      }
      // Past any deferred trigger, had either been let through.
      vi.advanceTimersByTime(10_000);
      expect(shutdown.count()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers 503 on a layer with no desktop service to stop through", async () => {
    const res = await mountAs(null, true, "desktop").request("/api/desktop/shutdown", {
      method: "POST",
    });
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("shell_unreachable");
  });
});

describe("GET /api/desktop/work", () => {
  const WORK_PATH = "/api/desktop/work";

  it("tells the shell what stopping the server would cut off", async () => {
    const res = await mountAs(new DesktopService(), true, "desktop").request(WORK_PATH);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(WORK);
  });

  it("tells nobody who may not stop the server", async () => {
    const desktop = new DesktopService();
    for (const app of [mountAs(desktop, true, "password"), mountAs(desktop, false, "desktop")]) {
      const res = await app.request(WORK_PATH);
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe("desktop_shell_only");
    }
  });
});

describe("POST /api/desktop/window", () => {
  const WINDOW = "/api/desktop/window";

  it("has the linked shell open a window and answers 202", async () => {
    const desktop = new DesktopService();
    const shell = new FakePort();
    wireShellUpdatePort(desktop, shell);
    desktop.setLinked(true);
    const res = await mountAs(desktop, true, "desktop").request(WINDOW, { method: "POST" });
    expect(res.status).toBe(202);
    // One request is one window: the relay must not send the command twice.
    expect(
      shell.sent.filter((m) => (m as { type?: string }).type === "desktop-open-window"),
    ).toHaveLength(1);
  });

  it("answers only the shell's own window, like the other desktop routes", async () => {
    const desktop = new DesktopService();
    desktop.setLinked(true);
    let opened = 0;
    desktop.onOpenWindowCommand(() => opened++);
    // A password session against the same server may be on another machine: a window
    // appearing on this one means nothing there.
    const forbidden = await mountAs(desktop, true, "password").request(WINDOW, { method: "POST" });
    expect(forbidden.status).toBe(403);
    expect(await errorCode(forbidden)).toBe("desktop_shell_only");
    // No session at all: the gate holds here too (the assembled server's auth middleware
    // answers 401 before the route is reached; the gate itself is what this mount pins).
    const anonymous = new Hono();
    anonymous.onError(handleError);
    anonymous.route(WINDOW, desktopWindowRoutes({ desktop }));
    const none = await anonymous.request(WINDOW, { method: "POST" });
    expect(none.status).toBe(403);
    expect(await errorCode(none)).toBe("desktop_shell_only");
    expect(opened).toBe(0);
  });

  it("answers 503 on a shell layer older than the route", async () => {
    const desktop = new DesktopService();
    desktop.setLinked(true);
    // A shell layer older than this route has no such member on its service object: the
    // route must answer as the relays do when there is nothing to call, not throw.
    Object.defineProperty(desktop, "requestOpenWindow", { value: undefined, configurable: true });
    const res = await mountAs(desktop, true, "desktop").request(WINDOW, { method: "POST" });
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("shell_unreachable");
  });

  it("answers 503 while no shell is linked, even with the relay wired", async () => {
    const desktop = new DesktopService();
    const shell = new FakePort();
    wireShellUpdatePort(desktop, shell);
    const res = await mountAs(desktop, true, "desktop").request(WINDOW, { method: "POST" });
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("shell_unreachable");
    expect(shell.sent).toEqual([]);
  });
});

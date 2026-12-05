/**
 * The desktop shutdown endpoint (POST /api/desktop/shutdown) and the second window the shell
 * opens (POST /api/desktop/window): the route groups this package owns, mounted standalone over
 * a real DesktopService.
 *
 * - The shutdown endpoint takes the shell's token as a Bearer, repeatedly, and runs the
 *   registered handler after answering.
 * - A wrong or missing token is 401; with no desktop service mounted the route answers 404.
 * - The window route has the shell open another window, for the shell's own window only: a
 *   password session and a caller with no session are refused, a service with no port wired
 *   says so, and a service older than the route answers as the relays above do.
 *
 * The desktop claim flow, the single-user guard and the password-change gate need the server's
 * assembled app; their cases stay with the server suite (packages/server/test/desktop.test.ts).
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { DesktopService } from "../src/desktop-service.js";
import { desktopRoutes, desktopWindowRoutes } from "../src/desktop-routes.js";
import { FakePort } from "./helpers/fake-shell-port.js";
import { wireShellUpdatePort } from "../src/desktop-update-port.js";
import { asUser, userRow } from "./helpers.js";

const TOKEN = "test-desktop-token";

/** The routes over a real service, with the caller standing in for the shell's own window. */
function mount() {
  const desktop = new DesktopService(TOKEN);
  const app = new Hono();
  app.onError(handleError);
  app.use("*", asUser(userRow("admin", true), "desktop"));
  app.route("/api/desktop", desktopRoutes({ desktop }));
  app.route("/api/desktop/window", desktopWindowRoutes({ desktop }));
  // A password session against the same desktop-mode server: signed in, but not the shell's
  // own window — its holder may be on another machine.
  const password = new Hono();
  password.onError(handleError);
  password.use("*", asUser(userRow("admin", true), "password"));
  password.route("/api/desktop/window", desktopWindowRoutes({ desktop }));
  const plain = new Hono();
  plain.onError(handleError);
  plain.use("*", asUser(userRow("admin", true), "desktop"));
  plain.route("/api/desktop", desktopRoutes({ desktop: null }));
  return { desktop, app, password, plain };
}

describe("desktop shutdown endpoint", () => {
  it("accepts the Bearer token repeatedly and triggers the registered handler", async () => {
    const { desktop, app } = mount();
    let requested = 0;
    let shutdownRequested!: () => void;
    const handled = new Promise<void>((resolve) => (shutdownRequested = resolve));
    desktop.onShutdownRequest(() => {
      requested += 1;
      shutdownRequested();
    });
    const res = await app.request("/api/desktop/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(202);
    // The route defers the trigger so the 202 can flush first: the handler runs after it.
    await handled;
    expect(requested).toBe(1);

    // Unlike the login token, the shutdown credential is NOT one-shot.
    const again = await app.request("/api/desktop/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(again.status).toBe(202);
  });

  it("rejects wrong or missing tokens, and answers 404 where no service is mounted", async () => {
    const { app, plain } = mount();
    const wrong = await app.request("/api/desktop/shutdown", {
      method: "POST",
      headers: { authorization: "Bearer nope" },
    });
    expect(wrong.status).toBe(401);
    const missing = await app.request("/api/desktop/shutdown", { method: "POST" });
    expect(missing.status).toBe(401);
    // Outside desktop mode the route group is never mounted; what answers is an honest 404.
    const res = await plain.request("/api/desktop/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/desktop/window", () => {
  const WINDOW = "/api/desktop/window";
  const errorCode = async (res: Response): Promise<string> =>
    ((await res.json()) as { error: { code: string } }).error.code;

  it("has the shell open a window and answers 202", async () => {
    const { desktop, app } = mount();
    const shell = new FakePort();
    wireShellUpdatePort(desktop, shell);
    const res = await app.request(WINDOW, { method: "POST" });
    expect(res.status).toBe(202);
    // One request is one window: the relay must not send the command twice.
    expect(
      shell.sent.filter((m) => (m as { type?: string }).type === "desktop-open-window"),
    ).toHaveLength(1);
  });

  it("answers only the shell's own window, like the other desktop routes", async () => {
    const { desktop, password } = mount();
    let opened = 0;
    desktop.onOpenWindowCommand(() => opened++);
    // A password session against the same server may be on another machine: a window
    // appearing on this one means nothing there.
    const forbidden = await password.request(WINDOW, { method: "POST" });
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
    const { desktop, app } = mount();
    // A shell layer older than this route has no such member on its service object: the
    // route must answer as the relays above do when there is nothing to call, not throw.
    Object.defineProperty(desktop, "requestOpenWindow", { value: undefined, configurable: true });
    try {
      const res = await app.request(WINDOW, { method: "POST" });
      expect(res.status).toBe(503);
      expect(await errorCode(res)).toBe("shell_unreachable");
    } finally {
      delete (desktop as unknown as Record<string, unknown>).requestOpenWindow;
    }
  });

  it("answers 503 while no port is wired, and 404 where no service is mounted", async () => {
    const { app, plain } = mount();
    const res = await app.request(WINDOW, { method: "POST" });
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("shell_unreachable");
    const outside = await plain.request(WINDOW, { method: "POST" });
    expect(outside.status).toBe(404);
  });
});

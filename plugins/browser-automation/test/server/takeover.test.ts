/**
 * Take control, over /api/builtin-browser and a fake shell: an agent's turn lease (started by its
 * first browser command, renewed by each, ended by the turn, the idle time or the tab), the user's
 * input blocked on the page meanwhile with the agent's own input let through around each burst,
 * the pinned tab, taking control (the agent's commands answer `user_in_control`, and an action
 * under way stops at its next input event) and handing it back, the person's own setting, and what
 * the agent's token may not do.
 *
 * Each request is the agent's (the local API token, naming its Session) unless it says `human`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  BuiltinBrowserLease,
  BuiltinBrowserServerEvent,
  BuiltinBrowserStatus,
  DesktopBrowserCommand,
} from "@prismshadow/penguin-server/api";
import { Amr } from "@prismshadow/penguin-server/plugin";
import type { AppEnv } from "@prismshadow/penguin-server/plugin";
import type { UserRow } from "@prismshadow/penguin-library-principal";
import { handleError } from "./host.js";
import { builtinBrowserRoutes } from "../../src/server/routes.js";
import { BuiltinBrowser } from "../../src/server/service.js";
import { FakeShell, clickable, page, tab } from "./fake-shell.js";

const FAST = {
  helloTimeoutMs: 50,
  helloRetryMs: 60_000,
  quietMs: 0,
  inputPace: 0,
  reloadWaitMs: 200,
  loadWaitMs: 500,
  popupClaimMs: 200,
  openClaimMs: 300,
  closeWaitMs: 200,
  publishDelayMs: 0,
  leasePollMs: 5,
  leaseIdleMs: 60_000,
  inputRestoreMs: 5,
};

let root: string;
const browsers: BuiltinBrowser[] = [];
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-bb-takeover-"));
});
afterEach(async () => {
  for (const b of browsers.splice(0)) {
    b.dispose();
    await b.history.flush();
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

interface Harness {
  shell: FakeShell;
  events: BuiltinBrowserServerEvent[];
  /** Whether each Session's turn is running (the platform's Sessions); true unless set. */
  running: Map<string, boolean>;
  /** The agent's request (the token); `human` makes it the signed-in person's. */
  call(method: string, url: string, body?: unknown, human?: boolean): Promise<Response>;
}

function mount(timing: Partial<typeof FAST> = {}): Harness {
  const shell = new FakeShell();
  const events: BuiltinBrowserServerEvent[] = [];
  const running = new Map<string, boolean>();
  const prefs = new Map<string, boolean>();
  const browser = new BuiltinBrowser({
    port: shell.port,
    root,
    publish: (event) => events.push(event),
    log: () => {},
    sleep: async () => {},
    timing: { ...FAST, ...timing },
    userInput: {
      get: (userId) => prefs.get(userId) ?? false,
      set: (userId, allow) => void prefs.set(userId, allow),
    },
    driverOf: () => "admin",
    sessionRunning: (sessionId) => running.get(sessionId) ?? true,
  });
  browsers.push(browser);
  const app = new Hono<AppEnv>();
  app.onError((err, c) => handleError(err, c));
  app.use("*", async (c, next) => {
    c.set("user", { userId: "admin", isAdmin: true } as UserRow);
    const amr = c.req.header("x-test-human") === "1" ? Amr.DESKTOP : Amr.TOKEN;
    c.set("authContext", { principalId: "admin", isAdmin: true, amr: amr.values });
    c.set("amr", amr);
    await next();
  });
  app.route("/api/builtin-browser", builtinBrowserRoutes(browser, {}));
  return {
    shell,
    events,
    running,
    call: async (method, url, body, human) =>
      app.request(`/api/builtin-browser${url}`, {
        method,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(human ? { "x-test-human": "1" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
  };
}

const errorOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string } }).error.code;

async function until(ready: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** A tab the Session owns, through the same open/claim exchange as a real window. */
async function openOwned(h: Harness, id: number, sessionId: string): Promise<void> {
  let requestId: string | undefined;
  const response = h.call("POST", "/tabs", { url: "about:blank", sessionId });
  await until(() => {
    const open = h.events.find((e) => e.type === "builtin_browser_open" && !opened.has(e));
    if (open?.type !== "builtin_browser_open") return false;
    opened.add(open);
    requestId = open.requestId;
    return true;
  }, "the open request");
  h.shell.show(tab(id));
  expect((await h.call("POST", "/tabs/claim", { requestId, tabId: id }, true)).status).toBe(204);
  expect((await response).status).toBe(200);
}
const opened = new WeakSet<object>();

/** The agent's raw input command in a tab, as `penguin browser cdp` sends it. */
const press = (h: Harness, tabId: number | "active", sessionId: string) =>
  h.call("POST", `/tabs/${tabId}/cdp`, {
    method: "Input.dispatchMouseEvent",
    params: { type: "mousePressed", x: 5, y: 5, button: "left", clickCount: 1 },
    sessionId,
  });

/** What reached the tab's page of input, in order: the switch as `ignore:on|off`, a press as `press`. */
function inputTrail(commands: readonly DesktopBrowserCommand[], tabId: number): string[] {
  const trail: string[] = [];
  for (const command of commands) {
    if (command.op !== "cdp" || command.tabId !== tabId) continue;
    if (command.method === "Input.setIgnoreInputEvents") {
      trail.push(`ignore:${(command.params as { ignore: boolean }).ignore ? "on" : "off"}`);
    } else if (command.method === "Input.dispatchMouseEvent") {
      trail.push("press");
    }
  }
  return trail;
}

function leaseEvents(events: readonly BuiltinBrowserServerEvent[], sessionId: string) {
  return events.flatMap((e) =>
    e.type === "builtin_browser_control" && e.sessionId === sessionId ? [e.lease] : [],
  );
}

async function statusOf(h: Harness, sessionId: string): Promise<BuiltinBrowserStatus> {
  return (await (
    await h.call("GET", `/status?sessionId=${sessionId}`)
  ).json()) as BuiltinBrowserStatus;
}

describe("an agent's turn lease", () => {
  it("starts with the Session's browser use, blocks the user's input, and lets the agent's through", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);
    await until(() => inputTrail(h.shell.commands, 4).at(-1) === "ignore:on", "the block back on");
    // On before the agent acts, off just around its press, on again after it.
    expect(inputTrail(h.shell.commands, 4)).toEqual([
      "ignore:on",
      "ignore:off",
      "press",
      "ignore:on",
    ]);
    expect(leaseEvents(h.events, "s1")[0]).toEqual({
      sessionId: "s1",
      tabIds: [4],
      control: "agent",
      allowWhileDriving: false,
    });
    expect((await statusOf(h, "s1")).leases).toEqual([
      { sessionId: "s1", tabIds: [4], control: "agent", allowWhileDriving: false },
    ]);
  });

  it("keeps the agent on its own tab when the user brings another to the front", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    await openOwned(h, 5, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);
    // The user selects tab 5 in the panel.
    expect((await h.call("POST", "/tabs/5/activate", {}, true)).status).toBe(200);
    const before = h.shell.commands.length;
    expect((await press(h, "active", "s1")).status).toBe(200);
    const pressed = h.shell.commands
      .slice(before)
      .filter((c) => c.op === "cdp" && c.method === "Input.dispatchMouseEvent");
    expect(pressed.map((c) => (c.op === "cdp" ? c.tabId : null))).toEqual([4]);
  });

  it("ends when the Session's turn ends, and lets the user's input through again", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);
    h.running.set("s1", false);
    await until(() => leaseEvents(h.events, "s1").at(-1) === null, "the lease to end");
    await until(() => inputTrail(h.shell.commands, 4).at(-1) === "ignore:off", "the block lifted");
    expect((await statusOf(h, "s1")).leases).toEqual([]);
  });

  it("ends after the idle time, but not while the user holds control", async () => {
    const h = mount({ leaseIdleMs: 40 });
    await openOwned(h, 4, "s1");
    await openOwned(h, 6, "s2");
    expect((await press(h, 4, "s1")).status).toBe(200);
    expect((await press(h, 6, "s2")).status).toBe(200);
    expect((await h.call("POST", "/tabs/6/control", { to: "user" }, true)).status).toBe(200);
    await until(() => leaseEvents(h.events, "s1").at(-1) === null, "the idle lease to end");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(leaseEvents(h.events, "s2").at(-1)).toMatchObject({ control: "user" });
  });
});

describe("taking control", () => {
  it("answers the agent's browser commands with user_in_control until the user hands back", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);

    const taken = await h.call("POST", "/tabs/4/control", { to: "user" }, true);
    expect(taken.status).toBe(200);
    expect(((await taken.json()) as { lease: BuiltinBrowserLease }).lease).toMatchObject({
      control: "user",
    });
    // The page takes the user's input now.
    expect(inputTrail(h.shell.commands, 4).at(-1)).toBe("ignore:off");

    const refused = await press(h, 4, "s1");
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("user_in_control");
    expect(
      await errorOf(await h.call("POST", "/tabs", { url: "about:blank", sessionId: "s1" })),
    ).toBe("user_in_control");
    expect((await statusOf(h, "s1")).leases?.[0]?.control).toBe("user");

    expect((await h.call("POST", "/tabs/4/control", { to: "agent" }, true)).status).toBe(200);
    expect(inputTrail(h.shell.commands, 4).at(-1)).toBe("ignore:on");
    expect((await press(h, 4, "s1")).status).toBe(200);
  });

  it("stops a click under way: the pointer never presses under the user's hand", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    const mouse: string[] = [];
    let taken: Promise<Response> | null = null;
    h.shell.cdp = page((_t, method, params) => {
      if (method === "Input.dispatchMouseEvent") {
        const type = String(params?.type);
        mouse.push(type);
        // The user takes control while the agent's pointer is on its way to the button.
        if (type === "mouseMoved" && taken === null) {
          taken = h.call("POST", "/tabs/4/control", { to: "user" }, true);
          return taken.then(() => ({}));
        }
        return {};
      }
      return clickable(params, { x: 120, y: 48, tag: "button", text: "Pay" }) ?? {};
    });

    const res = await h.call("POST", "/tabs/4/click", { selector: "button.pay", sessionId: "s1" });
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toBe("user_in_control");
    expect(mouse).not.toContain("mousePressed");
    expect(((await taken!) as Response).status).toBe(200);
    expect((await statusOf(h, "s1")).leases?.[0]?.control).toBe("user");
  });

  it("is refused on a tab no agent holds", async () => {
    const h = mount();
    h.shell.show(tab(9));
    const res = await h.call("POST", "/tabs/9/control", { to: "user" }, true);
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toBe("not_driven");
  });

  it("belongs to the person: the agent's token can neither take nor hand back control", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);
    const res = await h.call("POST", "/tabs/4/control", { to: "agent", sessionId: "s1" });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toBe("human_required");
  });
});

describe("Let me use the browser while the Agent drives", () => {
  it("is off by default, and only the person may change it", async () => {
    const h = mount();
    expect(await (await h.call("GET", "/user-input", undefined, true)).json()).toEqual({
      allowWhileDriving: false,
    });
    const res = await h.call("PUT", "/user-input", { allowWhileDriving: true });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toBe("human_required");
    expect(
      await (await h.call("PUT", "/user-input", { allowWhileDriving: true }, true)).json(),
    ).toEqual({ allowWhileDriving: true });
  });

  it("on, leaves the user's input alone while the agent still holds and pins its tab", async () => {
    const h = mount();
    await h.call("PUT", "/user-input", { allowWhileDriving: true }, true);
    await openOwned(h, 4, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);
    expect(inputTrail(h.shell.commands, 4)).toEqual(["press"]);
    expect(leaseEvents(h.events, "s1").at(-1)).toEqual({
      sessionId: "s1",
      tabIds: [4],
      control: "agent",
      allowWhileDriving: true,
    });
    // Nothing to take: the user can already act.
    expect(await errorOf(await h.call("POST", "/tabs/4/control", { to: "user" }, true))).toBe(
      "not_driven",
    );
  });

  it("turned on during a turn, lets the user's input through at once", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    expect((await press(h, 4, "s1")).status).toBe(200);
    await until(() => inputTrail(h.shell.commands, 4).at(-1) === "ignore:on", "the block");
    await h.call("PUT", "/user-input", { allowWhileDriving: true }, true);
    expect(inputTrail(h.shell.commands, 4).at(-1)).toBe("ignore:off");
  });
});

describe("raw CDP and the input switch", () => {
  it("refuses Input.setIgnoreInputEvents: the switch is the browser's own", async () => {
    const h = mount();
    await openOwned(h, 4, "s1");
    const res = await h.call("POST", "/tabs/4/cdp", {
      method: "Input.setIgnoreInputEvents",
      params: { ignore: false },
      sessionId: "s1",
    });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toBe("cdp_refused");
  });
});

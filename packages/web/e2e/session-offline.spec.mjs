/**
 * The Web App sees one remote machine. Its forward reaches the e2e server over loopback
 * while connected. The hub runs the production machine proxy, history sync and disk cache.
 * Browser calls for the rest of the application go to the regular authenticated server.
 *
 * - After the machine disconnects, previously read history opens in a fresh tab and says
 *   where the copy came from. Another Session whose history the hub never read says so.
 * - Once the machine reconnects, a tab showing cached history catches up with messages
 *   written on the machine while it was away. The reader stays on the same conversation.
 * - When the machine's server stops answering behind a connection the hub still holds, a tab
 *   opening its conversation waits through a bounded round of retries, then shows the cached copy
 *   with a Retry; a tab opened after that falls back at once. When the machine's socket is up
 *   again, the tab reads the conversation again by itself.
 * - While the machine is away, the conversation's dock wears the input box's cover over its
 *   panel bodies — the same title, with the dock's own note — while its tab strip names the panel
 *   and its header stays usable; once the machine is back, the cover leaves and the same panel
 *   body is there again.
 * - App Center and local apps remain usable beside an offline terminal and after moving into
 *   the same dock. Switching back to the terminal shows its retry notice again.
 * - While the hub brings the machine back, the input box's retry row follows the hub's attempts
 *   even when the push that told of one was missed: a reader back on the page sees the attempt
 *   the hub is on, and a row whose attempt was due reads the list again by itself.
 */
import { test, expect } from "@playwright/test";
import { Agent } from "node:http";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const project = "/api/projects/default_project";
const machineId = "QS7J4YVgSovi-Z2c";
const prefix = "/server/" + machineId;
const base = process.env.BASE_URL;

/** A loopback port nothing listens on: the machine's server, stopped. */
async function deadPort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** `tuning`: the history sync's knobs (history-routes.ts), as a spec that waits through retries sets them. */
async function fixture(context, sessions, tuning = undefined) {
  // The server bundles its routes into the executable. Compile the same routes for this
  // isolated hub, beside their actual dependencies, then dispose of the bundle with it.
  const server = fileURLToPath(new URL("../../server/", import.meta.url));
  const bundle = await mkdtemp(join(server, "node_modules/.offline-e2e-"));
  const outfile = join(bundle, "hub.mjs");
  await build({
    stdin: {
      resolveDir: join(server, "src"),
      contents: [
        'export { machineHistory } from "../../../library/machine/src/history-routes";',
        'export { machinesProxy } from "../../../library/machine/src/proxy";',
        'export { MachineSockets } from "../../../library/machine/src/machine-sockets";',
        'export { SessionForward } from "./machines/session-forward";',
        'export { SessionMachineIndex } from "../../../library/machine/src/session-index";',
        'export { MachineSocketRelay } from "../../../library/machine/src/socket-relay";',
        'export { TraceCache } from "../../../library/machine/src/trace-cache";',
        'export { carryStreamAnswer, StreamAnswer } from "../../../library/http/src/socket-stream-answer";',
      ].join("\n"),
    },
    bundle: true,
    platform: "node",
    target: "node24",
    tsconfig: join(server, "tsconfig.json"),
    format: "esm",
    packages: "external",
    outfile,
  });
  const {
    machineHistory,
    machinesProxy,
    MachineSockets,
    TraceCache,
    SessionForward,
    SessionMachineIndex,
    MachineSocketRelay,
    carryStreamAnswer,
    StreamAnswer,
  } = await import(pathToFileURL(outfile).href);
  const root = await mkdtemp(join(tmpdir(), "session-offline-"));
  const sockets = new MachineSockets(() => {});
  const agent = new Agent();
  const target = {
    agent,
    port: Number(new URL(base).port),
    cookie: (await context.cookies(base)).map((c) => c.name + "=" + c.value).join("; "),
    adoptedAt: null,
    session: 1,
  };
  const machine = {
    machineId,
    id: "ssh:Office",
    alias: "Office",
    local: false,
    member: true,
    installed: { version: "1", at: new Date().toISOString() },
    connection: { pid: 1 },
    socket: null,
    api: null,
    status: null,
    root: "/tmp",
  };
  const resolve = async () => (machine.connection === null ? null : target);
  const { history, sync } = machineHistory({
    cache: new TraceCache(root),
    sockets,
    target: resolve,
    log: () => {},
    ...(tuning === undefined ? {} : { tuning }),
  });
  const remote = machinesProxy(resolve, undefined, undefined, { history, sockets });
  const index = new SessionMachineIndex();
  for (const sid of sessions) index.note(sid, machineId, "default_project");
  const forward = new SessionForward({
    machines: {
      proxyTarget: resolve,
      projectApis: async () => [machine],
      noteApiSeen: () => {},
    },
    relay: new MachineSocketRelay(() => {}, { sockets }),
    index,
    history,
  });
  const subscribers = new Map();
  await context.routeWebSocket(
    (url) => url.pathname === "/api/socket",
    (ws) => {
      const local = ws.connectToServer();
      const active = new Map();
      const send = (frame) => ws.send(JSON.stringify(frame));
      local.onMessage((message) => {
        const frame = JSON.parse(message);
        // Only this server's own activity reaches its local event stream. The fixture's two
        // Sessions belong to the machine, including tasks it completes while disconnected.
        if (
          frame.id === subscribers.get(ws) &&
          frame.event === "server_event" &&
          sessions.includes(JSON.parse(frame.data).sessionId)
        )
          return;
        ws.send(message);
      });
      ws.onClose(() => {
        subscribers.delete(ws);
        for (const call of active.values()) call.controller.abort();
        local.close();
      });
      ws.onMessage(async (message) => {
        const { id, call, cancel, ack } = JSON.parse(message);
        const pending = active.get(id);
        if (pending) {
          if (cancel) pending.controller.abort();
          if (typeof ack === "number") pending.answer?.ack(ack);
          return;
        }
        if (!call) return local.send(message);
        const { method, path, body, headers } = call;
        if (path === "/api/events") subscribers.set(ws, id);
        if (path === project + "/machines") {
          return send({
            id,
            status: 200,
            body: { machines: [machine], imageVersion: "1", job: null, jobs: [] },
          });
        }
        if (path === project + "/sessions/batch") {
          // The conversations being tested live on the machine, not on this server's list.
          return send({
            id,
            status: 200,
            body: {
              results: body.requests.map(({ agentId }) => ({
                agentId,
                ok: true,
                sessions: [],
                counts: { active: 0, background: 0, archived: 0 },
              })),
            },
          });
        }
        const sessionRead = sessions.some((sid) => path.split(/[/?]/)[3] === sid);
        if (!path.startsWith(prefix + "/") && !sessionRead) return local.send(message);
        const controller = new AbortController();
        const request = new Request(new URL(path, base), {
          method,
          headers:
            body === undefined ? headers : { ...headers, "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const answer =
          headers?.accept === "text/event-stream"
            ? new StreamAnswer(id, send, controller, () => false)
            : null;
        active.set(id, { controller, answer });
        try {
          const req = answer ? carryStreamAnswer(request, answer) : request;
          const res = path.startsWith(prefix + "/")
            ? await remote(req, { userId: ADMIN_ID, projectId: "default_project" })
            : await forward.forward(req, path.split(/[/?]/)[3], ["default_project"], {
                userId: ADMIN_ID,
              });
          if (answer?.started) await answer.done;
          else {
            const text = await res.text();
            send({ id, status: res.status, body: text ? JSON.parse(text) : null });
          }
        } finally {
          active.delete(id);
        }
      });
    },
  );
  /** What the hub pushes when the machines list changes: every tab reads it again. */
  const announce = () => {
    for (const [ws, id] of subscribers) {
      ws.send(
        JSON.stringify({
          id,
          event: "server_event",
          data: JSON.stringify({ type: "machines_changed" }),
        }),
      );
    }
  };
  const livePort = target.port;
  return {
    async setConnected(connected) {
      if (!connected) {
        const held = await sockets.socketFor(machineId, target);
        machine.connection = null;
        held.socket?.terminate();
        agent.destroy();
      } else {
        machine.connection = { pid: ++target.session };
      }
      announce();
    },
    /**
     * The machine's server stops answering while the connection to the machine stays held, or
     * answers again — its API socket up once more, as the hub's socket fact says and pushes.
     */
    async setServerDown(down) {
      if (down) {
        const held = await sockets.socketFor(machineId, target);
        target.port = await deadPort();
        held.socket?.terminate();
        agent.destroy();
        machine.socket = { state: "failed", since: new Date().toISOString() };
      } else {
        target.port = livePort;
        machine.socket = { state: "connected", since: new Date().toISOString() };
      }
      announce();
    },
    /**
     * The hub's reconnect streak for the machine, as the list says it — told to every tab, or
     * not: a push the tab missed (a window in the background, a socket back past the replay).
     */
    setReconnect(reconnect, { tell = true } = {}) {
      machine.connection = null;
      machine.reconnect = reconnect;
      if (tell) announce();
    },
    async close() {
      await context.close();
      sync.close();
      sockets.close();
      agent.destroy();
      await Promise.all([root, bundle].map((dir) => rm(dir, { recursive: true, force: true })));
    },
  };
}

async function message(request, id, text) {
  const sent = await request.post("/api/sessions/" + id + "/tasks", {
    data: { input: [{ type: "text", text }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  await expect
    .poll(async () => {
      const response = await request.get("/api/sessions/" + id);
      return (await response.json()).session.status;
    })
    .toBe("idle");
}

/** Signs in, points the default model at the mock, and answers a maker of finished Sessions. */
async function prepare(page) {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const model = { provider: "custom", modelId: "claude-4-8" };
  const config = await page.request.put(project + "/models", {
    data: {
      defaultModel: model,
      models: [
        { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
      ],
    },
  });
  expect(config.ok(), await config.text()).toBeTruthy();
  return async (text) => {
    const res = await page.request.post(project + "/agents/default_agent/sessions", {
      data: model,
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const sid = (await res.json()).session.sessionId;
    await message(page.request, sid, text);
    return sid;
  };
}

// Visible only: a conversation left behind stays mounted in its hidden workspace page.
const transcript = (p, text) =>
  p
    .locator('[data-find-region="conversation"]')
    .getByText(text, { exact: true })
    .filter({ visible: true });

test("cached remote history opens in another tab while disconnected and catches up on reconnect", async ({
  context,
  page,
}) => {
  const create = await prepare(page);
  const old = "Inspect the archived contract before publishing";
  const fresh = "New material recorded while the machine was away";
  const cold = "A previous task that the hub has never opened";
  const warmId = await create(old);
  const coldId = await create(cold);
  const hub = await fixture(context, [warmId, coldId]);
  // The input box's cover, on the conversation on screen (one left behind stays mounted, hidden).
  const offline = (p) =>
    p
      .locator('[data-slot="composer"] [data-slot="cover"]')
      .filter({ visible: true })
      .filter({ hasText: /The server on Office is stopped/i });
  try {
    // /chat would first open the most recent Session and already warm the cold fixture.
    await page.goto("/chat/new");
    await page.locator("[data-session-id='" + warmId + "']").click();
    await expect(transcript(page, old)).toBeVisible();
    await expect(offline(page)).toHaveCount(0);
    await hub.setConnected(false);
    await expect(offline(page)).toBeVisible();
    await expect(transcript(page, old)).toBeVisible();
    const second = await context.newPage();
    await second.goto("/chat/" + warmId);
    await expect(offline(second)).toContainText(/last sync/i);
    await expect(transcript(second, old)).toBeVisible();
    await expect(second.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
    await page.locator("[data-session-id='" + coldId + "']").click();
    await expect(offline(page)).toBeVisible();
    await expect(page.getByText(/no cached history/i).filter({ visible: true })).toBeVisible();
    await expect(transcript(page, old)).toHaveCount(0);
    await expect(transcript(page, cold)).toHaveCount(0);
    // A link may be opened from a browser with no remembered rows for this machine.
    const direct = await context.newPage();
    await direct.addInitScript((owner) => {
      localStorage.removeItem("penguin.machineSessions.default_project:" + owner);
    }, machineId);
    await direct.goto("/chat/" + warmId);
    await expect(offline(direct)).toContainText(/last sync/i);
    await expect(transcript(direct, old)).toBeVisible();
    await message(page.request, warmId, fresh);
    await expect(transcript(second, fresh)).toHaveCount(0);
    await hub.setConnected(true);
    await expect(transcript(second, fresh)).toBeVisible();
    await expect(offline(second)).toHaveCount(0);
    await expect(second).toHaveURL(new RegExp(warmId + "$"));
    await expect(transcript(direct, fresh)).toBeVisible();
    await expect(offline(direct)).toHaveCount(0);
    await expect(transcript(page, cold)).toBeVisible();
  } finally {
    await hub.close();
  }
});

test("a machine whose server stops answering behind a held connection: bounded retries, the cached copy, and a read again once its socket is back", async ({
  context,
  page,
}) => {
  const create = await prepare(page);
  const text = "Notes written while the server on the machine still answered";
  const sid = await create(text);
  // Retries 0.4 s apart, doubling: the round of five runs out in about 12 s.
  const hub = await fixture(context, [sid], { retryFirstMs: 400 });
  const stopped = (p) =>
    p.getByRole("status").filter({ hasText: /The server on Office isn't responding/i });
  try {
    // Read once while the machine answers, which is what the hub keeps a copy of.
    await page.goto("/chat/new");
    await page.locator("[data-session-id='" + sid + "']").click();
    await expect(transcript(page, text)).toBeVisible();
    await hub.setServerDown(true);

    const second = await context.newPage();
    await second.goto("/chat/" + sid);
    await expect(second.getByText(/Can't reach the server on Office/)).toBeVisible();
    await expect(stopped(second)).toBeVisible({ timeout: 30_000 });
    await expect(stopped(second)).toContainText(/last sync/i);
    await expect(transcript(second, text)).toBeVisible();
    await expect(second.getByRole("button", { name: "Retry", exact: true })).toBeVisible();

    // The hub gave up on the machine: a conversation opened now falls back after one attempt,
    // well inside the round of retries it would otherwise wait through.
    const third = await context.newPage();
    await third.goto("/chat/" + sid);
    await expect(stopped(third)).toBeVisible({ timeout: 6_000 });

    await hub.setServerDown(false);
    await expect(stopped(second)).toHaveCount(0);
    await expect(transcript(second, text)).toBeVisible();
    await expect(second.getByRole("button", { name: "Send", exact: true })).toBeVisible();
  } finally {
    await hub.close();
  }
});

test("the dock wears the machine's cover over its panels while it is away, and drops it once it is back", async ({
  context,
  page,
}) => {
  const create = await prepare(page);
  const text = "Files kept beside the conversation on the machine";
  const sid = await create(text);
  const hub = await fixture(context, [sid]);
  const dock = page.locator('[data-testid="dock"][data-position="right"][data-open="true"]');
  // The dock's own: the Files panel inside it holds one of its own for a machine it reads alone.
  const pane = dock.locator('[data-slot="covered-pane"]').first();
  const dockCover = pane.locator(':scope > [data-slot="cover"]');
  const boxCover = page
    .locator('[data-slot="composer"] [data-slot="cover"]')
    .filter({ visible: true });
  try {
    await page.goto("/chat/new");
    await page.locator("[data-session-id='" + sid + "']").click();
    await expect(transcript(page, text)).toBeVisible();
    await page.getByTestId("dock-toggle-right").click();
    await page.getByTestId("dock-pick-workspace").click();
    const tab = dock.getByTestId("dock-tab").first();
    await expect(tab).toBeVisible();
    await expect(pane).not.toHaveAttribute("data-covered", "");
    const body = await pane.locator(":scope > div").first().elementHandle();

    await hub.setConnected(false);
    await expect(dockCover).toContainText("The panels resume once it's back.");
    await expect(dockCover).toContainText("Office");
    const title = (await dockCover.locator("p").first().textContent()) ?? "";
    await expect(boxCover).toContainText(title);
    await expect(pane.locator(":scope > div[inert]")).toHaveCount(1);
    await expect(tab).not.toContainText("app:");
    expect(
      await dock.getByTestId("dock-close").evaluate((button) => button.closest("[inert]") === null),
    ).toBe(true);

    await hub.setConnected(true);
    await expect(pane).not.toHaveAttribute("data-covered", "");
    await expect(dockCover).toHaveText("");
    await expect(pane.locator(":scope > div[inert]")).toHaveCount(0);
    expect(await body.evaluate((node) => node.isConnected)).toBe(true);
  } finally {
    await hub.close();
  }
});

test("App Center stays usable beside a disconnected terminal and when moved into its dock", async ({
  context,
  page,
}) => {
  const create = await prepare(page);
  const text = "Browse local apps beside a remote terminal";
  const sid = await create(text);
  const hub = await fixture(context, [sid]);
  const right = page.locator('[data-testid="dock"][data-position="right"][data-open="true"]');
  const bottom = page.locator('[data-testid="dock"][data-position="bottom"][data-open="true"]');
  const cover = (dock) =>
    dock.locator('[data-slot="covered-pane"]').first().locator(':scope > [data-slot="cover"]');
  const catalog = page.locator('[data-workspace-page="catalog"]');
  const models = catalog.locator('li[data-app="system_agent/models"] > button').first();
  try {
    await page.goto("/chat/new");
    await page.locator("[data-session-id='" + sid + "']").click();
    await expect(transcript(page, text)).toBeVisible();
    await page.getByTestId("dock-toggle-bottom").click();
    await page.getByTestId("dock-pick-terminal").click();
    await page.getByTestId("dock-toggle-right").click();
    await page.getByTestId("dock-pick-app-center").click();
    await expect(models).toBeVisible();
    await hub.setConnected(false);
    await expect(cover(bottom)).toContainText("Office");
    await expect(cover(right)).toHaveText("");
    await models.click();
    const app = page.locator('[data-workspace-page="app:system_agent/models"]');
    await expect(app.getByRole("heading").first()).toBeVisible();
    await expect(cover(right)).toHaveText("");
    await right.getByTestId("dock-move").click();
    await expect(right).toHaveCount(0);
    await expect(cover(bottom)).toHaveText("");
    await bottom.locator('[data-tab-id="terminal"]').click();
    await expect(cover(bottom)).toContainText("Office");
    await bottom.locator('[data-tab-id=":catalog"]').click();
    await expect(models).toBeVisible();
    await expect(cover(bottom)).toHaveText("");
  } finally {
    await hub.close();
  }
});

test("the retry row follows the hub's attempts when a push was missed: on the reader's return, and once an attempt was due", async ({
  context,
  page,
}) => {
  const create = await prepare(page);
  const text = "A conversation on a machine that went away";
  const sid = await create(text);
  const hub = await fixture(context, [sid]);
  const cover = page
    .locator('[data-slot="composer"] [data-slot="cover"]')
    .filter({ visible: true });
  const streak = (attempts, inMs) => ({
    since: new Date(Date.now() - 60_000).toISOString(),
    attempts,
    maxAttempts: 5,
    nextAt: new Date(Date.now() + inMs).toISOString(),
    lastError: "Office did not answer.",
    diagnosis: null,
  });
  const shown = (state) =>
    page.evaluate((visibility) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => visibility,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  try {
    await page.goto("/chat/new");
    await page.locator("[data-session-id='" + sid + "']").click();
    await expect(transcript(page, text)).toBeVisible();
    hub.setReconnect(streak(1, 60_000));
    await expect(cover).toContainText(/Reconnecting in \d+ s \(attempt 2\/5\)/);

    // In the background, the hub ran that attempt and waits for the next; the tab heard nothing.
    await shown("hidden");
    hub.setReconnect(streak(2, 120_000), { tell: false });
    await shown("visible");
    await expect(cover).toContainText(/Reconnecting in \d+ s \(attempt 3\/5\)/);

    // An attempt due in two seconds; the word that it ran and failed never comes.
    hub.setReconnect(streak(2, 2_000));
    await expect(cover).toContainText(/attempt 3\/5/);
    hub.setReconnect(streak(3, 240_000), { tell: false });
    await expect(cover).toContainText(/Reconnecting in \d+ s \(attempt 4\/5\)/, {
      timeout: 15_000,
    });
  } finally {
    await hub.close();
  }
});

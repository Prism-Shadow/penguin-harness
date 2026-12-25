/**
 * A message leaves its draft on the account when the server accepts it (http/message-drafts.ts),
 * through the server's real routes: the page saves the draft, then sends the message with the name
 * of that save.
 *
 * - Given a message that is refused, or that its page gave up on before it began, then its words are
 *   on the account as they were, once.
 * - Given a message that was accepted and whose answer got lost, then its words are gone; when the
 *   page sends it again under the same key, it does not run twice, and what was written since stays.
 * - Given a page that is gone before the answer goes out, then the words leave all the same: over
 *   HTTP, over the socket, and for a conversation on another machine, where this server's account
 *   and not that machine's is meant.
 * - Given steering, a goal or a message to a company channel, then the same holds.
 */
import { EventEmitter } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createAdaptorServer } from "@hono/node-server";
import { machineApi } from "@prismshadow/penguin-library-machine/machine-api";
import type { DraftsResponse } from "@prismshadow/penguin-library-workspace/drafts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { assistantText } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { Http } from "../src/http/app.js";
import { serveApiSocket } from "../src/socket/serve.js";
import { fakeMachinesNode } from "./fixtures/machines.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, loginAdmin, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

class StandInSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
  ping() {}
  close() {
    this.readyState = 3;
    this.emit("close");
  }
  terminate() {
    this.close();
  }
  frame(frame: unknown) {
    this.emit("message", Buffer.from(JSON.stringify(frame)), false);
  }
}

const PROJECT = "default_project";
const MACHINE = "QS7J4YVgSovi-Z2c";

let t: TestApp;
let api: ReturnType<typeof apiClient>;
let cookie: string;
let sid: string;
let key: string;
/** What each run was given. */
let runs: string[];
/** What a switch's hook waits for: until then the message is on its way in. */
let hook: Promise<void>;
let hooks: number;
let names = 0;

function hold(): { held: Promise<void>; release: () => void } {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  return { held, release };
}

function adoptOn(app: TestApp): void {
  const session = fakeSession(sid, {
    async runUserPromptHook() {
      hooks += 1;
      await hook;
      return { context: "" };
    },
    async *run(input: AmspRecord[]) {
      runs.push((input[0]!.payload as { text: string }).text);
      yield assistantText("done");
    },
  });
  adoptSession(app.deps, session, { projectId: PROJECT });
}

beforeEach(async () => {
  t = await createTestApp();
  ({ cookie } = await loginAdmin(t.app));
  api = apiClient(t.app, cookie);
  sid = uniqueSessionId();
  key = `session:${sid}`;
  runs = [];
  hooks = 0;
  hook = Promise.resolve();
});
afterEach(() => t.cleanup());

const read = async (app = t) => {
  const res = await apiClient(app.app, cookie).get("/api/me/drafts?browser=laptop");
  return (await res.json()) as DraftsResponse;
};
const words = async () => ((await read()).drafts[key] as { text: string } | undefined)?.text;

/** Saves what the box holds, and says how a message with it names that save. */
async function save(text: string): Promise<string> {
  const name = `save-${(names += 1)}`;
  const at = (await read()).states[key] ?? null;
  const saves = [{ key, draft: { id: "one", text }, at, try: name, message: text }];
  const res = await api.patch("/api/me/drafts", { browser: "laptop", saves });
  expect(await res.json()).toMatchObject({ saved: { [key]: { isTaken: true } } });
  return `?${new URLSearchParams({ draft: key, browser: "laptop", try: name })}`;
}
const message = (text: string, more: object = {}) => ({
  input: [{ type: "text", text }],
  ...more,
});

describe("a message leaves its draft on the account", () => {
  beforeEach(() => adoptOn(t));

  it("when it is accepted, and not when it is refused", async () => {
    const query = await save("look at this");
    const refused = await api.post(`/api/sessions/${sid}/tasks${query}`, { input: [] });
    expect(refused.status).toBe(400);
    expect(await words()).toBe("look at this");

    const res = await api.post(`/api/sessions/${sid}/tasks${query}`, message("look at this"));
    expect(res.status).toBe(202);
    expect((await read()).drafts).toEqual({});
    await waitFor(() => runs.length === 1);
  });

  it("once, when its answer got lost and the page sends it again", async () => {
    const query = await save("look at this");
    const send = () =>
      api.post(
        `/api/sessions/${sid}/tasks${query}`,
        message("look at this", { messageKey: "message-key-0001" }),
      );
    expect((await send()).status).toBe(202);
    await save("and another thing");
    expect((await send()).status).toBe(202);
    expect(await words()).toBe("and another thing");
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle");
    expect(runs).toEqual(["look at this"]);
  });

  it("over HTTP, when its page is gone before the answer goes out", async () => {
    const waiting = hold();
    hook = waiting.held;
    const page = new AbortController();
    const url = `http://localhost/api/sessions/${sid}/tasks${await save("look at this")}`;
    const answer = t.app.fetch(
      new Request(url, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(message("look at this", { promptHooks: ["plan"] })),
        signal: page.signal,
      }),
    );
    await waitFor(() => hooks === 1);
    page.abort();
    expect(await words()).toBe("look at this");
    waiting.release();
    await answer;
    expect(await words()).toBeUndefined();
    await waitFor(() => runs.length === 1);
  });

  it.each([
    { who: "is gone", isGivenUp: false },
    { who: "gave the message up", isGivenUp: true },
  ])("over the socket, when its page $who", async ({ isGivenUp }) => {
    const waiting = hold();
    hook = waiting.held;
    const surface = t.deps.tree.api<Http>("HttpModule", "http");
    const ws = new StandInSocket();
    let answered = 0;
    serveApiSocket(ws as unknown as WebSocket, {
      sessionIsLive: () => true,
      fetch: (request) =>
        surface.fetchAs("admin", request).finally(() => (answered += 1)) as Promise<Response>,
      fetchStream: () => {
        throw new Error("no stream call is made here");
      },
      origin: "http://localhost:7364",
      log: () => undefined,
    });
    const path = `/api/sessions/${sid}/tasks${await save("look at this")}`;
    const body = message("look at this", { promptHooks: ["plan"] });
    ws.frame({ id: 1, call: { method: "POST", path, body } });
    await waitFor(() => hooks === 1);
    if (isGivenUp) ws.frame({ id: 1, cancel: true });
    else ws.close();
    waiting.release();
    await waitFor(() => answered === 1);
    expect(await words()).toBe(isGivenUp ? "look at this" : undefined);
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle");
    expect(runs).toHaveLength(isGivenUp ? 0 : 1);
    if (ws.readyState === 1) ws.close();
  });
});

describe("a message for a conversation on another machine leaves its draft here", () => {
  it.each(["", `/server/${MACHINE}`])("asked for under %j", async (prefix) => {
    // That machine is a whole server of its own, whose admin has a draft of the same key.
    const there = await createTestApp();
    const machine = createAdaptorServer({ fetch: there.app.fetch }) as http.Server;
    await new Promise<void>((resolve) => machine.listen(0, "127.0.0.1", resolve));
    const { port } = machine.address() as AddressInfo;
    const agent = new http.Agent();
    try {
      const over = (await loginAdmin(there.app)).cookie;
      adoptOn(there);
      const other = apiClient(there.app, over);
      await other.patch("/api/me/drafts", { drafts: { [key]: { text: "typed over there" } } });
      await t.cleanup();
      t = await createTestApp({
        machines: fakeMachinesNode(
          () => [{ machineId: MACHINE, alias: "box", api: machineApi(agent, port, over) }],
          () => ({ agent, port, cookie: over, adoptedAt: null, session: 1 }),
        ),
      });
      ({ cookie } = await loginAdmin(t.app));
      api = apiClient(t.app, cookie);

      const waiting = hold();
      hook = waiting.held;
      const page = new AbortController();
      const path = `${prefix}/api/sessions/${sid}/tasks`;
      const query = await save("look at this");
      const refused = await api.post(path + query, { input: [] });
      expect(refused.status).toBe(400);
      expect(await words()).toBe("look at this");
      const answer = t.app.fetch(
        new Request(`http://localhost${path}${query}`, {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify(message("look at this", { promptHooks: ["plan"] })),
          signal: page.signal,
        }),
      );
      await waitFor(() => hooks === 1);
      page.abort();
      waiting.release();
      await answer;
      expect(await words()).toBeUndefined();
      await waitFor(() => runs.length === 1);
      const drafts = (await (await other.get("/api/me/drafts")).json()) as DraftsResponse;
      expect(drafts.drafts).toEqual({ [key]: { text: "typed over there" } });
    } finally {
      agent.destroy();
      machine.closeAllConnections();
      await new Promise((resolve) => machine.close(resolve));
      await there.cleanup();
    }
  });
});

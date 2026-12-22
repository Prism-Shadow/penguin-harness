/**
 * A message sent over the API socket whose page stopped waiting for the answer: the server hung,
 * and the page has said that the message was not sent and kept it in the message box.
 *
 * - Given the server takes the call up only after the page gave it up, then no run starts, nothing
 *   is answered, and the message's files are not left behind; sent again, it runs once.
 * - Given the page gives it up while the message waits for its turn in the conversation, or while
 *   the hook of a switch it carries runs, then no run starts and none is queued.
 * - Given the page only went away (its tab closed right after the message left), then the message
 *   runs.
 */
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { assistantText, scratchpadDir, userText } from "@prismshadow/penguin-core";
import { serveApiSocket } from "../src/socket/serve.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { createTestApp, provisionUser, waitFor } from "./helpers.js";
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

const PROJECT_ID = "sender-default_project";
let t: TestApp;
let sid: string;
let runs: number;
let answered: number;
let ws: StandInSocket;
/** What a run, and a switch's hook, wait for; settled unless a scenario holds it. */
let runHeld: Promise<void>;
let hookHeld: Promise<void>;
let hooks: number;

const hold = () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
};

beforeEach(async () => {
  t = await createTestApp();
  const { cookie } = await provisionUser(t.app, "sender");
  sid = uniqueSessionId();
  runs = 0;
  answered = 0;
  hooks = 0;
  runHeld = Promise.resolve();
  hookHeld = Promise.resolve();
  const session = fakeSession(sid, {
    async runUserPromptHook() {
      hooks += 1;
      await hookHeld;
      return { context: "the plan's rules" };
    },
    async *run() {
      runs += 1;
      await runHeld;
      yield assistantText("done");
    },
  });
  adoptSession(t.deps, session, { projectId: PROJECT_ID });
  ws = new StandInSocket();
  serveApiSocket(ws as unknown as WebSocket, {
    sessionIsLive: () => true,
    fetch: async (request) => {
      request.headers.set("cookie", cookie);
      try {
        return await t.app.fetch(request);
      } finally {
        answered += 1;
      }
    },
    fetchStream: () => {
      throw new Error("no stream call is made here");
    },
    origin: "http://localhost:7364",
    log: () => undefined,
  });
});
afterEach(async () => {
  if (ws.readyState === 1) ws.close();
  await t.cleanup();
});

const send = (id: number, more: object = {}) =>
  ws.frame({
    id,
    call: {
      method: "POST",
      path: `/api/sessions/${sid}/tasks`,
      body: {
        input: [
          { type: "text", text: "look at this" },
          { type: "file", fileName: "notes.txt", dataUrl: "data:text/plain;base64,aGk=" },
        ],
        ...more,
      },
    },
  });
const files = () =>
  fs.readdir(path.join(scratchpadDir(t.root, PROJECT_ID, "default_agent"), sid)).catch(() => []);

it("does not start what the page has given up on, and starts it once when it is sent again", async () => {
  // A server that comes to itself reads what waited for it in one go.
  send(1);
  ws.frame({ id: 1, cancel: true });
  await waitFor(() => answered === 1);
  expect(runs).toBe(0);
  expect(ws.sent.filter((frame) => (JSON.parse(frame) as { id?: number }).id === 1)).toEqual([]);
  expect(await files()).toEqual([]);

  send(2);
  await waitFor(() => runs === 1);
  await waitFor(() => answered === 2);
  expect(runs).toBe(1);
  expect(await files()).toEqual(["notes.txt"]);
});

it("does not start what the page gives up on while it waits for its turn in the conversation", async () => {
  const turn = hold();
  const before = t.deps.manager.atIdleBoundary(sid, () => turn.held);
  send(1);
  await waitFor(async () => (await files()).length === 1);
  ws.frame({ id: 1, cancel: true });
  turn.release();
  await before;
  await waitFor(() => answered === 1);
  expect(runs).toBe(0);
  expect(await files()).toEqual([]);
});

it.each([
  { when: "the conversation is free", busy: false },
  { when: "an answer is running", busy: true },
])(
  "does not take what the page gives up on while a switch's hook runs and $when",
  async ({ busy }) => {
    const run = hold();
    if (busy) {
      runHeld = run.held;
      await t.deps.manager.startTask(sid, [userText("first")]);
      await waitFor(() => runs === 1);
    }
    const hook = hold();
    hookHeld = hook.held;
    send(1, { promptHooks: ["plan"], queueIfBusy: true });
    await waitFor(() => hooks === 1);
    ws.frame({ id: 1, cancel: true });
    hook.release();
    await waitFor(() => answered === 1);
    run.release();
    await waitFor(() => t.deps.manager.statusOf(sid) === "idle");
    expect(runs).toBe(busy ? 1 : 0);
    expect(await files()).toEqual([]);
  },
);

it("runs a message whose page is gone", async () => {
  send(1);
  ws.close();
  await waitFor(() => runs === 1);
});

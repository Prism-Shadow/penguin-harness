/**
 * A conversation asked for before it is opened (openVisitAhead, api/ahead.ts), over the page's
 * one socket: a scripted WebSocket plays the server behind the page's own `apiSocket`, so the
 * frames asserted here are the ones that go on the wire.
 *
 * - The output stream is subscribed before the history is read, as a visit does it.
 * - The visit takes both over: it sends nothing of its own, and holds the history once and every
 *   record a running conversation added in between, those before the visit and those after it.
 * - A history that is complete before the visit is closed, so the socket never reads it again.
 * - Nobody came: both calls are cancelled, and a later visit asks for itself.
 * - After a refusal the visit asks for itself, and so does one that resumes from an event of its
 *   own. An answer is never handed on across a sign-out.
 */
import { assistantText, userText, type AmspRecord } from "@prismshadow/amsp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MessagesPageInfo } from "@prismshadow/penguin-server/api";
import { FakeSocket } from "./fake-socket";
import { windowEvents } from "./helpers/history-stream";

const S = "s1";
const HISTORY = `/api/sessions/${S}/history?tailLimit=20&budget=65536&fill=1`;
const OUTPUT = `/api/sessions/${S}/stream`;
const PAGE: MessagesPageInfo = {
  units: 1,
  earlierTurns: 0,
  prior: {
    subagentTokens: 0,
    elapsedMs: 0,
    apiMs: 0,
    toolMs: 0,
    sessionTokens: 0,
    contextTokens: 0,
  },
};

const socket = () => FakeSocket.instances[FakeSocket.instances.length - 1]!;
type Frame = { id: number; call?: { path: string }; cancel?: boolean };
const frames = () => socket().frames() as unknown as Frame[];
/** The id of the last call to `path`. */
const callTo = (path: string): number => frames().findLast((f) => f.call?.path === path)!.id;
const asked = () => frames().flatMap((f) => (f.call === undefined ? [] : [f.call.path]));
const cancelled = () => frames().flatMap((f) => (f.cancel === true ? [f.id] : []));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** The page, signed in, with its socket open. */
async function page() {
  const { apiSocket } = await import("./socket-stand-in");
  const { openHistoryStream, openSessionStream, openVisitAhead } = await import("../src/api/sse");
  const { createStreamController, FIRST_READ } = await import("../src/lib/amsp/stream-controller");
  void apiSocket.ready();
  await settle();
  socket().open();
  await settle();
  const visit = () => {
    const controller = createStreamController({
      sessionId: S,
      openHistory: (query, handlers) => openHistoryStream(S, query, handlers),
      onTaskState: () => undefined,
      onLoading: () => undefined,
      onError: (message) => expect(message).toBeNull(),
      onModelChange: () => undefined,
      onPendingChange: () => undefined,
    });
    const output = openSessionStream(S, {
      onRecord: (msg, id) => controller.handleRecord(msg, id),
      onServerEvent: (ev, id) => controller.handleServer(ev, id),
    });
    void controller.load();
    const texts = () =>
      controller.model.items.flatMap((item) => ("text" in item ? [item.text as string] : []));
    return { controller, output, texts };
  };
  return { apiSocket, ahead: () => openVisitAhead(S, FIRST_READ), visit, openSessionStream };
}

/** The server opens a stream call and says these events on it. */
function start(id: number): void {
  socket().receive({ id, status: 200, stream: true, headers: {} });
}
function sayRecord(id: number, seq: number, msg: AmspRecord): void {
  socket().receive({ id, event: "message", eventId: `e-${seq}`, data: JSON.stringify(msg) });
}
function sayHistory(id: number, messages: AmspRecord[]): void {
  for (const { name, data } of windowEvents({ messages, page: PAGE })) {
    socket().receive({ id, event: name, data: JSON.stringify(data) });
  }
  socket().receive({ id, event: "filled", data: "{}" });
}

const HELD = [userText("ask"), assistantText("first")];

beforeEach(() => {
  vi.resetModules();
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "test" });
  vi.stubGlobal("fetch", async () => ({
    status: 200,
    ok: true,
    json: async () => ({ user: { userId: "admin" } }),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("gives the visit the answer, and all that was added in between", async () => {
  const { ahead, visit } = await page();
  const early = ahead();
  expect(asked()).toEqual([OUTPUT, HISTORY]);
  const [output, history] = [callTo(OUTPUT), callTo(HISTORY)];
  start(output);
  start(history);
  sayHistory(history, HELD);
  // The read is complete: closed here, or the socket would read it again when the server ends it.
  expect(cancelled()).toEqual([history]);
  // Written while the history was read, so it holds it too; and one written after it.
  sayRecord(output, 1, HELD[1]!);
  sayRecord(output, 2, assistantText("second"));

  expect(early.waiting()).toBe(true);
  const { texts } = visit();
  await settle();
  sayRecord(output, 3, assistantText("third"));
  expect(texts()).toEqual(["ask", "first", "second", "third"]);
  expect(asked()).toEqual([OUTPUT, HISTORY]);
  // The visit's now: whoever asked ahead can no longer drop it.
  expect(early.waiting()).toBe(false);
  early.close();
  expect(cancelled()).toEqual([history]);
});

it("goes on with an answer still under way when the visit comes", async () => {
  const { ahead, visit } = await page();
  ahead();
  const [output, history] = [callTo(OUTPUT), callTo(HISTORY)];
  start(output);
  start(history);
  sayRecord(output, 1, assistantText("second"));
  const { texts, output: conn } = visit();
  await settle();
  expect(texts()).toEqual([]);
  sayHistory(history, HELD);
  await settle();
  expect(texts()).toEqual(["ask", "first", "second"]);
  expect(asked()).toEqual([OUTPUT, HISTORY]);
  conn.close();
  expect(cancelled()).toEqual([history, output]);
});

it("drops an answer nobody came for; a later visit asks for itself", async () => {
  const { ahead, visit } = await page();
  const early = ahead();
  const [output, history] = [callTo(OUTPUT), callTo(HISTORY)];
  start(output);
  early.close();
  expect(cancelled()).toEqual([output, history]);
  visit();
  expect(asked()).toEqual([OUTPUT, HISTORY, OUTPUT, HISTORY]);
});

it("leaves a visit to itself after a refusal, and one that resumes", async () => {
  const { ahead, visit, openSessionStream } = await page();
  ahead();
  socket().receive({ id: callTo(OUTPUT), status: 404, headers: {}, body: {} });
  socket().receive({ id: callTo(HISTORY), status: 404, headers: {}, body: {} });
  visit();
  expect(asked()).toEqual([OUTPUT, HISTORY, OUTPUT, HISTORY]);

  ahead();
  openSessionStream(
    S,
    { onRecord: () => undefined, onServerEvent: () => undefined },
    { lastEventId: "e-9" },
  );
  expect(asked()).toHaveLength(7);
});

it("never hands an answer on across a sign-out", async () => {
  const { ahead, visit, apiSocket } = await page();
  ahead();
  start(callTo(HISTORY));
  sayHistory(callTo(HISTORY), HELD);
  apiSocket.identityChanged();
  const { texts } = visit();
  await settle();
  expect(texts()).toEqual([]);
});

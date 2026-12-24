/**
 * A history read answered with an error in the stream's place, over the page's one socket: a
 * scripted WebSocket plays the server behind the page's own `apiSocket`.
 *
 * - The socket asks again by itself. Answered so REFUSED_READS times in a row, the read has failed:
 *   the caller hears it once, in the page's words and with the answer's status, and nothing more is
 *   asked until the caller reads again.
 * - An answer that comes before that is the history, and no word was said about the ones before.
 * - A 404 fails it at once, with its status, so nobody asks for it again.
 * - A stream that opened in between starts the count again.
 * - A 503 counts as well: a machine out of reach is said inside the stream, so one before it is this
 *   server's or a proxy's own, and waiting for it in silence would leave the page grey for good.
 */
import { assistantText, userText } from "@prismshadow/amsp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FakeSocket } from "./fake-socket";
import { windowEvents } from "./helpers/history-stream";

const HELD = [userText("ask"), assistantText("first")];
const socket = () => FakeSocket.instances[FakeSocket.instances.length - 1]!;
type Frame = { id: number; call?: { path: string }; cancel?: boolean };
const frames = () => socket().frames() as unknown as Frame[];
const calls = () => frames().filter((frame) => frame.call?.path.includes("/history"));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** One read of a conversation's history on an open socket, and what its caller has heard. */
async function read() {
  const { apiSocket } = await import("./socket-stand-in");
  const { openHistoryStream } = await import("../src/api/sse");
  const { readHistory } = await import("../src/lib/history/history-read");
  const { S } = await import("../src/lib/strings");
  void apiSocket.ready();
  await settle();
  socket().open();
  await settle();
  const windows: number[] = [];
  const failures: { message: string; status: unknown }[] = [];
  readHistory(
    (query, handlers) => openHistoryStream("s1", query, handlers),
    { kind: "tail", limit: 20 },
    {
      onWindow: (window) => windows.push(window.messages.length),
      onError: (message, cause) =>
        failures.push({ message, status: (cause as Error & { status?: number }).status }),
    },
  );
  return { windows, failures, words: S.errors.byCode.internal };
}

/** The server answers the last ask with a 500, and the socket's next wait passes. */
function refuse(waitMs: number, status = 500, code = "internal"): void {
  const body = { error: { code, message: "out of order" } };
  socket().receive({ id: calls().at(-1)!.id, status, headers: {}, body });
  vi.advanceTimersByTime(waitMs);
}

it("fails once the server has refused it three times in a row, and asks no more", async () => {
  const { failures, windows, words } = await read();
  refuse(1_000);
  refuse(2_000);
  expect(calls()).toHaveLength(3);
  expect(failures).toEqual([]);
  refuse(600_000);
  expect(failures).toEqual([{ message: words, status: 500 }]);
  expect(windows).toEqual([]);
  expect(calls()).toHaveLength(3);
});

it("says nothing of a fault that passed", async () => {
  const { failures, windows } = await read();
  refuse(1_000);
  refuse(2_000);
  const { id } = calls().at(-1)!;
  socket().receive({ id, status: 200, stream: true, headers: {} });
  for (const { name, data } of windowEvents({ messages: HELD }))
    socket().receive({ id, event: name, data: JSON.stringify(data) });
  expect(windows).toEqual([2]);
  expect(failures).toEqual([]);
});

it("waits no longer for a 503", async () => {
  const { failures } = await read();
  for (const waitMs of [1_000, 2_000, 0]) refuse(waitMs, 503, "not_connected");
  expect(failures).toMatchObject([{ status: 503 }]);
});

it("says an answer the page has no words for in its own, not in the server's English", async () => {
  const { S } = await import("../src/lib/strings");
  for (const [status, words] of [
    [409, S.chat.historyRefused],
    [429, S.chat.historyTooOften],
    [502, S.errors.byCode.internal],
  ] as const) {
    const { failures } = await read();
    for (const waitMs of [1_000, 2_000, 0]) refuse(waitMs, status, "of_a_newer_server");
    expect(failures).toEqual([{ message: words, status }]);
  }
});

it("fails at once at a refusal that stays one, and says its status", async () => {
  const { failures } = await read();
  refuse(60_000, 404, "session_not_found");
  expect(failures).toMatchObject([{ status: 404 }]);
  expect(calls()).toHaveLength(1);
});

it("counts from nothing after a stream that opened", async () => {
  const { failures } = await read();
  refuse(1_000);
  refuse(2_000);
  const { id } = calls().at(-1)!;
  socket().receive({ id, status: 200, stream: true, headers: {} });
  socket().receive({ id, end: true, reason: "lagging" });
  vi.advanceTimersByTime(1_000);
  refuse(1_000);
  refuse(2_000);
  expect(failures).toEqual([]);
  refuse(0);
  expect(failures).toHaveLength(1);
});

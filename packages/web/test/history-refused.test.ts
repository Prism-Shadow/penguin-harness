/**
 * A history read whose request is answered with an error before its stream begins (api/sse.ts),
 * over the page's one socket with a scripted WebSocket behind it.
 *
 * - The first such answer is asked again quietly; the second ends the read, in the server's own
 *   words, and nothing is asked for afterwards.
 * - A stream that began in between starts the count again.
 * - A machine that can't be reached for now (503) is waited for without a failure.
 * - A read asked for ahead of the visit fails the visit that takes it over.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FakeSocket } from "./fake-socket";

const S = "s1";
const socket = () => FakeSocket.instances[FakeSocket.instances.length - 1]!;
const asked = () =>
  (socket().frames() as { id: number; call?: { path: string } }[]).filter(
    (f) => f.call?.path.includes("/history") === true,
  );
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const answer = (status: number, code = "internal"): void =>
  socket().receive({
    id: asked().at(-1)!.id,
    status,
    headers: {},
    body: { error: { code, message: "the trace can't be read" } },
  });

async function open() {
  const { apiSocket } = await import("./socket-stand-in");
  const sse = await import("../src/api/sse");
  void apiSocket.ready();
  await settle();
  socket().open();
  await settle();
  const failures: unknown[] = [];
  const read = () =>
    sse.openHistoryStream(
      S,
      { kind: "tail", limit: 20, budget: 65536, fill: true },
      {
        onError: (error) => {
          failures.push(error);
          conn.close();
        },
      },
    );
  let conn: { close: () => void } = { close: () => undefined };
  return { failures, sse, read: () => void (conn = read()), close: () => conn.close() };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "test" });
  vi.stubGlobal("fetch", async () => Response.json({ user: { userId: "u1" } }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("asks once more, then says what the server said and asks no further", async () => {
  const { failures, read } = await open();
  read();
  answer(500);
  expect(failures).toEqual([]);
  vi.advanceTimersByTime(5_000);
  expect(asked()).toHaveLength(2);
  answer(500);
  expect(failures).toEqual([{ code: "internal", message: "the trace can't be read" }]);
  vi.advanceTimersByTime(60_000);
  expect(asked()).toHaveLength(2);
});

it("counts afresh once a stream began", async () => {
  const { failures, read, close } = await open();
  read();
  answer(500);
  vi.advanceTimersByTime(5_000);
  const { id } = asked().at(-1)!;
  socket().receive({ id, status: 200, stream: true, headers: {} });
  socket().receive({ id, end: true });
  vi.advanceTimersByTime(5_000);
  answer(500);
  expect(failures).toEqual([]);
  close();
});

it("waits for a machine that can't be reached now", async () => {
  const { failures, read, close } = await open();
  read();
  for (let i = 0; i < 4; i++) {
    answer(503, "not_connected");
    vi.advanceTimersByTime(30_000);
  }
  expect(asked().length).toBeGreaterThan(4);
  expect(failures).toEqual([]);
  close();
});

it("fails the visit that takes over a read asked for ahead", async () => {
  const { failures, sse, read } = await open();
  sse.openVisitAhead(S, { kind: "tail", limit: 20, budget: 65536, fill: true });
  answer(500);
  read();
  await settle();
  expect(failures).toEqual([]);
  vi.advanceTimersByTime(5_000);
  answer(500);
  expect(failures).toHaveLength(1);
});

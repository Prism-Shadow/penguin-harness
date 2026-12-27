/**
 * What an open board does about events: it reads again when one concerns its conversation or one of
 * its workers, on this server or a machine, and not for others; and of two boards on the page one
 * is drawn in full until it goes.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { provideTestHost } from "@prismshadow/penguin-web-plugin/testing";
import type { WorkerView } from "../../src/types.js";
import { boardStore } from "../../src/web/board-store.js";

type Listener = (event: { type: string }) => void;
const listeners = new Set<Listener>();
const emit = (event: { type: string; [key: string]: unknown }) =>
  listeners.forEach((listener) => listener(event));
let workers: WorkerView[];
let reads: number;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {} });
  workers = [{ id: "w1", state: "working" }];
  reads = 0;
  provideTestHost({
    apiFetch: (async () => {
      reads += 1;
      return { workers };
    }) as never,
    subscribeUserEvents: (listener) => {
      listeners.add(listener as Listener);
      return () => listeners.delete(listener as Listener);
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("follows its own workers and ignores the rest", async () => {
  const store = boardStore("chat");
  const leave = store.join(Symbol(), () => {});
  await vi.advanceTimersByTimeAsync(0);
  expect(store.get().workers).toEqual(workers);

  emit({ type: "session_state", sessionId: "elsewhere" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(reads).toBe(1);

  workers = [{ id: "w1", state: "done" }];
  emit({ type: "session_state", sessionId: "w1" });
  emit({ type: "session_state", sessionId: "w1" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(store.get().workers).toEqual(workers);
  expect(reads).toBe(2);

  emit({ type: "machine_event", event: { type: "session_workers", sessionId: "chat" } });
  await vi.advanceTimersByTimeAsync(1000);
  expect(reads).toBe(3);

  leave();
  emit({ type: "session_state", sessionId: "w1" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(reads).toBe(3);
});

it("draws one board of a conversation in full, and the next one when that one goes", () => {
  const [a, b] = [Symbol("a"), Symbol("b")];
  const leaveA = boardStore("chat").join(a, () => {});
  const leaveB = boardStore("chat").join(b, () => {});
  expect(boardStore("chat").get().first).toBe(a);
  leaveA();
  expect(boardStore("chat").get().first).toBe(b);
  leaveB();
});

it("reads once for everything on the page that follows a conversation, until the last leaves", async () => {
  const store = boardStore("chat");
  const leaveButton = store.follow(() => {});
  const leaveBoard = store.join(Symbol(), () => {});
  await vi.advanceTimersByTimeAsync(0);
  expect(reads).toBe(1);
  leaveBoard();
  emit({ type: "session_state", sessionId: "w1" });
  await vi.advanceTimersByTimeAsync(1000);
  expect(reads).toBe(2);
  leaveButton();

  // Hidden for a while and shown again: still the one store everybody else is given.
  const back = store.follow(() => {});
  expect(boardStore("chat")).toBe(store);
  back();
});

/**
 * A closed window's storage goes to the disk (src/closing-window.ts).
 *
 * - Given any window of the app, once it has closed, and not before, its session is told to write
 *   what it holds; the window itself is not asked for anything by then.
 * - Given a window that is only hidden, its page gets a moment to store its words first.
 */
import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";
import {
  HIDDEN_PAGE_MS,
  storeWhenWindowsClose,
  type ClosingWindow,
} from "../src/closing-window.js";

let written: string[] = [];
let open: (name: string) => EventEmitter & { close(): void };

beforeEach(() => {
  const app = new EventEmitter();
  storeWhenWindowsClose(app as never);
  written = [];
  open = (name) => {
    let closed = false;
    const window = Object.assign(new EventEmitter(), {
      get webContents() {
        if (closed) throw new Error("Object has been destroyed");
        return { session: { flushStorageData: () => void written.push(name) } };
      },
      close: () => {
        closed = true;
        window.emit("closed");
      },
    });
    app.emit("browser-window-created", {}, window as unknown as ClosingWindow);
    return window;
  };
});

it("writes what a window's page stored once the window has closed", () => {
  const [first, second] = [open("first"), open("second")];
  second.emit("close");
  expect(written).toEqual([]);
  second.close();
  expect(written).toEqual(["second"]);
  first.close();
  expect(written).toEqual(["second", "first"]);
});

it("writes it a moment after a window was hidden", () => {
  vi.useFakeTimers();
  try {
    open("main").emit("hide");
    vi.advanceTimersByTime(HIDDEN_PAGE_MS - 1);
    expect(written).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(written).toEqual(["main"]);
  } finally {
    vi.useRealTimers();
  }
});

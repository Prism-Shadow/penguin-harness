/**
 * The last step of a quit on macOS (src/last-step.ts): a hard end, and only once nothing is left to
 * be written. A real Electron has its part in scripts/quit-smoke.mjs.
 *
 * - Given the app's session and the built-in browser's, each is told to write, and the answer is yes
 *   once both have.
 * - Given a session that never answers, or fails, the answer is no: Electron's own way out, which
 *   finishes the rest, is left alone.
 * - Given a running download, it is cancelled, and the answer waits for its unfinished file to go;
 *   one that is through is left alone.
 * - Given a zoom Chromium has not written as the window closes, the answer is no. It is yes once
 *   its file has it, and for a page at the normal size without any file.
 * - Given a quit during a restart for an update, or another system, there is no hard end.
 * - Given the hard end, it comes at `quit`, after the listeners that were there before.
 */
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  endAtQuit,
  mayEndHard,
  STORED_WITHIN_MS,
  watchUnwritten,
  type ZoomedPage,
} from "../src/last-step.js";

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-last-step-"));
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(folder, { recursive: true, force: true });
});

/** A session that answers when told to; `orders` is what it was asked for, in order. */
class FakeSession extends EventEmitter {
  readonly orders: string[] = [];
  readonly cookies = { flushStore: async () => void this.orders.push("cookies") };
  answer!: () => void;
  fail!: (err: Error) => void;
  private readonly answered = new Promise<void>((resolve, reject) => {
    this.answer = resolve;
    this.fail = reject;
  });
  flushStorageData() {
    this.orders.push("flush");
  }
  clearStorageData({ origin }: { origin: string }) {
    this.orders.push(`clear ${origin}`);
    return this.answered;
  }
}

/** A download whose file goes away some time after its cancel, as Chromium's does. */
class FakeDownload extends EventEmitter {
  cancelled = false;
  readonly file = path.join(folder, "file.zip");
  constructor() {
    super();
    fs.writeFileSync(this.file, "half of it");
  }
  getSavePath() {
    return this.file;
  }
  cancel() {
    this.cancelled = true;
    this.emit("done", {}, "cancelled");
  }
}

/** One app with its sessions, and what it says about the disk. */
function leaving(count = 1, pages: ZoomedPage[] = []) {
  const app = new EventEmitter();
  const allOnDisk = watchUnwritten(app, () => pages);
  const sessions = Array.from({ length: count }, () => new FakeSession());
  for (const session of sessions) app.emit("session-created", session);
  return { app, sessions, allOnDisk };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

describe("what the pages stored", () => {
  it("is on the disk once every session has answered, the flush before the question", async () => {
    const { sessions, allOnDisk } = leaving(2);
    const answer = vi.fn();
    const asked = allOnDisk().then(answer);
    const orders = ["flush", "cookies", "clear http://nothing.invalid"];
    expect(sessions.map((session) => session.orders)).toEqual([orders, orders]);
    sessions[0]!.answer();
    await settled();
    expect(answer).not.toHaveBeenCalled();
    sessions[1]!.answer();
    await asked;
    expect(answer).toHaveBeenCalledWith(true);
  });

  it("is not taken as written when the storage never answers, or fails", async () => {
    vi.useFakeTimers();
    const silent = leaving().allOnDisk();
    await vi.advanceTimersByTimeAsync(STORED_WITHIN_MS);
    expect(await silent).toBe(false);

    const { sessions, allOnDisk } = leaving();
    sessions[0]!.fail(new Error("no disk"));
    expect(await allOnDisk()).toBe(false);
  });
});

describe("a running download", () => {
  it("is cancelled, and its unfinished file is waited for", async () => {
    const { sessions, allOnDisk } = leaving();
    sessions[0]!.answer();
    const download = new FakeDownload();
    sessions[0]!.emit("will-download", {}, download);
    const answer = vi.fn();
    const asked = allOnDisk().then(answer);
    expect(download.cancelled).toBe(true);
    await settled();
    expect(answer).not.toHaveBeenCalled();
    fs.rmSync(download.file);
    await asked;
    expect(answer).toHaveBeenCalledWith(true);
  });

  it("is left alone once it is through", async () => {
    const { sessions, allOnDisk } = leaving();
    sessions[0]!.answer();
    const download = new FakeDownload();
    sessions[0]!.emit("will-download", {}, download);
    download.emit("done", {}, "completed");
    expect(await allOnDisk()).toBe(true);
    expect(download.cancelled).toBe(false);
    expect(fs.existsSync(download.file)).toBe(true);
  });
});

it("the zoom of a page is on the disk once Chromium's own file has it", async () => {
  let level = 0;
  const page = {
    getURL: () => "http://127.0.0.1:7364/chat/new",
    getZoomLevel: () => level,
    session: { storagePath: folder },
  };
  const { app, sessions, allOnDisk } = leaving(1, [page]);
  sessions[0]!.answer();
  const window = new EventEmitter();
  app.emit("browser-window-created", {}, window);
  const closedAt = (zoom: number) => {
    level = zoom;
    window.emit("close");
    return allOnDisk();
  };
  expect(await closedAt(0)).toBe(true);
  expect(await closedAt(0.5)).toBe(false);
  // As Electron 43 writes it.
  const written = { partition: { per_host_zoom_levels: { 1813: { "127.0.0.1": 0.5 } } } };
  fs.writeFileSync(path.join(folder, "Preferences"), JSON.stringify(written));
  expect(await closedAt(0.5)).toBe(true);
  // Back to the normal size, not written yet either.
  expect(await closedAt(0)).toBe(false);
});

it("a restart for an update, and any other system, keep Electron's own way out", () => {
  expect(mayEndHard({ platform: "darwin", updating: false })).toBe(true);
  expect(mayEndHard({ platform: "darwin", updating: true })).toBe(false);
  expect(mayEndHard({ platform: "win32", updating: false })).toBe(false);
  expect(mayEndHard({ platform: "linux", updating: false })).toBe(false);
});

it("ends the process after the other listeners of the quit", () => {
  const app = new EventEmitter();
  const order: string[] = [];
  app.on("quit", () => order.push("updater"));
  endAtQuit(app, () => order.push("end"));
  app.emit("quit");
  expect(order).toEqual(["updater", "end"]);
});

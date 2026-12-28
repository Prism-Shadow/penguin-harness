/**
 * The app's one downloader and its list (lib/downloads/): what a download goes through from the
 * click to the file, as the list shows it.
 *
 * - Given four downloads at once, three run and keep their own progress; the fourth waits and
 *   starts as soon as one finishes.
 * - Given a cancel mid-transfer, the request is aborted and what was written is thrown away —
 *   nothing is saved — and a Retry starts over from zero.
 * - Given a connection that drops mid-body, the row fails with that reason and keeps the bytes it
 *   had; Retry asks for the rest by `Range` and the saved file is the original, byte for byte.
 * - Given the file changed between the drop and the retry (another `ETag`), the retry starts
 *   over instead of splicing two versions; given a server that serves no ranges, it starts over
 *   too, asking for no range.
 * - Given a 404 or a 413, the row fails with the server's status and code and saves nothing.
 * - Given the save dialog dismissed, nothing is listed and nothing is requested; refused for
 *   another reason, the file is saved the ordinary way instead.
 * - Given the page reloads, a row that was moving or waiting comes back interrupted with nothing
 *   received, a finished one as it was; only the browser's rows are stored.
 * - Given the desktop shell's window, a download is handed to the shell under its row's id as an
 *   absolute URL, the shell's reports drive the row, a landed file opens and shows through the
 *   shell, and a download the app did not start is listed when the shell reports it.
 * - Given the panel closed, a new download opens it again and names itself the row to bring
 *   into view; closing it keeps it closed while the downloads go on, until the next one.
 * - Given a reload, the panel comes back as it was left — open, or closed until the next
 *   download, which opens it on the new page too; in the desktop shell's window a panel left open
 *   opens again once the shell's list arrives.
 * - Given the last row removed, the panel closes with the list.
 * - Letting go of everything (sign-out) stops a moving download and throws its bytes away, empties
 *   the list and hides the panel; in the desktop shell's window each shell download is forgotten,
 *   and a late report about one adds no row.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDownloadManager } from "../src/lib/downloads/download-manager";
import type { DownloadManagerDeps } from "../src/lib/downloads/download-manager";
import type { DownloadSink, SavePicker } from "../src/lib/downloads/download-sinks";
import {
  PANEL_KEY,
  STORAGE_KEY,
  createDownloadsStore,
  restoreDownloads,
  restorePanelOpen,
} from "../src/lib/downloads/download-store";
import type { DownloadItem } from "../src/lib/downloads/download-store";
import type { ShellDownload, ShellDownloads } from "../src/lib/downloads/shell-bridge";
import { apiError, stubFetch } from "./helpers/fetch";
import type { FetchRequest } from "./helpers/fetch";
import { memoryStorage } from "./helpers/storage";
import type { MemoryStorage } from "./helpers/storage";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

/** A sink that keeps what it was given, and says whether the file was put in place. */
class RecordingSink implements DownloadSink {
  data = new Uint8Array(0);
  saved: { name: string; data: string } | null = null;
  discarded = false;
  async begin(offset: number) {
    this.data = this.data.slice(0, offset);
  }
  async write(chunk: Uint8Array) {
    const next = new Uint8Array(this.data.byteLength + chunk.byteLength);
    next.set(this.data);
    next.set(chunk, this.data.byteLength);
    this.data = next;
  }
  async commit(name: string) {
    this.saved = { name, data: text(this.data) };
  }
  async discard() {
    this.discarded = true;
    this.data = new Uint8Array(0);
  }
  async openUrl() {
    return "blob:opened";
  }
}

/** A body that sends `first`, then stays open until the request is aborted or `finish` ends it. */
function heldBody(first: string, signal: AbortSignal | null) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      c.enqueue(bytes(first));
    },
  });
  signal?.addEventListener("abort", () =>
    controller.error(new DOMException("The request was aborted.", "AbortError")),
  );
  return {
    body,
    finish: (rest: string) => {
      controller.enqueue(bytes(rest));
      controller.close();
    },
  };
}

/** A body that sends `first`, then drops: the next read fails as a lost connection does. */
function droppingBody(first: string) {
  let pulls = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulls++ === 0) controller.enqueue(bytes(first));
      else controller.error(new TypeError("network error"));
    },
  });
}

/** A file served the way the download route serves it: whole, or from a `Range` offset. */
function served(content: string, { etag = 'W/"1"', ranges = true } = {}) {
  return (request: FetchRequest, range: string | null): Response => {
    const from = range === null ? 0 : Number(/bytes=(\d+)-/.exec(range)![1]);
    const part = content.slice(from);
    return new Response(part, {
      status: range === null ? 200 : 206,
      headers: {
        "content-length": String(part.length),
        etag,
        "content-type": "text/plain; charset=utf-8",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(request.path.split("/").pop()!)}`,
        ...(ranges ? { "accept-ranges": "bytes" } : {}),
      },
    });
  };
}

/** The Range a request asked for, as the fake sees it. */
const rangeOf = (init: RequestInit | undefined): string | null =>
  (init?.headers as Record<string, string> | undefined)?.Range ?? null;

/** A world: the store, the manager over fakes, its tick, and every sink it was handed. */
function world(
  over: Partial<DownloadManagerDeps> & { storage?: MemoryStorage } = {},
  initial: DownloadItem[] = [],
  panelOpen = false,
) {
  const store = createDownloadsStore(initial, panelOpen);
  const sinks: RecordingSink[] = [];
  let tick: (() => void) | null = null;
  let clock = 0;
  let ids = 0;
  const storage = over.storage ?? memoryStorage();
  const manager = createDownloadManager({
    store,
    storage,
    picker: null,
    memorySink: () => {
      const sink = new RecordingSink();
      sinks.push(sink);
      return sink;
    },
    shell: null,
    openUrl: () => {},
    newId: () => `d${++ids}`,
    now: () => clock,
    every: (_ms, fn) => {
      tick = fn;
      return () => {
        tick = null;
      };
    },
    baseUrl: () => "http://localhost:7300/chat",
    ...over,
  });
  return {
    store,
    manager,
    sinks,
    storage,
    row: (id: string) => store.getState().items.find((item) => item.id === id)!,
    /** Half a second passes and the list is sampled. */
    advance: () => {
      clock += 500;
      tick?.();
    },
  };
}

/** Installs a fetch fake whose handler also sees the Range header. */
function fetchWith(handler: (request: FetchRequest, range: string | null) => Response) {
  const fake = stubFetch();
  const ranges: Array<string | null> = [];
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    const range = rangeOf(init);
    ranges.push(range);
    fake.answer((request) => handler(request, range));
    return real(input, init);
  });
  return { requests: fake.requests, ranges };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the downloader", () => {
  it("runs three at once with their own progress, and starts the fourth when one finishes", async () => {
    const bodies = new Map<string, ReturnType<typeof heldBody>>();
    fetchWith((request) => {
      const held = heldBody(request.path.endsWith("a.txt") ? "aa" : "b", request.signal);
      bodies.set(request.path, held);
      return new Response(held.body, { headers: { "content-length": "4" } });
    });
    const w = world();
    for (const name of ["a.txt", "b.txt", "c.txt", "d.txt"]) {
      await w.manager.start({ url: `/api/files/${name}`, name });
    }
    await vi.waitFor(() => {
      w.advance();
      expect(w.row("d1")).toMatchObject({ state: "running", received: 2, total: 4 });
      expect(w.row("d2")).toMatchObject({ state: "running", received: 1, total: 4 });
    });
    expect(bodies.size).toBe(3);
    expect(w.row("d4").state).toBe("waiting");

    bodies.get("/api/files/a.txt")!.finish("aa");
    await vi.waitFor(() => expect(w.row("d1").state).toBe("done"));
    await vi.waitFor(() => expect(bodies.has("/api/files/d.txt")).toBe(true));
    expect(w.row("d4").state).toBe("running");
    expect(w.sinks[0]!.saved).toEqual({ name: "a.txt", data: "aaaa" });
  });

  it("cancels by aborting the request and throwing away what was written, and a retry starts over", async () => {
    let held: ReturnType<typeof heldBody> | null = null;
    const { ranges } = fetchWith((request) => {
      held = heldBody("half", request.signal);
      return new Response(held.body, {
        headers: { "content-length": "8", "accept-ranges": "bytes" },
      });
    });
    const w = world();
    await w.manager.start({ url: "/api/files/big.bin", name: "big.bin" });
    await vi.waitFor(() => {
      w.advance();
      expect(w.row("d1").received).toBe(4);
    });

    w.manager.cancel("d1");
    await vi.waitFor(() => expect(w.row("d1").state).toBe("cancelled"));
    expect(w.sinks[0]!.discarded).toBe(true);
    expect(w.sinks[0]!.saved).toBeNull();
    expect(w.row("d1").received).toBe(0);

    await w.manager.retry("d1");
    await vi.waitFor(() => expect(ranges).toHaveLength(2));
    expect(ranges[1]).toBeNull();
  });

  it("keeps what arrived when the connection drops, and a retry resumes by range into the same file", async () => {
    const file = "0123456789";
    let first = true;
    const { ranges } = fetchWith((request, range) => {
      if (first) {
        first = false;
        return new Response(droppingBody(file.slice(0, 6)), {
          headers: { "content-length": "10", "accept-ranges": "bytes", etag: 'W/"1"' },
        });
      }
      return served(file)(request, range);
    });
    const w = world();
    await w.manager.start({ url: "/api/files/digits.txt", name: "digits.txt" });
    await vi.waitFor(() => expect(w.row("d1").state).toBe("failed"));
    expect(w.row("d1")).toMatchObject({ received: 6, failure: { code: "network_dropped" } });
    expect(w.sinks[0]!.saved).toBeNull();

    await w.manager.retry("d1");
    await vi.waitFor(() => expect(w.row("d1").state).toBe("done"));
    expect(ranges).toEqual([null, "bytes=6-"]);
    expect(w.sinks[0]!.saved).toEqual({ name: "digits.txt", data: file });
    expect(w.row("d1")).toMatchObject({ received: 10, total: 10 });
  });

  it("starts over when the file changed before the retry, and when the server serves no ranges", async () => {
    for (const changed of [true, false]) {
      let first = true;
      const { ranges } = fetchWith((request, range) => {
        if (first) {
          first = false;
          return new Response(droppingBody("OLD"), {
            headers: {
              "content-length": "6",
              etag: 'W/"old"',
              ...(changed ? { "accept-ranges": "bytes" } : {}),
            },
          });
        }
        return served("NEWNEW", { etag: 'W/"new"', ranges: changed })(request, range);
      });
      const w = world();
      await w.manager.start({ url: "/api/files/f.txt", name: "f.txt" });
      await vi.waitFor(() => expect(w.row("d1").state).toBe("failed"));
      await w.manager.retry("d1");
      await vi.waitFor(() => expect(w.row("d1").state).toBe("done"));
      expect(w.sinks[0]!.saved?.data).toBe("NEWNEW");
      // A changed file is asked for by range first and then whole; no ranges, whole at once.
      expect(ranges).toEqual(changed ? [null, "bytes=3-", null] : [null, null]);
      vi.unstubAllGlobals();
    }
  });

  it("fails a refused download with the server's status and code, and saves nothing", async () => {
    for (const [status, code] of [
      [404, "path_not_found"],
      [413, "file_too_large"],
    ] as const) {
      stubFetch(() => apiError(status, code, "refused"));
      const w = world();
      await w.manager.start({ url: "/api/files/x", name: "x" });
      await vi.waitFor(() => expect(w.row("d1").state).toBe("failed"));
      expect(w.row("d1").failure).toEqual({ status, code, message: "refused" });
      expect(w.sinks[0]!.saved).toBeNull();
    }
  });

  it("lists nothing when the save dialog is dismissed, and saves the ordinary way when it is refused", async () => {
    const fetched = stubFetch();
    const dismissed: SavePicker = () => Promise.reject(new DOMException("no", "AbortError"));
    const w = world({ picker: dismissed });
    await w.manager.start({ url: "/api/files/x", name: "x" });
    expect(w.store.getState().items).toEqual([]);
    expect(fetched.requests).toEqual([]);

    fetchWith(served("ok"));
    const refused: SavePicker = () => Promise.reject(new DOMException("gesture", "SecurityError"));
    const v = world({ picker: refused });
    await v.manager.start({ url: "/api/files/ok.txt", name: "ok.txt" });
    await vi.waitFor(() => expect(v.row("d1").state).toBe("done"));
    expect(v.sinks[0]!.saved).toEqual({ name: "ok.txt", data: "ok" });
  });
});

describe("the panel's open state", () => {
  it("opens a closed panel with a new download, and keeps it closed until the next one", async () => {
    fetchWith(served("x"));
    const w = world();
    await w.manager.start({ url: "/api/files/a", name: "a" });
    expect(w.store.getState()).toMatchObject({ visible: true, latest: "d1" });

    w.store.setState({ visible: false });
    await vi.waitFor(() => expect(w.row("d1").state).toBe("done"));
    expect(w.store.getState().visible).toBe(false);

    await w.manager.start({ url: "/api/files/b", name: "b" });
    expect(w.store.getState()).toMatchObject({ visible: true, latest: "d2" });
  });

  it("comes back across a reload as it was left, closed until the next download opens it", async () => {
    fetchWith(served("x"));
    const first = world();
    await first.manager.start({ url: "/api/files/a", name: "a" });
    await vi.waitFor(() => expect(first.row("d1").state).toBe("done"));
    const reload = () =>
      world(
        { storage: first.storage, newId: () => "next" },
        restoreDownloads(first.storage),
        restorePanelOpen(first.storage),
      );
    expect(reload().store.getState().visible).toBe(true);

    first.store.setState({ visible: false });
    const second = reload();
    expect(second.store.getState()).toMatchObject({ visible: false, latest: null });
    expect(second.store.getState().items).toHaveLength(1);

    await second.manager.start({ url: "/api/files/b", name: "b" });
    expect(second.store.getState().visible).toBe(true);
    expect(first.storage.getItem(PANEL_KEY)).toBe("open");
  });

  it("closes with the list once its last row is removed", async () => {
    fetchWith(served("x"));
    const w = world();
    await w.manager.start({ url: "/api/files/a", name: "a" });
    await vi.waitFor(() => expect(w.row("d1").state).toBe("done"));
    w.manager.remove("d1");
    expect(w.store.getState()).toMatchObject({ items: [], visible: false });
  });
});

describe("letting go of every download", () => {
  it("stops a moving one, throws its bytes away and empties the list", async () => {
    fetchWith((request) => {
      const held = heldBody("abc", request.signal);
      return new Response(held.body, { headers: { "content-length": "9" } });
    });
    const w = world();
    await w.manager.start({ url: "/api/files/moving", name: "moving" });
    await vi.waitFor(() => {
      w.advance();
      expect(w.row("d1").received).toBe(3);
    });
    w.manager.reset();
    expect(w.store.getState()).toMatchObject({ items: [], visible: false });
    await vi.waitFor(() => expect(w.sinks[0]!.discarded).toBe(true));
    expect(w.sinks[0]!.saved).toBeNull();
    expect(w.store.getState().items).toEqual([]);
  });
});

describe("the list across a reload", () => {
  it("brings a moving or waiting row back interrupted with nothing received, and a finished one as it was", async () => {
    fetchWith((request) => {
      const held = heldBody("abc", request.signal);
      return new Response(held.body, { headers: { "content-length": "9" } });
    });
    const w = world();
    await w.manager.start({ url: "/api/files/moving", name: "moving" });
    await vi.waitFor(() => {
      w.advance();
      expect(w.row("d1").received).toBe(3);
    });
    const stored = JSON.parse(w.storage.getItem(STORAGE_KEY)!) as Array<Record<string, unknown>>;
    expect(stored[0]).not.toHaveProperty("speed");

    const finished: DownloadItem = {
      ...w.row("d1"),
      id: "old",
      state: "done",
      received: 9,
      total: 9,
      openable: true,
    };
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify([...stored, finished]),
    });
    const restored = restoreDownloads(storage);
    expect(restored.map((row) => [row.name, row.state, row.received])).toEqual([
      ["moving", "interrupted", 0],
      ["moving", "done", 9],
    ]);
    // The bytes that could open it stayed with the page that saved them.
    expect(restored[1]!.openable).toBe(false);
    // A download died with that page: the panel opens to offer its retry, even left closed.
    expect(createDownloadsStore(restored, false).getState().visible).toBe(true);
  });
});

describe("in the desktop shell's window", () => {
  function fakeShell() {
    const started: Array<[string, string]> = [];
    const acts: Array<[string, string]> = [];
    let listener: ((download: ShellDownload) => void) | null = null;
    const shell: ShellDownloads = {
      list: async () => [],
      onUpdate: (fn) => {
        listener = fn;
        return () => {};
      },
      start: (id, url) => started.push([id, url]),
      act: (id, action) => acts.push([id, action]),
    };
    return { shell, started, acts, report: (download: ShellDownload) => listener?.(download) };
  }

  it("hands the shell an absolute URL under the row's id, follows its reports, and opens through it", async () => {
    const fetched = stubFetch();
    const s = fakeShell();
    const w = world({ shell: s.shell });
    await w.manager.start({ url: "/server/m1/api/files/a.zip", name: "a.zip" });
    expect(s.started).toEqual([["d1", "http://localhost:7300/server/m1/api/files/a.zip"]]);
    expect(fetched.requests).toEqual([]);

    const base = { id: "d1", url: s.started[0]![1], name: "a (1).zip", total: 10 };
    s.report({ ...base, state: "running", received: 4 });
    expect(w.row("d1")).toMatchObject({ state: "running", received: 4, total: 10 });
    s.report({ ...base, state: "done", received: 10 });
    expect(w.row("d1")).toMatchObject({
      state: "done",
      name: "a (1).zip",
      openable: true,
      revealable: true,
    });
    await w.manager.open("d1");
    w.manager.reveal("d1");
    w.manager.remove("d1");
    expect(s.acts).toEqual([
      ["d1", "open"],
      ["d1", "show"],
      ["d1", "forget"],
    ]);
  });

  it("forgets every shell download on letting go, and adds no row for a late report", async () => {
    const s = fakeShell();
    const w = world({ shell: s.shell });
    await w.manager.start({ url: "/api/files/a.zip", name: "a.zip" });
    const base = { id: "d1", url: s.started[0]![1], name: "a.zip", total: 10 };
    s.report({ ...base, state: "running", received: 4 });
    w.manager.reset();
    expect(s.acts).toEqual([["d1", "forget"]]);
    s.report({ ...base, state: "cancelled", received: 4 });
    expect(w.store.getState().items).toEqual([]);
  });

  it("opens a panel left open once the shell's list arrives, and leaves a closed one closed", async () => {
    const landed: ShellDownload = {
      id: "shell-1",
      url: "http://localhost:7300/x.csv",
      name: "x.csv",
      state: "done",
      received: 1,
      total: 1,
    };
    const listing = (panelWasOpen: boolean) => {
      const s = fakeShell();
      return world({ shell: { ...s.shell, list: async () => [landed] }, panelWasOpen });
    };
    const open = listing(true);
    await vi.waitFor(() => expect(open.store.getState().items).toHaveLength(1));
    expect(open.store.getState().visible).toBe(true);
    const closed = listing(false);
    await vi.waitFor(() => expect(closed.store.getState().items).toHaveLength(1));
    expect(closed.store.getState().visible).toBe(false);
  });

  it("lists a download the app did not start once the shell reports it", () => {
    const s = fakeShell();
    const w = world({ shell: s.shell });
    s.report({
      id: "shell-1",
      url: "http://localhost:7300/x.csv",
      name: "x.csv",
      state: "running",
      received: 1,
      total: 0,
    });
    expect(w.row("shell-1")).toMatchObject({ engine: "shell", name: "x.csv", total: null });
    expect(w.store.getState().visible).toBe(true);
  });
});

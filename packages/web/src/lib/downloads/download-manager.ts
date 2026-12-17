/**
 * The one downloader every download in the app goes through: the Files panel's download button
 * and menu, every zip export, a Trace file. It keeps the list (download-store.ts), runs at most
 * {@link CONCURRENT_DOWNLOADS} transfers at once and queues the rest as "waiting" — over a link to
 * a remote machine each stream takes a slot of that link — and offers each row its actions:
 * cancel, retry, open, show in folder, remove.
 *
 * Two machineries move the bytes, and the list does not care which:
 *
 * - In a browser, the page itself: `fetch`, then the body read chunk by chunk and counted
 *   against `Content-Length`, into the file the user picked in the save dialog or, without one,
 *   into memory (download-sinks.ts). Cancel aborts the request and throws away what was written.
 *   A failed transfer keeps what it received; when the server said it serves ranges
 *   (`Accept-Ranges: bytes`), Retry asks for `Range: bytes=<received>-` and goes on, unless the
 *   file's version (`ETag`) changed in between, in which case it starts over — splicing two
 *   versions would make a file that never existed. Without ranges, Retry starts over.
 * - In the desktop shell's window, the shell (shell-bridge.ts): the page hands over the URL and
 *   mirrors what the shell reports.
 *
 * The save dialog must open inside the click that asked for the download (browsers allow it only
 * during a user gesture), so `start` and `retry` call it before anything else, synchronously.
 */
import { ApiError } from "../../api/client";
import { DownloadMeter } from "./download-meter";
import { FileSink, openableType } from "./download-sinks";
import type { DownloadSink, SavePicker } from "./download-sinks";
import { FINISHED, storeDownloads, storePanelOpen } from "./download-store";
import type { DownloadFailure, DownloadItem, DownloadsStore } from "./download-store";
import type { ShellDownload, ShellDownloads } from "./shell-bridge";

/** Transfers running at once; the rest wait their turn. */
export const CONCURRENT_DOWNLOADS = 3;
/** How often a running transfer's figures reach the list. */
export const SAMPLE_MS = 500;

/** What a surface asks to download. */
export interface DownloadRequest {
  /** The URL as the app built it: relative, and carrying the machine prefix when it has one. */
  url: string;
  /** The file's name as far as the caller knows it; the server's `Content-Disposition` wins. */
  name: string;
}

export interface DownloadManagerDeps {
  store: DownloadsStore;
  storage: Pick<Storage, "setItem"> | null;
  /** The save dialog; null where the browser has none. */
  picker: SavePicker | null;
  /** A sink for a download that has no picked file (download-sinks.ts MemorySink). */
  memorySink: () => DownloadSink;
  shell: ShellDownloads | null;
  /** Shows a landed file's URL in a new tab. */
  openUrl: (url: string) => void;
  newId: () => string;
  now: () => number;
  /** Calls `tick` every `ms` until the returned function is called. */
  every: (ms: number, tick: () => void) => () => void;
  /** Where relative URLs resolve (the shell needs absolute ones). */
  baseUrl: () => string;
  /**
   * The panel was open when the last page left. The browser's restored list already opened it
   * (createDownloadsStore); the shell's list arrives later, and opens it then.
   */
  panelWasOpen?: boolean;
}

/** The live half of a browser download, which the store cannot hold. */
interface Transfer {
  sink: DownloadSink;
  controller: AbortController | null;
  cancelled: boolean;
  /** The version the bytes received so far belong to. */
  etag: string | null;
  /** The server serves byte ranges for this file. */
  ranges: boolean;
  contentType: string | null;
  received: number;
  /** The next run goes on from `received` rather than from zero. */
  resume: boolean;
  meter: DownloadMeter | null;
}

/** The failure codes the page itself assigns (no server answer behind them). */
export const NETWORK_DROPPED = "network_dropped";
export const SAVE_FAILED = "save_failed";

class SinkError extends Error {}

const isAbort = (err: unknown): boolean =>
  err instanceof DOMException ? err.name === "AbortError" : (err as Error)?.name === "AbortError";

/** The file name the server put in `Content-Disposition`, if any. */
function dispositionName(res: Response): string | null {
  const header = res.headers.get("content-disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded !== undefined) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return null;
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1] ?? null;
}

/** A refusal's reason, from the error body the API answers with. */
async function failureOf(res: Response): Promise<DownloadFailure> {
  const body = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  return {
    status: res.status,
    code: body?.error?.code ?? `http_${res.status}`,
    message: body?.error?.message ?? res.statusText,
  };
}

/** A failure as the API client would have thrown it, for the localized wording (apiErrorText). */
export function failureError(failure: DownloadFailure): ApiError {
  return new ApiError(failure.status ?? 0, failure.code, failure.message);
}

export function createDownloadManager(deps: DownloadManagerDeps) {
  const { store, shell } = deps;
  const transfers = new Map<string, Transfer>();
  let stopTicker: (() => void) | null = null;
  const shellMeters = new Map<string, DownloadMeter>();
  /** Shell downloads this page let go of (sign-out): a late report about one adds no row. */
  const forgotten = new Set<string>();

  const item = (id: string): DownloadItem | undefined =>
    store.getState().items.find((entry) => entry.id === id);
  const patch = (id: string, change: Partial<DownloadItem>): void =>
    store.setState((s) => ({
      items: s.items.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
    }));

  // The browser's rows outlive the page (download-store.ts); the shell keeps its own. Whether the
  // panel is open outlives it in both.
  {
    let last = store.getState();
    store.subscribe((s) => {
      if (shell === null && s.items !== last.items) storeDownloads(deps.storage, s.items);
      if (s.visible !== last.visible) storePanelOpen(deps.storage, s.visible);
      last = s;
    });
  }

  /** A new row, newest first; the panel opens (again, if it was closed) and brings it into view. */
  function announce(entry: DownloadItem): void {
    store.setState((s) => ({ items: [entry, ...s.items], visible: true, latest: entry.id }));
  }

  function row(id: string, request: DownloadRequest, engine: DownloadItem["engine"]): DownloadItem {
    return {
      id,
      url: request.url,
      name: request.name,
      state: "waiting",
      received: 0,
      total: null,
      speed: null,
      remaining: null,
      failure: null,
      engine,
      openable: false,
      revealable: false,
      createdAt: deps.now(),
    };
  }

  /** Starts waiting rows, oldest first, while there is a free slot. */
  function pump(): void {
    const items = store.getState().items;
    let running = items.filter((entry) => entry.state === "running").length;
    const waiting = items.filter((entry) => entry.state === "waiting").reverse();
    for (const next of waiting) {
      if (running >= CONCURRENT_DOWNLOADS) break;
      running += 1;
      if (next.engine === "shell") {
        patch(next.id, { state: "running", received: 0, failure: null });
        shellMeters.set(next.id, new DownloadMeter(0, deps.now()));
        shell?.start(next.id, new URL(next.url, deps.baseUrl()).href);
      } else {
        void runBrowser(next.id);
      }
    }
  }

  /** Samples every running browser transfer into the list, while any runs. */
  function tick(): void {
    let any = false;
    for (const [id, transfer] of transfers) {
      const entry = item(id);
      if (entry?.state !== "running" || transfer.meter === null) continue;
      any = true;
      const { speed, remaining } = transfer.meter.read(transfer.received, deps.now(), entry.total);
      patch(id, { received: transfer.received, speed, remaining });
    }
    if (!any) {
      stopTicker?.();
      stopTicker = null;
    }
  }

  async function runBrowser(id: string): Promise<void> {
    const transfer = transfers.get(id);
    const entry = item(id);
    if (transfer === undefined || entry === undefined) return;
    const controller = new AbortController();
    transfer.controller = controller;
    transfer.cancelled = false;
    let offset = transfer.resume ? transfer.received : 0;
    transfer.resume = false;
    patch(id, { state: "running", failure: null, speed: null, remaining: null, received: offset });
    transfer.received = offset;
    transfer.meter = new DownloadMeter(offset, deps.now());
    stopTicker ??= deps.every(SAMPLE_MS, tick);
    try {
      for (let restarted = false; ; restarted = true) {
        const res = await fetch(entry.url, {
          signal: controller.signal,
          cache: "no-store",
          ...(offset > 0 ? { headers: { Range: `bytes=${offset}-` } } : {}),
        });
        // A resume the file no longer matches: it changed (another version), or shrank under
        // the offset. Start over rather than splice.
        const stale =
          offset > 0 &&
          (res.status === 416 || (res.status === 206 && res.headers.get("etag") !== transfer.etag));
        if (stale && !restarted) {
          await res.body?.cancel().catch(() => undefined);
          offset = 0;
          continue;
        }
        if (!res.ok) {
          patch(id, {
            state: "failed",
            failure: await failureOf(res),
            speed: null,
            remaining: null,
          });
          return;
        }
        if (res.status !== 206) offset = 0;
        transfer.etag = res.headers.get("etag");
        transfer.ranges = res.headers.get("accept-ranges") === "bytes";
        transfer.contentType = res.headers.get("content-type");
        const length = res.headers.get("content-length");
        const total = length !== null && /^\d+$/.test(length) ? offset + Number(length) : null;
        const name =
          (transfer.sink instanceof FileSink ? null : dispositionName(res)) ?? entry.name;
        await transfer.sink.begin(offset).catch((err: unknown) => {
          throw new SinkError(String(err));
        });
        transfer.received = offset;
        patch(id, { total, name, received: offset });
        if (res.body !== null) {
          const reader = res.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            await transfer.sink.write(value).catch((err: unknown) => {
              throw new SinkError(String(err));
            });
            transfer.received += value.byteLength;
          }
        }
        // The body ended before the length it promised: the connection dropped quietly.
        if (total !== null && transfer.received < total)
          throw new TypeError("The body ended short.");
        await transfer.sink.commit(name).catch((err: unknown) => {
          throw new SinkError(String(err));
        });
        patch(id, {
          state: "done",
          received: transfer.received,
          total: total ?? transfer.received,
          speed: null,
          remaining: null,
          openable: openableType(transfer.contentType) !== null,
        });
        return;
      }
    } catch (err) {
      if (transfer.cancelled || isAbort(err)) {
        await transfer.sink.discard();
        transfer.received = 0;
        patch(id, { state: "cancelled", received: 0, speed: null, remaining: null });
        return;
      }
      const sinkFailed = err instanceof SinkError;
      if (sinkFailed) await transfer.sink.discard();
      if (sinkFailed) transfer.received = 0;
      patch(id, {
        state: "failed",
        received: transfer.received,
        speed: null,
        remaining: null,
        failure: {
          status: null,
          code: sinkFailed ? SAVE_FAILED : NETWORK_DROPPED,
          message: err instanceof Error ? err.message : String(err),
        },
      });
    } finally {
      transfer.controller = null;
      pump();
    }
  }

  /**
   * Picks where a browser download goes. The dialog opens before the first `await`, inside the
   * click. Resolves to null when the user dismissed it — nothing is downloaded then.
   */
  function pickSink(name: string): Promise<{ sink: DownloadSink; name: string } | null> {
    const picking = deps.picker?.({ suggestedName: name }) ?? null;
    if (picking === null) return Promise.resolve({ sink: deps.memorySink(), name });
    return picking.then(
      (handle) => ({ sink: new FileSink(handle), name: handle.name || name }),
      (err: unknown) =>
        // Dismissed: the user said no. Refused (no gesture left, a blocked folder): save the
        // ordinary way instead.
        isAbort(err) ? null : { sink: deps.memorySink(), name },
    );
  }

  function adoptShell(download: ShellDownload, announced: boolean): void {
    if (forgotten.has(download.id)) return;
    const known = item(download.id);
    const state = download.state;
    const meter = shellMeters.get(download.id);
    const reading =
      state === "running" && meter !== undefined
        ? meter.read(download.received, deps.now(), download.total > 0 ? download.total : null)
        : { speed: null, remaining: null };
    if (state === "running" && meter === undefined) {
      shellMeters.set(download.id, new DownloadMeter(download.received, deps.now()));
    }
    if (state !== "running") shellMeters.delete(download.id);
    const change: Partial<DownloadItem> = {
      name: download.name || known?.name || download.url,
      state,
      received: download.received,
      total: download.total > 0 ? download.total : null,
      speed: reading.speed,
      remaining: reading.remaining,
      failure:
        state === "failed"
          ? { status: null, code: NETWORK_DROPPED, message: download.reason ?? "" }
          : null,
      openable: state === "done",
      revealable: state === "done",
    };
    if (known !== undefined) {
      patch(download.id, change);
      return;
    }
    const entry = { ...row(download.id, { url: download.url, name: "" }, "shell"), ...change };
    if (announced) announce(entry);
    else store.setState((s) => ({ items: [...s.items, entry] }));
  }

  /**
   * A stopped browser row back in the queue. A transfer that failed on a server serving ranges
   * goes on from the bytes it kept; a cancelled one threw its bytes away, and starts over.
   */
  function requeue(id: string): void {
    const transfer = transfers.get(id)!;
    const entry = item(id)!;
    transfer.resume = entry.state === "failed" && transfer.ranges && transfer.received > 0;
    if (!transfer.resume) transfer.received = 0;
    patch(id, { state: "waiting", failure: null, received: transfer.received });
    pump();
  }

  function remove(id: string): void {
    const entry = item(id);
    if (entry === undefined || !FINISHED.has(entry.state)) return;
    transfers.delete(id);
    shellMeters.delete(id);
    if (entry.engine === "shell") shell?.act(id, "forget");
    store.setState((s) => {
      const items = s.items.filter((other) => other.id !== id);
      return { items, visible: s.visible && items.length > 0 };
    });
  }

  if (shell !== null) {
    // What the shell held before this page loaded comes back quietly; anything new is announced.
    void shell
      .list()
      .then((list) => {
        for (const download of list) adoptShell(download, false);
        if (deps.panelWasOpen === true && store.getState().items.length > 0) {
          store.setState({ visible: true });
        }
      })
      .catch(() => undefined);
    shell.onUpdate((download) => {
      adoptShell(download, true);
      if (download.state !== "running") pump();
    });
  }

  return {
    /**
     * Downloads one file; resolves once it is listed, to its row's id — or to null when the save
     * dialog was dismissed, and nothing is downloaded.
     */
    start(request: DownloadRequest): Promise<string | null> {
      if (shell !== null) {
        const id = deps.newId();
        announce(row(id, request, "shell"));
        pump();
        return Promise.resolve(id);
      }
      const picked = pickSink(request.name);
      return picked.then((choice) => {
        if (choice === null) return null;
        const id = deps.newId();
        transfers.set(id, {
          sink: choice.sink,
          controller: null,
          cancelled: false,
          etag: null,
          ranges: false,
          contentType: null,
          received: 0,
          resume: false,
          meter: null,
        });
        announce(row(id, { ...request, name: choice.name }, "browser"));
        pump();
        return id;
      });
    },

    cancel(id: string): void {
      const entry = item(id);
      if (entry === undefined) return;
      if (entry.state === "waiting") {
        patch(id, { state: "cancelled" });
        return;
      }
      if (entry.state !== "running") return;
      if (entry.engine === "shell") {
        shell?.act(id, "cancel");
        return;
      }
      const transfer = transfers.get(id);
      if (transfer === undefined) return;
      transfer.cancelled = true;
      transfer.controller?.abort();
    },

    /** Starts a stopped row again; a browser row whose file is gone asks where to save anew. */
    retry(id: string): Promise<void> {
      const entry = item(id);
      if (entry === undefined || !FINISHED.has(entry.state) || entry.state === "done") {
        return Promise.resolve();
      }
      if (entry.engine === "shell") {
        // Not started yet by the shell (cancelled while waiting): queue it as new.
        if (entry.state === "cancelled" && entry.received === 0 && !shellMeters.has(id)) {
          patch(id, { state: "waiting", failure: null });
          pump();
        } else {
          shell?.act(id, "retry");
        }
        return Promise.resolve();
      }
      if (transfers.has(id)) {
        requeue(id);
        return Promise.resolve();
      }
      // After a reload: the file handle and the bytes are gone, so this is a new transfer.
      return pickSink(entry.name).then((choice) => {
        if (choice === null) return;
        transfers.set(id, {
          sink: choice.sink,
          controller: null,
          cancelled: false,
          etag: null,
          ranges: false,
          contentType: null,
          received: 0,
          resume: false,
          meter: null,
        });
        patch(id, { name: choice.name, received: 0 });
        requeue(id);
      });
    },

    open(id: string): Promise<void> {
      const entry = item(id);
      if (entry?.state !== "done" || !entry.openable) return Promise.resolve();
      if (entry.engine === "shell") {
        shell?.act(id, "open");
        return Promise.resolve();
      }
      const transfer = transfers.get(id);
      const type = openableType(transfer?.contentType ?? null);
      if (transfer === undefined || type === null) return Promise.resolve();
      return transfer.sink.openUrl(type).then(
        (url) => {
          if (url !== null) deps.openUrl(url);
        },
        () => undefined,
      );
    },

    reveal(id: string): void {
      const entry = item(id);
      if (entry?.engine === "shell" && entry.revealable) shell?.act(id, "show");
    },

    remove,

    clearFinished(): void {
      for (const entry of store.getState().items) {
        if (FINISHED.has(entry.state)) remove(entry.id);
      }
    },

    /**
     * Lets go of every download, the moving ones stopped (sign-out): the list is empty and the
     * panel gone. The shell is told to forget each of its own, which stops a running one.
     */
    reset(): void {
      for (const entry of store.getState().items) {
        if (entry.engine !== "shell") continue;
        forgotten.add(entry.id);
        shell?.act(entry.id, "forget");
      }
      for (const transfer of transfers.values()) {
        transfer.cancelled = true;
        transfer.controller?.abort();
      }
      transfers.clear();
      shellMeters.clear();
      store.setState({ items: [], visible: false, latest: null });
    },
  };
}

export type DownloadManager = ReturnType<typeof createDownloadManager>;

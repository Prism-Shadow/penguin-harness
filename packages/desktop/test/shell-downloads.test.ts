/**
 * The main process's downloads (shell-downloads.ts): what Chromium's downloads become, and what
 * the main window's page may do with them.
 *
 * - Given the page asks for a URL on its own origin, Chromium is asked to download it; when the
 *   download arrives it lands in the Downloads folder, numbered when the name is taken, and the
 *   page is told about it under the id it asked with.
 * - Given a download the page did not ask for (a link in a workbench), it lands the same way and
 *   is reported under an id of the shell's own; a `blob:` save is left to Electron.
 * - Progress reaches the page at most four times a second, and the end of a download at once.
 * - A landed file opens and shows in the file manager by its saved path; a running one cancels; a
 *   failed one that cannot resume is downloaded again under the same id; a forgotten one is gone
 *   from the list, and a running one forgotten (its user signed out) is stopped first.
 * - Given a message from another page, or a URL off the page's origin, nothing is downloaded and
 *   nothing is acted on; an id the shell does not hold names nothing.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOWNLOAD_CHANNEL, createShellDownloads, freePath } from "../src/shell-downloads.js";
import type {
  DownloadIpcEvent,
  ElectronDownloadItem,
  ShellDownload,
} from "../src/shell-downloads.js";

const DIR = path.join("/home", "u", "Downloads");
const ORIGIN = "http://localhost:7300";

/** A download as Chromium hands it over, whose progress and end the test drives. */
function fakeItem(url: string, filename: string, total = 100) {
  const listeners: {
    updated?: (e: unknown, s: string) => void;
    done?: (e: unknown, s: string) => void;
  } = {};
  const item = {
    savePath: "",
    received: 0,
    calls: [] as string[],
    resumable: false,
    getURL: () => url,
    getURLChain: () => [url],
    getFilename: () => filename,
    setSavePath: (p: string) => {
      item.savePath = p;
    },
    getReceivedBytes: () => item.received,
    getTotalBytes: () => total,
    canResume: () => item.resumable,
    resume: () => item.calls.push("resume"),
    cancel: () => item.calls.push("cancel"),
    on: (_event: "updated", fn: (e: unknown, s: "progressing" | "interrupted") => void) => {
      listeners.updated = fn as (e: unknown, s: string) => void;
    },
    once: (
      _event: "done",
      fn: (e: unknown, s: "completed" | "cancelled" | "interrupted") => void,
    ) => {
      listeners.done = fn as (e: unknown, s: string) => void;
    },
    progress: (received: number) => {
      item.received = received;
      listeners.updated?.({}, "progressing");
    },
    end: (state: "completed" | "cancelled" | "interrupted") => listeners.done?.({}, state),
  };
  return item satisfies ElectronDownloadItem;
}

function world(taken: string[] = []) {
  let clock = 0;
  let willDownload: ((e: unknown, item: ElectronDownloadItem, wc: unknown) => void) | null = null;
  const on = new Map<string, (event: DownloadIpcEvent, ...args: unknown[]) => void>();
  const handle = new Map<string, (event: DownloadIpcEvent, ...args: unknown[]) => unknown>();
  const sent: ShellDownload[] = [];
  const downloaded: string[] = [];
  const opened: string[] = [];
  const shown: string[] = [];
  const log: string[] = [];
  const webContents = {
    send: (channel: string, download: ShellDownload) => {
      if (channel === DOWNLOAD_CHANNEL.update) sent.push(download);
    },
    downloadURL: (url: string) => downloaded.push(url),
    getURL: () => `${ORIGIN}/chat/s1`,
  };
  createShellDownloads({
    session: { on: (_event, fn) => (willDownload = fn) },
    ipc: {
      on: (channel, fn) => on.set(channel, fn),
      handle: (channel, fn) => handle.set(channel, fn),
    },
    currentWindow: () => ({ webContents, isDestroyed: () => false }),
    downloadsDir: () => DIR,
    exists: (file) => taken.includes(path.basename(file)),
    openPath: async (file) => {
      opened.push(file);
      return "";
    },
    showItemInFolder: (file) => shown.push(file),
    log: (line) => log.push(line),
    now: () => clock,
  });
  const page = { sender: webContents };
  return {
    sent,
    downloaded,
    opened,
    shown,
    log,
    arrive: (item: ReturnType<typeof fakeItem>) => willDownload!({}, item, webContents),
    start: (id: string, url: string, from: DownloadIpcEvent = page) =>
      on.get(DOWNLOAD_CHANNEL.start)!(from, id, url),
    act: (id: string, action: string, from: DownloadIpcEvent = page) =>
      on.get(DOWNLOAD_CHANNEL.act)!(from, id, action),
    list: (from: DownloadIpcEvent = page) => handle.get(DOWNLOAD_CHANNEL.list)!(from),
    pass: (ms: number) => {
      clock += ms;
    },
  };
}

describe("the shell's downloads", () => {
  it("downloads what the page asks for into the Downloads folder, numbered when the name is taken, under the page's id", () => {
    const w = world(["report.pdf"]);
    w.start("d1", `${ORIGIN}/api/files/report.pdf`);
    expect(w.downloaded).toEqual([`${ORIGIN}/api/files/report.pdf`]);

    const item = fakeItem(`${ORIGIN}/api/files/report.pdf`, "report.pdf");
    w.arrive(item);
    expect(item.savePath).toBe(path.join(DIR, "report (1).pdf"));
    expect(w.sent.at(-1)).toMatchObject({ id: "d1", name: "report (1).pdf", state: "running" });
  });

  it("lands a download the page did not ask for the same way under the shell's own id, and leaves a blob save alone", () => {
    const w = world();
    const link = fakeItem(`${ORIGIN}/workbench/export.csv`, "export.csv");
    w.arrive(link);
    expect(link.savePath).toBe(path.join(DIR, "export.csv"));
    expect(w.sent.at(-1)).toMatchObject({ id: "shell-1", name: "export.csv" });

    const blob = fakeItem("blob:http://localhost:7300/1234", "a.zip");
    w.arrive(blob);
    expect(blob.savePath).toBe("");
    expect(w.sent).toHaveLength(1);
  });

  it("tells the page about progress at most four times a second, and about the end at once", () => {
    const w = world();
    const item = fakeItem(`${ORIGIN}/x.bin`, "x.bin");
    w.arrive(item);
    w.pass(300);
    item.progress(10);
    item.progress(20);
    w.pass(100);
    item.progress(30);
    w.pass(200);
    item.progress(40);
    item.received = 100;
    item.end("completed");
    expect(w.sent.map((d) => [d.state, d.received])).toEqual([
      ["running", 0],
      ["running", 10],
      ["running", 40],
      ["done", 100],
    ]);
  });

  it("opens and shows a landed file by its path, cancels a running one, downloads a dead one again, and forgets, stopping a running one", () => {
    const w = world();
    const landed = fakeItem(`${ORIGIN}/a.txt`, "a.txt");
    w.arrive(landed);
    landed.end("completed");
    w.act("shell-1", "open");
    w.act("shell-1", "show");
    expect(w.opened).toEqual([path.join(DIR, "a.txt")]);
    expect(w.shown).toEqual([path.join(DIR, "a.txt")]);

    const running = fakeItem(`${ORIGIN}/b.txt`, "b.txt");
    w.arrive(running);
    w.act("shell-2", "cancel");
    expect(running.calls).toEqual(["cancel"]);

    running.end("interrupted");
    w.act("shell-2", "retry");
    expect(w.downloaded).toEqual([`${ORIGIN}/b.txt`]);
    const again = fakeItem(`${ORIGIN}/b.txt`, "b.txt");
    w.arrive(again);
    expect(w.sent.at(-1)).toMatchObject({ id: "shell-2", state: "running" });

    w.act("shell-1", "forget");
    expect((w.list() as ShellDownload[]).map((d) => d.id)).toEqual(["shell-2"]);
    w.act("shell-2", "forget");
    expect(again.calls).toEqual(["cancel"]);
    expect(w.list()).toEqual([]);
  });

  it("does nothing for another page, a URL off the page's origin, or an id it does not hold", () => {
    const w = world();
    const stranger = { sender: {} };
    w.start("d1", `${ORIGIN}/api/files/a`, stranger);
    w.start("d2", "https://elsewhere.test/file.zip");
    expect(w.downloaded).toEqual([]);

    const item = fakeItem(`${ORIGIN}/a`, "a");
    w.arrive(item);
    item.end("completed");
    w.act("shell-1", "open", stranger);
    w.act("nope", "open");
    expect(w.opened).toEqual([]);
    expect(w.list(stranger)).toEqual([]);
    // Each refusal by sender or origin is logged: two starts, the act and the list.
    expect(w.log).toHaveLength(4);
  });
});

describe("freePath", () => {
  it("keeps a free name, and numbers a taken one before its extension", () => {
    expect(freePath(DIR, "a.tar", () => false)).toBe(path.join(DIR, "a.tar"));
    const taken = new Set(["a.tar", "a (1).tar"]);
    expect(freePath(DIR, "a.tar", (f) => taken.has(path.basename(f)))).toBe(
      path.join(DIR, "a (2).tar"),
    );
  });
});

/** @vitest-environment jsdom */
/**
 * A terminal that leaves the screen (terminal-view-pool.tsx), driven through the terminal panel with
 * the views' own xterm; the servers are faked at `fetch`, the streams at the module's own opener.
 *
 * - Given a shell's panel leaves the screen and comes back, it is the same screen on the same
 *   stream: nothing attaches a second time, also when others came and went between.
 * - Given more shells have left the screen than are kept, the one that left first is let go, its
 *   stream closed; it attaches anew when it is shown again. A change of tab lets none go.
 * - Given a shell ends while it is off screen, the panel that comes back lists it, says that it
 *   ended, and starts nothing in its place; its × drops it without asking or writing.
 * - Given it was killed under a full-screen program, that program's screen stays, and its last row
 *   says so and by which signal, with nothing left of what stood there.
 * - Given such a shell has been looked at, it is gone the next time: the panel says that the one
 *   that was open has ended, and starts none by itself, however often one comes back.
 * - Given a conversation is archived or deleted, its shell's view goes with it: at once when it was
 *   off screen, and when it leaves the screen otherwise. Another conversation's stays.
 * - Given the server restarts and no longer has the shell, its view goes too; the panel that comes
 *   back does not show a screen that nothing answers, but says that the shell has ended.
 * - Given a program asks the terminal something, it is answered on screen; asked off screen, the
 *   view that comes back sends no late answer.
 * - Given a program copies something, that reaches the clipboard on screen; copied off screen, it
 *   does not take the place of what the reader has copied since.
 * - Given a shell wrote off screen and its panel has another size when it comes back, that is read
 *   at the size it was written for, and the shell hears of the new one after it.
 * - Given its panel leaves in the middle of a drag, it settles at the size it left with, also after
 *   what was written meanwhile, and its scrollback has the usual limit again.
 * - Given the page takes another theme while a terminal is on screen, the terminal takes its colours
 *   with it, however late the page gets them.
 * - Given the reader leaves and is back before the page has faded, the terminal has the keyboard
 *   again if it had it, before the message box asks for it.
 * - Given the link of the shell on screen goes down, the panel says so after a second, beside its
 *   tabs, and no longer once the shell has got what was typed meanwhile. Where the mouse
 *   was meanwhile is not told to a program later; whether the terminal has the keyboard is.
 * - Given a shell ends on screen, or by its own ×, nothing is said about it later.
 */
import type { Terminal as XTerminal } from "@xterm/xterm";
import { Fragment, StrictMode, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as dock from "@prismshadow/penguin-library-session/web/dock/dock-state";
import * as terminal from "@prismshadow/penguin-library-session/web/dock/dock-terminal";
import { releaseSessionCache } from "@prismshadow/penguin-library-session/web/lib/session-cache-release";
import { DockPanelProvider } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import type { DockPanelHandle } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import { AuthProvider, PageArrival, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import {
  click,
  mount,
  run,
  settle,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchRequest,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { TerminalOpcode, encodeFrame } from "../terminal-frames";
import { killTerminal, refreshTerminals } from "../terminal-list";
import { TerminalPanel } from "../terminal-panel";
import { RESIZE_SETTLE_MS } from "../terminal-view";
import { setTerminalStreamOpener } from "../terminal-stream";
import { KEPT_VIEWS, TerminalDockRuntime } from "../terminal-view-pool";

interface Stream {
  id: string;
  closed: boolean;
  /** Text the page sent as input. */
  typed: string[];
  /** The columns the page told the shell, in order. */
  told: number[];
  /** How often the page asked whether the link is alive. */
  asked: number;
  print(text: string): void;
  end(code: number, signal?: number): void;
  /** The link goes down. */
  drop(): void;
  /** The server answers the attach. */
  open(): void;
}

let streams: Stream[] = [];
/** Whether the server answers an attach by itself. */
let answers = true;
/** Shell id → its conversation, as the server has them. */
const shells = new Map<string, string>();
let server: FakeFetch;

const info = (id: string) => ({
  id,
  seq: 1,
  name: `sh-${id}`,
  cwd: "/work",
  alive: true,
  sessionId: shells.get(id),
});

function answer({ path, method }: FetchRequest): Response {
  if (path === "/api/terminals" && method === "GET")
    return json({ terminals: [...shells.keys()].map(info) });
  const id = /^\/api\/terminals\/([^/]+)$/.exec(path)?.[1];
  if (id === undefined || !shells.has(id)) return apiError(404, "terminal_not_found");
  if (method !== "DELETE") return json(info(id));
  shells.delete(id);
  return new Response(null, { status: 204 });
}

beforeEach(() => {
  streams = [];
  answers = true;
  shells.clear();
  server = stubFetch(answer);
  // What jsdom has not and xterm asks for.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  setTerminalStreamOpener((url, handlers) => {
    const id = /terminals\/([^/]+)\/stream/.exec(url)![1]!;
    const receive = (frame: Uint8Array) => handlers.onMessage(frame.slice().buffer);
    const stream: Stream = {
      id,
      closed: false,
      typed: [],
      told: [],
      asked: 0,
      print: (text) => receive(encodeFrame(TerminalOpcode.Output, text)),
      end(exitCode, signal = 0) {
        shells.delete(id);
        receive(encodeFrame(TerminalOpcode.Exit, JSON.stringify({ exitCode, signal })));
      },
      drop: () => handlers.onClose(),
      open() {
        handlers.onOpen();
        receive(encodeFrame(TerminalOpcode.Restore, `screen of ${id}`));
      },
    };
    streams.push(stream);
    if (answers) queueMicrotask(stream.open);
    return {
      send: (bytes) => {
        if (bytes[0] === TerminalOpcode.Input)
          stream.typed.push(new TextDecoder().decode(bytes.subarray(2)));
        if (bytes[0] === TerminalOpcode.Resize)
          stream.told.push(JSON.parse(new TextDecoder().decode(bytes.subarray(2))).cols);
        if (bytes[0] !== TerminalOpcode.Ping) return;
        stream.asked += 1;
        queueMicrotask(() => receive(encodeFrame(TerminalOpcode.Pong, "")));
      },
      close: () => void (stream.closed = true),
    };
  });
});

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

let seq = 0;
/** The app with its terminal panel; `show` puts a conversation on screen, or none. */
async function app({ strict = false } = {}) {
  const tree = (session: string | null, arrival: number) => {
    const handle: DockPanelHandle = {
      id: terminal.TERMINAL_PANEL,
      position: "bottom",
      merged: false,
      active: true,
      fullscreen: false,
      setFullscreen: () => {},
      close: () => {},
    };
    const panel = h(DockPanelProvider, { handle, children: h(TerminalPanel, { active: true }) });
    return h(
      strict ? StrictMode : Fragment,
      null,
      h(
        ThemeProvider,
        null,
        h(
          AuthProvider,
          null,
          h(TerminalDockRuntime),
          session === null
            ? null
            : h(
                PageArrival.Provider,
                { key: session, value: arrival },
                h("div", { "data-dock-area": "" }, h("textarea", { name: "message" }), panel),
              ),
        ),
      ),
    );
  };
  const mounted = await mount(tree(null, 0));
  return async (session: string | null, arrival = 0) => {
    if (session !== null)
      await run(async () => {
        dock.setDockScope(session);
        terminal.setDockConversation({ sessionId: session, workspace: "/work", machineId: null });
        await refreshTerminals();
      });
    await mounted.rerender(tree(session, arrival));
    await settle();
  };
}

/** A conversation of its own for each given shell. */
function conversations(...ids: string[]): string[] {
  return ids.map((id) => {
    const session = `session-kept-${(seq += 1)}`;
    shells.set(id, session);
    return session;
  });
}

/** The terminal is open in this conversation's dock, as the reader opened it. */
function openTerminal(session: string): void {
  dock.setDockScope(session);
  dock.openNativePanel(terminal.TERMINAL_PANEL);
}

const screen = () => document.querySelector('[data-testid="dock-terminal-body"] .xterm');
const tabs = () => [...document.querySelectorAll('[data-testid="terminal-tab"]')];
const attached = (id: string) => streams.filter((stream) => stream.id === id);
const writes = () => server.requests.filter((request) => request.method !== "GET");

it("brings the same screen back on the same stream", async () => {
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => screen() !== null && attached("a").length === 1);
  const before = screen();

  await show(null);
  expect(screen()).toBeNull();
  const { asked } = attached("a")[0]!;
  await show(session!);

  expect(screen()).toBe(before);
  expect(attached("a")[0]!.asked, "it asks whether the link still lives").toBe(asked + 1);
  expect(attached("a").map((stream) => stream.closed)).toEqual([false]);
});

it("keeps every view where it is while others come and go", async () => {
  const [first, second] = conversations("a", "b");
  const show = await app({ strict: true });
  await show(first!);
  await waitFor(() => attached("a").length === 1);
  const before = screen();
  await show(second!);
  await waitFor(() => attached("b").length === 1);
  await show(first!);
  await show(second!);
  await show(first!);

  expect(screen()).toBe(before);
  expect(streams.map((stream) => [stream.id, stream.closed])).toEqual([
    ["a", false],
    ["b", false],
  ]);
});

it("lets go of the one that left first, once more have left than are kept", async () => {
  const ids = Array.from({ length: KEPT_VIEWS + 1 }, (_, index) => `s${index}`);
  const sessions = conversations(...ids);
  const show = await app();
  for (const [index, session] of sessions.entries()) {
    await show(session);
    await waitFor(() => attached(ids[index]!).length === 1);
  }
  await show(null);

  expect(streams.filter((stream) => stream.closed).map((stream) => stream.id)).toEqual(["s0"]);

  await show(sessions[0]!);
  await waitFor(() => attached("s0").length === 2);
  expect(attached("s0")[1]!.closed).toBe(false);
});

it("lets none go while a tab changes", async () => {
  const others = Array.from({ length: KEPT_VIEWS - 1 }, (_, index) => `s${index}`);
  const show = await app();
  for (const [index, session] of conversations(...others).entries()) {
    await show(session);
    await waitFor(() => attached(others[index]!).length === 1);
  }
  const [both] = conversations("a");
  shells.set("b", both!);
  await show(both!);
  for (const id of ["a", "b", "a", "b"]) {
    await click(tabs().find((tab) => tab.getAttribute("data-tab-id") === id)!);
    await waitFor(() => attached(id).length === 1);
  }

  expect(streams.filter((stream) => stream.closed)).toEqual([]);
  expect(streams).toHaveLength(KEPT_VIEWS + 1);
});

it("says that a shell ended meanwhile, starts nothing, and drops it by its ×", async () => {
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  await show(null);
  await run(() => attached("a")[0]!.end(3));
  await settle();

  await show(session!);

  expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["a"]);
  expect(tabs()[0]!.textContent).toContain(S.terminal.status.exited);
  expect(screen()).not.toBeNull();
  await click(document.querySelector(`button[aria-label^="${S.terminal.killShell}"]`)!);
  await settle();
  expect(tabs()).toEqual([]);
  expect(document.querySelector('[role="alertdialog"], [role="dialog"]')).toBeNull();
  expect(writes()).toEqual([]);
});

it("says it on the last row of a full-screen program, over what stood there", async () => {
  const { Terminal } = await import("@xterm/xterm");
  const write = vi.spyOn(Terminal.prototype, "write");
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const bar = "-- INSERT --".padEnd(79, "x");
  await run(() =>
    attached("a")[0]!.print(`\x1b[?1049h\x1b[2;5r\x1b[Htop\x1b[99;1H${bar}\x1b[3;1H`),
  );
  await show(null);
  await run(() => attached("a")[0]!.end(0, 9));

  const { buffer } = write.mock.contexts[0] as XTerminal;
  const rows = () =>
    Array.from({ length: buffer.active.length }, (_, y) =>
      buffer.active.getLine(y)!.translateToString(true),
    );
  const said = S.terminal.endedAway(S.terminal.endedBySignal("9"));
  await waitFor(() => rows().includes(said));
  expect(rows().filter(Boolean)).toEqual(["top", said]);
  expect(rows().at(-1)).toBe(said);
});

it("shows it once", async () => {
  const [session, other] = conversations("a", "b");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  await show(other!);
  await run(() => attached("a")[0]!.end(0));
  await show(session!);
  expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["a"]);

  await show(other!);
  await waitFor(() => attached("a")[0]!.closed);
  shells.set("c", session!);
  await show(session!);

  expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["c"]);
});

it("lets the views of an archived or deleted conversation go", async () => {
  const [first, second, third] = conversations("a", "b", "c");
  const show = await app();
  for (const [id, session] of [
    ["a", first],
    ["b", second],
    ["c", third],
  ] as const) {
    await show(session!);
    await waitFor(() => attached(id).length === 1);
  }
  const open = () => streams.filter((stream) => !stream.closed).map((stream) => stream.id);

  await run(() => releaseSessionCache(first!));
  await settle();
  expect(open()).toEqual(["b", "c"]);

  await run(() => releaseSessionCache(third!));
  expect(open()).toEqual(["b", "c"]);
  await show(null);
  expect(open()).toEqual(["b"]);
});

it("starts none by itself, however often one comes back to where a shell has ended", async () => {
  const [session, other] = conversations("a", "b");
  const show = await app();
  openTerminal(session!);
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  await show(other!);
  await run(() => attached("a")[0]!.end(0));
  await show(session!);
  expect(tabs()).toHaveLength(1);

  for (const _time of [1, 2]) {
    await show(other!);
    await show(session!);
    await waitFor(() => document.body.textContent!.includes(S.terminal.shellEnded));
    expect(tabs()).toEqual([]);
  }
  expect(writes()).toEqual([]);
});

it("lets the view of a shell go that a restarted server no longer has", async () => {
  const [session, other] = conversations("a", "b");
  const show = await app();
  openTerminal(session!);
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const view = screen()!;
  await show(other!);
  expect(view.isConnected, "it is kept").toBe(true);

  shells.delete("a");
  await run(() => attached("a")[0]!.drop());
  // The link asks for the shell again after half a second.
  await waitForMotion(() => !view.isConnected, 10_000);
  await show(session!);
  await waitFor(() => document.body.textContent!.includes(S.terminal.shellEnded));

  expect(tabs()).toEqual([]);
  expect(screen()).toBeNull();
  expect(writes()).toEqual([]);
  expect(attached("a")).toHaveLength(1);
});

it("answers a program's question on screen, and not late", async () => {
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const stream = attached("a")[0]!;
  await run(() => stream.print("\x1b[5n"));
  await waitFor(() => stream.typed.length === 1);

  await show(null);
  await run(() => stream.print("\x1b[5n\x1b[6n\x1b[>c\x1b]11;?\x07\x1b]52;c;?\x07"));
  await show(session!);
  await run(() => stream.print("\x1b[5n"));
  await waitFor(() => stream.typed.length > 1);
  await settle();

  expect(stream.typed).toEqual(["\x1b[0n", "\x1b[0n"]);
});

it("lets a program copy on screen, and not late", async () => {
  let copies = 0;
  vi.stubGlobal("navigator", {
    ...navigator,
    clipboard: { write: async () => void (copies += 1) },
  });
  // What jsdom has not and a write asks for.
  vi.stubGlobal("ClipboardItem", class {});
  vi.stubGlobal("isSecureContext", true);
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const stream = attached("a")[0]!;
  const copy = (text: string) => stream.print(`\x1b]52;c;${btoa(text)}\x07`);
  await run(() => copy("seen"));
  await waitFor(() => copies === 1);

  await show(null);
  await run(() => copy("unseen"));
  await show(session!);
  await run(() => copy("seen again"));
  await waitFor(() => copies > 1);
  await settle();

  expect(copies).toBe(2);
});

/**
 * Gives the panel's body a size, which jsdom has not: `drag` moves its edge to so many columns, and
 * `rest` is the moment the edge counts as at rest, however long the machine takes for the rest.
 */
async function measured() {
  const { FitAddon } = await import("@xterm/addon-fit");
  const boxes = new Map<() => void, Element>();
  let cols = 80;
  let rests: (() => void)[] = [];
  const later = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) => {
    if (ms !== RESIZE_SETTLE_MS) return later(run, ms);
    rests = [run];
    return 0;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly report: () => void;
      constructor(changed: (entries: unknown[]) => void) {
        this.report = () => changed([{ contentRect: { width: cols * 8 } }]);
      }
      observe(element: Element) {
        boxes.set(this.report, element);
      }
      unobserve() {}
      disconnect() {
        boxes.delete(this.report);
      }
    },
  );
  // A parked view keeps the size it had.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  vi.spyOn(FitAddon.prototype, "proposeDimensions").mockImplementation(() => ({ cols, rows: 24 }));
  return {
    drag(next: number) {
      cols = next;
      for (const [report, element] of boxes)
        if (element.closest("[data-terminal-parking]") === null) report();
    },
    rest() {
      const [run] = rests;
      rests = [];
      run?.();
    },
  };
}

/** The columns of the screen each time it reads one of these. */
const MARK = "\x1b]777;\x07";
function columnsRead(terminal: XTerminal): number[] {
  const read: number[] = [];
  terminal.parser.registerOscHandler(777, () => read.push(terminal.cols) > 0);
  return read;
}

it("reads what came meanwhile at the size it was written for", async () => {
  const { Terminal } = await import("@xterm/xterm");
  const write = vi.spyOn(Terminal.prototype, "write");
  const size = await measured();
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1 && write.mock.contexts.length > 0);
  const terminal = write.mock.contexts[0] as XTerminal;
  const read = columnsRead(terminal);
  const [stream] = attached("a");

  await show(null);
  // A progress bar over the full width, drawn over itself.
  stream!.print(MARK + `\r${"=".repeat(80)}`.repeat(5) + "\r\n");
  const before = stream!.told.length;
  const shown = show(session!);
  await vi.waitFor(() => expect(screen()).not.toBeNull());
  size.drag(40);
  size.rest();
  await shown;
  await waitForMotion(() => terminal.cols === 40);

  expect(read).toEqual([80]);
  expect(stream!.told.slice(before)).toEqual([80, 40]);
  const { active } = terminal.buffer;
  const lines = Array.from({ length: active.length }, (_, y) =>
    active.getLine(y)!.translateToString(true),
  );
  expect(
    lines.filter((line) => line.includes("=")),
    "one bar, wrapped",
  ).toEqual(["=".repeat(40), "=".repeat(40)]);
});

it("tells the shell nothing of the widths a panel opens through", async () => {
  const size = await measured();
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const [stream] = attached("a");

  await show(null);
  const before = stream!.told.length;
  const shown = show(session!);
  await vi.waitFor(() => expect(screen()).not.toBeNull());
  // Narrower than its prompt, a shell goes up a row to draw it again, over the last line printed.
  for (const cols of [37, 60, 80]) size.drag(cols);
  await shown;
  size.rest();
  await settle();

  expect(new Set(stream!.told.slice(before))).toEqual(new Set([80]));
});

it("settles at the size it left with, after leaving in the middle of a drag", async () => {
  const { Terminal } = await import("@xterm/xterm");
  const write = vi.spyOn(Terminal.prototype, "write");
  const size = await measured();
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1 && write.mock.contexts.length > 0);
  const terminal = write.mock.contexts[0] as XTerminal;
  const read = columnsRead(terminal);
  const usual = terminal.options.scrollback;
  const [stream] = attached("a");
  // A program is taken to be drawing for a moment after it wrote; then the screen follows.
  await waitForMotion(() => {
    size.drag(100);
    return terminal.cols === 100;
  });
  expect(terminal.options.scrollback).toBeGreaterThan(usual!);

  // jsdom would give the field its focus back where a parked view, inert, cannot have it.
  (document.activeElement as HTMLElement).blur();
  await show(null);
  stream!.print(MARK);
  size.rest();
  await waitForMotion(() => stream!.told.length > 0);

  expect(read).toEqual([80]);
  expect(stream!.told).toEqual([100]);
  expect(terminal.options.scrollback).toBe(usual);
});

it("takes the colours of a page that changes its theme", async () => {
  const { Terminal } = await import("@xterm/xterm");
  const write = vi.spyOn(Terminal.prototype, "write");
  const colours = document.head.appendChild(document.createElement("style"));
  colours.textContent =
    "* { background-color: rgb(255, 255, 255); color: rgb(0, 0, 0) }" +
    ".dark * { background-color: rgb(16, 16, 16); color: rgb(240, 240, 240) }";
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1 && write.mock.contexts.length > 0);
  const terminal = write.mock.contexts[0] as XTerminal;
  const surface = () => terminal.options.theme?.background;
  await waitForMotion(() => surface() === "#ffffff");

  document.documentElement.classList.add("dark");
  await settle();
  document.documentElement.classList.remove("dark");
  colours.remove();
  expect(surface()).toBe("#101010");
});

it("has the keyboard again after a return so quick that its page never hid", async () => {
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const field = screen()!.querySelector("textarea");
  const message = document.querySelector<HTMLTextAreaElement>("[name=message]")!;
  // A page that leaves is inert, which takes the keyboard from whoever had it.
  const quickly = async (time: number) => {
    (document.activeElement as HTMLElement).blur();
    await show(session!, time);
  };

  expect(document.activeElement).toBe(field);
  await quickly(1);
  expect(document.activeElement).toBe(field);

  message.focus();
  await quickly(2);
  expect(document.activeElement, "the composer's own to take").toBe(document.body);

  field!.focus();
  await quickly(3);
  expect(document.activeElement).toBe(field);
});

it("says after a second that the link is down, and hands over what was typed", async () => {
  const { Terminal } = await import("@xterm/xterm");
  const write = vi.spyOn(Terminal.prototype, "write");
  const said = () => document.querySelector('[data-testid="terminal-link-down"]')?.textContent;
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const terminal = write.mock.contexts[0] as XTerminal;
  await run(() => attached("a")[0]!.print("\x1b[?1003h\x1b[?1006h\x1b[?1004h"));

  answers = false;
  await run(() => attached("a")[0]!.drop());
  expect(said()).toBeUndefined();
  terminal.input("ls");
  for (const report of ["\x1b[<35;5;5M", "\x1b[<0;5;5m", "\x1b[O", "\x1b[I"])
    terminal.input(report);
  terminal.input("\r");
  await waitForMotion(() => said() !== undefined, 10_000);
  expect(said()).toBe(S.terminal.linkDown);
  await waitForMotion(() => attached("a").length === 2, 10_000);
  expect(said()).toBe(S.terminal.linkDown);

  await run(() => attached("a")[1]!.open());
  await waitFor(() => said() === undefined);
  expect(attached("a").map((stream) => stream.typed.join(""))).toEqual([
    "\x1b[I",
    "ls\x1b[O\x1b[I\r",
  ]);
});

it("says nothing of a shell that ended on screen or by its own ×", async () => {
  const [seen, killed] = conversations("a", "b");
  const show = await app();
  await show(seen!);
  await waitFor(() => attached("a").length === 1);
  await run(() => attached("a")[0]!.end(0));
  await settle();
  expect(tabs()).toEqual([]);

  await show(killed!);
  await waitFor(() => attached("b").length === 1);
  await show(null);
  await run(() => killTerminal("b"));
  await run(() => attached("b")[0]!.end(0));
  shells.set("c", killed!);
  await show(killed!);

  expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["c"]);
});

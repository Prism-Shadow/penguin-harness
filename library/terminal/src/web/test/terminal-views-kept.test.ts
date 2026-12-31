/** @vitest-environment jsdom */
/**
 * A terminal that leaves the screen (terminal-view-pool.tsx), through the terminal panel with the
 * views' own xterm; the servers are faked at `fetch`, the streams at the module's own opener.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as dock from "@prismshadow/penguin-library-session/web/dock/dock-state";
import * as terminal from "@prismshadow/penguin-library-session/web/dock/dock-terminal";
import { DockPanelProvider } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import type { DockPanelHandle } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import { AuthProvider, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import {
  click,
  mount,
  run,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchRequest,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { TerminalOpcode, encodeFrame } from "../terminal-frames";
import { refreshTerminals } from "../terminal-list";
import { TerminalPanel } from "../terminal-panel";
import { setTerminalStreamOpener } from "../terminal-stream";
import { KEPT_VIEWS, TerminalDockRuntime } from "../terminal-view-pool";

interface Stream {
  id: string;
  closed: boolean;
  /** Text the page sent as input. */
  typed: string[];
  /** How often the page asked whether the link is alive. */
  asked: number;
  print(text: string): void;
  end(code: number, signal?: number): void;
}

let streams: Stream[] = [];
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
      asked: 0,
      print: (text) => receive(encodeFrame(TerminalOpcode.Output, text)),
      end(exitCode, signal = 0) {
        shells.delete(id);
        receive(encodeFrame(TerminalOpcode.Exit, JSON.stringify({ exitCode, signal })));
      },
    };
    streams.push(stream);
    queueMicrotask(() => {
      handlers.onOpen();
      receive(encodeFrame(TerminalOpcode.Restore, `screen of ${id}`));
    });
    return {
      send: (bytes) => {
        if (bytes[0] === TerminalOpcode.Input)
          stream.typed.push(new TextDecoder().decode(bytes.subarray(2)));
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
async function app() {
  const tree = (session: string | null) => {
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
      ThemeProvider,
      null,
      h(
        AuthProvider,
        null,
        h(TerminalDockRuntime),
        session === null ? null : h("div", { key: session, "data-dock-area": "" }, panel),
      ),
    );
  };
  const mounted = await mount(tree(null));
  return async (session: string | null) => {
    if (session !== null)
      await run(async () => {
        dock.setDockScope(session);
        terminal.setDockConversation({ sessionId: session, workspace: "/work", machineId: null });
        await refreshTerminals();
      });
    await mounted.rerender(tree(session));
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

it("answers a program's question on screen, and not late", async () => {
  const copy = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: copy, write: copy } });
  const [session] = conversations("a");
  const show = await app();
  await show(session!);
  await waitFor(() => attached("a").length === 1);
  const stream = attached("a")[0]!;
  await run(() => stream.print("\x1b[5n"));
  await waitFor(() => stream.typed.length === 1);

  await show(null);
  // Nor does a copy of back then take the place of what the reader has copied since.
  await run(() =>
    stream.print("\x1b]52;c;b2xk\x07\x1b[5n\x1b[6n\x1b[>c\x1b]11;?\x07\x1b]52;c;?\x07"),
  );
  await show(session!);
  await run(() => stream.print("\x1b[5n"));
  await waitFor(() => stream.typed.length > 1);
  await settle();

  expect(stream.typed).toEqual(["\x1b[0n", "\x1b[0n"]);
  expect(copy).not.toHaveBeenCalled();
});

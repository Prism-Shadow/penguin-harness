/** @vitest-environment jsdom */
/**
 * The terminal panel's body (features/terminal/terminal-panel.tsx), rendered in a dock tab's
 * provider and driven the way a user does; the servers are faked at `fetch`.
 *
 * - Given a conversation with live shells, the strip lists exactly its own, numbered and titled,
 *   marks the shown one and shows its screen; another Session's shell is not there.
 * - Given "+", another shell starts for the conversation and is the one shown.
 * - A shell's × asks for confirmation. The last shell leaving keeps the empty group open.
 * - Viewing an empty group performs no write; only an explicit new-shell action creates one.
 * - A failed start is retryable in the same group.
 * - Opened for a Session from its tool entry (a scoped panel), the panel with no shell left shows
 *   the same centred New terminal button, with no empty strip above it, and the button starts a
 *   shell for that Session.
 * - Brought back by the window's load after its shell ended, the panel says that it ended and
 *   starts none until the button is pressed; closed and opened again, it starts one as usual. With
 *   its shell still there, it shows it; closed by hand, that shell has not "ended".
 * - Given the server restarts while the reader is in another conversation, the panel says on the
 *   return that its shell has ended and starts none, though the list still had that shell at first.
 * - Given the reader closed the last shell, the panel does not say on the return that one has ended,
 *   and starts none.
 * - Left before its first shell could start, the panel starts it on the return, and says nothing of
 *   one that has ended.
 * - Given a conversation with a terminal open is left for one without a shell, its panel keeps its
 *   own shell's tab and screen while it is still drawn, and sends nothing: no list is read, and no
 *   shell is started for the other conversation, also when the answer it waited for comes late.
 */
import { createElement as h, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dock from "@prismshadow/penguin-library-session/web/dock/dock-state";
import * as terminal from "@prismshadow/penguin-library-session/web/dock/dock-terminal";
import { DockOwnerProvider } from "@prismshadow/penguin-library-session/web/dock";
import { DockPanelProvider } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import type { DockPanelHandle } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import type { SessionWorkbenchScope } from "@prismshadow/penguin-web-plugin";
import { TerminalPanel } from "@prismshadow/penguin-library-terminal/web";
import * as list from "@prismshadow/penguin-library-terminal/web";
import * as machines from "../src/lib/terminal-machines";
import { S } from "../src/lib/strings";
import { ThemeProvider } from "../src/state/theme";
import { button, click, mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch, type FetchRequest } from "./helpers/fetch";

/** What the window's last run left: a conversation with the terminal open on a shell. */
const RESTARTED = vi.hoisted(() => {
  const sessionId = "session-before-restart";
  const scope = { projectId: "p", machineId: null, sessionId, agentId: "a", workspace: "/work" };
  const terminal = { tabs: ["terminal"], active: "terminal", open: true };
  const alive = "session-with-its-shell";
  localStorage.setItem(
    "penguin.dock.layout",
    JSON.stringify({
      scopes: { [sessionId]: { bottom: terminal }, [alive]: { bottom: terminal } },
    }),
  );
  return { sessionId, scope, alive };
});

interface Shell {
  id: string;
  seq: number;
  sessionId: string | null;
}

/** Each server's shells: null is this server, otherwise a machine id. */
const held = new Map<string | null, Shell[]>();
/** Machines that fail to answer this round. */
const silent = new Set<string>();
/** While set, starting a shell fails the way a broken pty does. */
let spawnFails = false;
let created = 0;

function info(shell: Shell) {
  return {
    id: shell.id,
    seq: shell.seq,
    name: `sh-${shell.id}`,
    cwd: "/work",
    alive: true,
    sessionId: shell.sessionId,
  };
}

async function answer(request: FetchRequest): Promise<Response> {
  if (request.machine !== null && silent.has(request.machine)) throw new TypeError("no answer");
  const shells = held.get(request.machine) ?? [];
  if (request.path === "/api/terminals" && request.method === "GET") {
    return json({ terminals: shells.map(info) });
  }
  if (request.path === "/api/terminals" && request.method === "POST") {
    if (spawnFails) return apiError(500, "terminal_spawn_failed", "posix_spawn failed (mock)");
    created += 1;
    const body = request.body as { sessionId: string | null };
    const shell = { id: `created-${created}`, seq: shells.length + 1, sessionId: body.sessionId };
    held.set(request.machine, [...shells, shell]);
    return json(info(shell), 201);
  }
  const one = /^\/api\/terminals\/([^/]+)$/.exec(request.path);
  if (one !== null && request.method === "DELETE") {
    held.set(
      request.machine,
      shells.filter((shell) => shell.id !== one[1]),
    );
    return new Response(null, { status: 204 });
  }
  return apiError(404, "terminal_not_found");
}

let seq = 0;
/** A fresh conversation on screen, its terminal panel open; its shells are `shells`. */
async function conversationWith(
  shells: Omit<Shell, "sessionId">[],
  machineId: string | null = null,
) {
  seq += 1;
  const sessionId = `session-panel-${seq}`;
  created = 0;
  held.clear();
  held.set(
    machineId,
    shells.map((shell) => ({ ...shell, sessionId })),
  );
  dock.setDockScope(sessionId);
  terminal.setDockConversation({ sessionId, workspace: "/work", machineId });
  terminal.openTerminalPanel();
  await list.refreshTerminals();
  return sessionId;
}

/** Renders the body in a dock tab's provider; `show` re-renders it on or off screen. */
async function renderPanel(scope?: SessionWorkbenchScope) {
  // jsdom has no `matchMedia`; the theme asks it for the system's light or dark.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // What the dock does with a body's close: the tab goes.
  const close = vi.fn(() => dock.removeTab(terminal.TERMINAL_PANEL));
  const tree = (active: boolean) => {
    const handle: DockPanelHandle = {
      id: terminal.TERMINAL_PANEL,
      position: "bottom",
      merged: false,
      active,
      fullscreen: false,
      setFullscreen: () => {},
      close,
    };
    return h(
      ThemeProvider,
      null,
      h(DockPanelProvider, {
        handle,
        children: h(TerminalPanel, { active, ...(scope ? { scope } : {}) }),
      }),
    );
  };
  const mounted = await mount(tree(true));
  return { close, show: (active: boolean) => mounted.rerender(tree(active)) };
}

const tabs = () => [...document.querySelectorAll('[data-testid="terminal-tab"]')];
const screenId = () =>
  document.querySelector('[data-testid="dock-terminal-body"]')?.getAttribute("data-terminal-id");
const writes = (fake: { requests: FetchRequest[] }) =>
  fake.requests.filter((request) => request.method !== "GET").map((r) => r.method);

beforeEach(() => void vi.spyOn(globalThis, "setTimeout"));

afterEach(async () => {
  await unmountAll();
  // A closed shell has the list read again 300 ms and 1.5 s later, which is another test's time.
  for (const timer of vi.mocked(setTimeout).mock.results) clearTimeout(timer.value);
  silent.clear();
  spawnFails = false;
  vi.restoreAllMocks();
  machines.forgetTerminalMachines();
  // Background re-reads land against this test's servers, not the next one's.
  await list.refreshTerminals();
});

describe("the terminal panel", () => {
  it("lists exactly the conversation's shells, numbered and titled, and shows the kept one", async () => {
    const fake = stubFetch(answer);
    await conversationWith([
      { id: "a", seq: 1 },
      { id: "b", seq: 2 },
    ]);
    held.get(null)!.push({ id: "theirs", seq: 3, sessionId: "another-session" });
    await list.refreshTerminals();
    dock.setShownShell("a");

    await renderPanel();

    expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["a", "b"]);
    expect(tabs()[0]?.textContent).toBe("1: sh-a");
    expect(tabs()[0]?.getAttribute("data-active")).toBe("true");
    expect(screenId()).toBe("a");
    expect(writes(fake)).toEqual([]);
  });

  it("starts another shell with + and shows it", async () => {
    const fake = stubFetch(answer);
    const mine = await conversationWith([{ id: "a", seq: 1 }]);
    await renderPanel();

    await click(button(S.terminal.newShell));
    await waitFor(() => screenId() === "created-1");

    expect(fake.requests.find((r) => r.method === "POST")?.body).toMatchObject({
      sessionId: mine,
    });
    expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["a", "created-1"]);
  });

  it("confirms the last shell's close and keeps its empty group open", async () => {
    const fake = stubFetch(answer);
    await conversationWith([{ id: "a", seq: 1 }]);
    const { close } = await renderPanel();
    // The kit DockTab's × (pointer-only; the keyboard's Delete takes the same path).
    await click(
      document.querySelector<HTMLButtonElement>(
        '[data-slot="dock-tab"]:has([data-tab-id="a"]) [data-slot="dock-tab-close"]',
      )!,
    );
    expect(writes(fake)).toEqual([]);
    await click(button(S.terminal.killShell));
    await waitFor(() => tabs().length === 0);
    expect(writes(fake)).toEqual(["DELETE"]);
    expect(close).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="terminal-new-tab"]')).not.toBeNull();
  });

  it("reads shells opened by another client when the group becomes visible again", async () => {
    const fake = stubFetch(answer);
    const id = await conversationWith([]);
    const { show } = await renderPanel();
    await show(false);
    held.set(null, [
      { id: "other-client", seq: 1, sessionId: id },
      { id: "other-session", seq: 2, sessionId: "another-session" },
    ]);
    await show(true);
    await waitFor(() => screenId() === "other-client");
    expect(tabs()).toHaveLength(1);
    expect(writes(fake)).toEqual([]);
  });

  it("opens an empty group without starting a shell, including after hiding and showing", async () => {
    const fake = stubFetch(answer);
    await conversationWith([]);
    const { show } = await renderPanel();
    await show(false);
    await show(true);
    expect(writes(fake)).toEqual([]);
    expect(tabs()).toHaveLength(0);
    await click(document.querySelector<HTMLButtonElement>('[data-testid="terminal-new-tab"]')!);
    await waitFor(() => screenId() === "created-1");
    expect(writes(fake)).toEqual(["POST"]);
  });

  it("keeps the group available after its last shell exits, including a partial list refresh", async () => {
    const fake = stubFetch(answer);
    machines.setTerminalMachines(["M"]);
    await conversationWith([{ id: "only", seq: 1 }]);
    const { close } = await renderPanel();
    held.set(null, []);
    silent.add("M");
    await run(() => list.refreshTerminals());
    expect(close).not.toHaveBeenCalled();
    silent.clear();
    await run(() => list.refreshTerminals());
    expect(tabs()).toHaveLength(0);
    expect(close).not.toHaveBeenCalled();
    expect(writes(fake)).toEqual([]);
  });

  it("retries a failed explicit start in the same group", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fake = stubFetch(answer);
    await conversationWith([]);
    spawnFails = true;
    const { close } = await renderPanel();
    const newShell = () =>
      document.querySelector<HTMLButtonElement>('[data-testid="terminal-new-tab"]')!;
    await click(newShell());
    await settle();
    expect(writes(fake)).toEqual(["POST"]);
    expect(tabs()).toHaveLength(0);
    spawnFails = false;
    await click(newShell());
    await waitFor(() => screenId() === "created-1");
    expect(writes(fake)).toEqual(["POST", "POST"]);
    expect(close).not.toHaveBeenCalled();
  });
});

describe("the terminal panel opened for a Session from its tool entry", () => {
  const scopeOf = (sessionId: string): SessionWorkbenchScope => ({
    projectId: "project-panel",
    machineId: null,
    agentId: "agent-panel",
    sessionId,
    workspace: "/work",
  });
  const strip = () => document.querySelector('[role="tablist"]');
  // The centred button says its name; the strip's "+" only carries it as an accessible name.
  const newTerminal = () =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (candidate) => candidate.textContent?.trim() === S.terminal.newShell,
    ) ?? null;

  it("shows the centred New terminal button, and no empty strip, once its last shell is closed", async () => {
    const fake = stubFetch(answer);
    const sessionId = await conversationWith([{ id: "a", seq: 1 }]);
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => screenId() === "a");

    await click(button(`${S.terminal.killShell}: 1: sh-a`));
    await click(button(S.terminal.killShell));
    await waitFor(() => tabs().length === 0);

    expect(strip()).toBeNull();
    expect(newTerminal()).not.toBeNull();
    expect(writes(fake)).toEqual(["DELETE"]);
  });

  it("says that its shell ended when the window comes back after a restart", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fake = stubFetch(answer);
    held.clear();
    const { sessionId, scope } = RESTARTED;
    dock.setDockScope(sessionId);
    // Until the page knows its Session the panel only waits: the shell may well be there.
    await renderPanel();
    expect(document.body.textContent).toContain(S.terminal.status.connecting);
    await unmountAll();
    terminal.setDockConversation({ sessionId, workspace: "/work", machineId: null });
    const panel = await renderPanel(scope);
    await waitFor(() => document.body.textContent!.includes(S.terminal.shellEnded));
    expect(writes(fake)).toEqual([]);

    await panel.close();
    terminal.openTerminalPanel();
    await panel.show(false);
    await panel.show(true);
    await waitFor(() => writes(fake).length > 0);
    expect(document.body.textContent).not.toContain(S.terminal.shellEnded);
  });

  it("doesn't say so of a shell closed by hand after the window came back", async () => {
    stubFetch(answer);
    const sessionId = RESTARTED.alive;
    held.set(null, [{ id: "a", seq: 1, sessionId }]);
    dock.setDockScope(sessionId);
    terminal.setDockConversation({ sessionId, workspace: "/work", machineId: null });
    await renderPanel();
    await waitFor(() => screenId() === "a");
    await click(button(`${S.terminal.killShell}: 1: sh-a`));
    await click(button(S.terminal.killShell));
    await waitFor(() => newTerminal() !== null);
    expect(document.body.textContent).toContain(S.terminal.noShells);
    expect(document.body.textContent).not.toContain(S.terminal.shellEnded);
  });

  it("says that its shell ended when the server restarted while the reader was elsewhere", async () => {
    const fake = stubFetch(answer);
    const sessionId = await conversationWith([{ id: "a", seq: 1 }]);
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => screenId() === "a");
    dock.setDockScope("session-elsewhere");
    await unmountAll();

    held.set(null, []);
    dock.setDockScope(sessionId);
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => screenId() === undefined && newTerminal() !== null);
    await settle();
    expect(writes(fake)).toEqual([]);
    expect(document.body.textContent).toContain(S.terminal.shellEnded);
  });

  it("has no word on the return of a last shell the reader closed", async () => {
    const fake = stubFetch(answer);
    const sessionId = await conversationWith([{ id: "a", seq: 1 }]);
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => screenId() === "a");
    const closeLast = async (id: string) => {
      await click(button(`${S.terminal.killShell}: 1: sh-${id}`));
      await click(button(S.terminal.killShell));
      await waitFor(() => tabs().length === 0);
    };
    await closeLast("a");

    dock.setDockScope("session-elsewhere");
    await unmountAll();
    dock.setDockScope(sessionId);
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => newTerminal() !== null);
    await settle();
    expect(document.body.textContent).toContain(S.terminal.noShells);
    expect(writes(fake)).toEqual(["DELETE"]);

    await click(newTerminal()!);
    await waitFor(() => screenId() === "created-1");
    await closeLast("created-1");
    expect(document.body.textContent).toContain(S.terminal.noShells);
  });

  it("starts its first shell on the return when it was left before that", async () => {
    let hear = () => {};
    const heard = new Promise<void>((resolve) => (hear = resolve));
    const fake = stubFetch(async (request) => {
      await heard;
      return answer(request);
    });
    const sessionId = "session-left-early";
    held.clear();
    const open = () => {
      dock.setDockScope(sessionId);
      terminal.setDockConversation({ sessionId, workspace: "/work", machineId: null });
    };
    open();
    terminal.openTerminalPanel();
    await renderPanel(scopeOf(sessionId));
    dock.setDockScope("session-elsewhere");
    await unmountAll();

    hear();
    open();
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => writes(fake).length > 0);
    expect(document.body.textContent).not.toContain(S.terminal.shellEnded);
  });

  it("starts a shell for its Session from that button", async () => {
    const fake = stubFetch(answer);
    const sessionId = await conversationWith([{ id: "a", seq: 1 }]);
    await renderPanel(scopeOf(sessionId));
    await waitFor(() => screenId() === "a");
    await click(button(`${S.terminal.killShell}: 1: sh-a`));
    await click(button(S.terminal.killShell));
    await waitFor(() => newTerminal() !== null);

    await click(newTerminal()!);
    await waitFor(() => screenId() === "created-1");

    expect(fake.requests.find((r) => r.method === "POST")?.body).toMatchObject({ sessionId });
    expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["created-1"]);
  });
});

describe("the terminal panel of a conversation being left", () => {
  /** The panel as its conversation's page draws it: at rest once another one is on screen. */
  function Page({ session }: { session: SessionWorkbenchScope }) {
    useSyncExternalStore(dock.subscribeDock, dock.dockVersion);
    const live = dock.currentDockScope() === session.sessionId;
    const handle: DockPanelHandle = {
      id: terminal.TERMINAL_PANEL,
      position: "bottom",
      merged: false,
      active: live,
      fullscreen: false,
      setFullscreen: () => {},
      close: () => {},
    };
    return h(DockOwnerProvider, {
      value: { live, session },
      children: h(DockPanelProvider, { handle, children: h(TerminalPanel, { active: live }) }),
    });
  }
  const sessionOf = (sessionId: string): SessionWorkbenchScope => ({
    projectId: "project-panel",
    machineId: null,
    agentId: "agent-panel",
    sessionId,
    workspace: "/work",
  });
  /** Another conversation, without a shell of its own, comes on screen. */
  const leave = () =>
    run(() => {
      dock.setDockScope("session-next");
      terminal.setDockConversation({
        projectId: "project-panel",
        sessionId: "session-next",
        workspace: "/work",
        machineId: null,
      });
    });
  const draw = async (session: SessionWorkbenchScope) => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    await mount(h(ThemeProvider, null, h(Page, { session })));
  };

  it("keeps its own shell and sends nothing", async () => {
    const fake = stubFetch(answer);
    const sessionId = await conversationWith([{ id: "a", seq: 1 }]);
    await draw(sessionOf(sessionId));
    await waitFor(() => screenId() === "a");
    await settle();
    const sent = fake.requests.length;

    await leave();
    await settle();

    expect(tabs().map((tab) => tab.getAttribute("data-tab-id"))).toEqual(["a"]);
    expect(screenId()).toBe("a");
    // Its view is still in it: the page is drawn until it has faded.
    expect(document.querySelector('[data-testid="dock-terminal-body"]')!.children).toHaveLength(1);
    expect(fake.requests).toHaveLength(sent);
  });

  it("starts no shell when the list it asked for arrives after it was left", async () => {
    let release = () => {};
    const late = new Promise<void>((resolve) => (release = resolve));
    stubFetch(answer);
    const sessionId = await conversationWith([]);
    const fake = stubFetch(async (request) => {
      await late;
      return answer(request);
    });
    await draw(sessionOf(sessionId));

    await leave();
    await run(() => release());
    await settle();

    expect(writes(fake)).toEqual([]);
  });
});

// @vitest-environment jsdom
/**
 * The dock of a conversation on a machine the hub cannot reach (features/dock/dock-cover.tsx and
 * dock-panel.tsx, fed by chat/offline-session-history.tsx's `dockMachineCover`), wired as the chat
 * page wires it: the conversation's offline view decides the cover, and the dock lays it over its
 * panel bodies. The history and live streams are the boundary this suite fakes (api/sse.ts); the
 * machines account is the test's.
 *
 * - Given a machine the account reads as away, the dock's panel shows the machine's state — the
 *   input box's words, with the dock's own note — over the panel's body, which stays the same
 *   mounted body holding what was typed in it, neither drawn nor reachable, and knows it is
 *   covered; the dock's header stays usable. When the account pushes the machine back, the cover
 *   leaves at once, while the conversation is still being read afresh, and the same body is
 *   itself again, never remounted.
 * - Given a machine that is connected, the dock's panel is never covered.
 * - Given the dock under the cover, a shell that cannot be started on the machine raises no
 *   toast — the cover already says the machine is out of reach; once the cover is gone, the same
 *   failure is said in words: no request path, no raw answer, no machine id.
 */
import { SquareIcon } from "lucide-react";
import { createElement as h, useEffect, useSyncExternalStore } from "react";
import { MemoryRouter } from "react-router";
import { toastStore } from "@prismshadow/penguin-ui";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-library-machine/contract";
import type { HistoryStreamHandlers, HistoryStreamQuery } from "@prismshadow/penguin-web/internal";
import {
  dockMachineCover,
  useMachineHold,
  useOfflineSessionHistory,
} from "@prismshadow/penguin-library-session/web/chat/offline-session-history";
import { useSessionStream } from "@prismshadow/penguin-library-session/web/chat/use-session-stream";
import {
  DockCoverProvider,
  useDockCovered,
} from "@prismshadow/penguin-library-session/web/dock/dock-cover";
import {
  forgetSessionMachines,
  rememberSessionMachine,
  S,
} from "@prismshadow/penguin-web/internal";
import { mount, run, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

interface Read {
  query: HistoryStreamQuery;
  handlers: HistoryStreamHandlers;
}

const streams = vi.hoisted(() => ({ history: [] as Read[], live: 0 }));
const account = vi.hoisted(() => ({ machines: [] as MachineInfo[] }));
vi.mock("@prismshadow/penguin-web/test/sse", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-web/test/sse")>();
  return {
    ...actual,
    openHistoryStream: (
      _sid: string,
      query: HistoryStreamQuery,
      handlers: HistoryStreamHandlers,
    ) => {
      streams.history.push({ query, handlers });
      return { close: () => undefined };
    },
    openSessionStream: () => {
      streams.live += 1;
      return { close: () => undefined };
    },
    openTraceBodyStream: () => ({ close: () => undefined }),
  };
});
vi.mock("@prismshadow/penguin-web/test/machines", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-web/test/machines")>();
  return {
    ...actual,
    useMachines: () => ({
      state: {
        machines: account.machines,
        imageVersion: null,
        job: null,
        jobs: [],
      } as unknown as MachinesResponse,
      settled: true,
      error: null,
      refresh: async () => {},
      accept: () => {},
    }),
  };
});

let dock: typeof import("@prismshadow/penguin-library-session/web/dock/dock-state");
let createShell: typeof import("@prismshadow/penguin-library-session/web/dock/dock-terminal").createShell;
let DockPanel: typeof import("@prismshadow/penguin-library-session/web/dock/dock-panel").DockPanel;
let registerDockPanel: typeof import("@prismshadow/penguin-library-session/web/dock/panel-registry").registerDockPanel;

/** A media query that never matches (jsdom has no `matchMedia`): a wide window, a mouse. */
const unmatchedQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

beforeAll(async () => {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  dock = await import("@prismshadow/penguin-library-session/web/dock/dock-state");
  ({ DockPanel } = await import("@prismshadow/penguin-library-session/web/dock/dock-panel"));
  ({ createShell } = await import("@prismshadow/penguin-library-session/web/dock/dock-terminal"));
  ({ registerDockPanel } =
    await import("@prismshadow/penguin-library-session/web/dock/panel-registry"));
});

const SESSION = "remote";
const MACHINE = "box";
const cover = S.chat.machineCover;

/** The machine as the account lists it: connected and installed, unless `over` says otherwise. */
const machine = (over: Partial<MachineInfo> = {}): MachineInfo =>
  ({
    id: "ssh:studio",
    alias: "studio",
    machineId: MACHINE,
    member: true,
    local: false,
    installed: { version: "1", at: "2026-11-01T00:00:00Z" },
    connection: { pid: 1 },
    keepConnected: true,
    socket: null,
    api: null,
    status: null,
    root: "/data",
    ...over,
  }) as MachineInfo;

/** How many times the panel's body has mounted. */
let mounts = 0;

/** A panel body holding a draft, and saying whether it stands under the cover. */
function FilesBody() {
  const covered = useDockCovered();
  useEffect(() => {
    mounts += 1;
  }, []);
  return h(
    "div",
    null,
    h("textarea", { defaultValue: "notes on the nightly build" }),
    h("p", { "data-testid": "body-covered" }, covered ? "covered" : "uncovered"),
  );
}

/** The conversation's dock, wired as the chat page wires it. */
function ConversationDock() {
  useSyncExternalStore(dock.subscribeDock, dock.dockVersion);
  const hold = useMachineHold("p", "u", SESSION, null);
  const stream = useSessionStream(SESSION, "idle", () => {}, "page", hold);
  const offline = useOfflineSessionHistory("p", "u", SESSION, stream, stream.model.items);
  const view = dock.dockViews().find((candidate) => candidate.position === "right");
  return h(
    MemoryRouter,
    null,
    h(DockCoverProvider, {
      cover: dockMachineCover(offline, !stream.loading && !stream.error),
      sessionId: SESSION,
      children: view ? h(DockPanel, { view, animateEntrance: false }) : null,
    }),
  );
}

const coverWords = () =>
  document.querySelector('[data-slot="covered-pane"] [data-slot="cover"]')!.textContent;
const draft = () => document.querySelector("textarea")!;
const bodySays = () => document.querySelector('[data-testid="body-covered"]')!.textContent;
const headerButton = () => document.querySelector<HTMLElement>('[data-testid="dock-close"]')!;

const unregister: (() => void)[] = [];
let scope = 0;
beforeEach(() => {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  streams.history = [];
  streams.live = 0;
  mounts = 0;
  rememberSessionMachine(SESSION, MACHINE);
  unregister.push(
    registerDockPanel({
      id: "test-files",
      label: () => "Files",
      icon: SquareIcon,
      order: 1,
      Body: FilesBody,
    }),
  );
  scope += 1;
  dock.setDockScope(`away-cover-${scope}`);
  dock.openPanel("test-files", "right");
});
afterEach(async () => {
  await unmountAll();
  for (const done of unregister.splice(0)) done();
  forgetSessionMachines();
  account.machines = [];
});

describe("the dock of a conversation on a machine the hub cannot reach", () => {
  it("covers the panel while the machine is away, keeps the body, and leaves the moment it is back", async () => {
    account.machines = [machine({ connection: null })];
    const ui = await mount(h(ConversationDock));
    await settle();
    await run(() =>
      streams.history[0]!.handlers.onError({ code: "history_cache_miss", message: "No copy." }),
    );
    const typed = draft();
    expect(coverWords()).toContain(cover.stopped("studio"));
    expect(coverWords()).toContain(cover.dockNote);
    expect(typed.value).toBe("notes on the nightly build");
    expect(typed.closest("[inert]")).not.toBeNull();
    expect(bodySays()).toBe("covered");
    expect(headerButton().closest("[inert]")).toBeNull();

    account.machines = [machine({ connection: { pid: 2 } })];
    await ui.rerender(h(ConversationDock));
    await settle();
    // The conversation opens again; the dock does not wait for it to be read.
    expect(streams.live).toBe(1);
    expect(coverWords()).toBe("");
    expect(draft()).toBe(typed);
    expect(typed.value).toBe("notes on the nightly build");
    expect(typed.closest("[inert]")).toBeNull();
    expect(bodySays()).toBe("uncovered");
    expect(mounts).toBe(1);
  });

  it("never covers the panel of a conversation whose machine is connected", async () => {
    account.machines = [machine()];
    await mount(h(ConversationDock));
    await settle();
    expect(coverWords()).toBe("");
    expect(draft().closest("[inert]")).toBeNull();
    expect(bodySays()).toBe("uncovered");
  });

  it("raises no toast for a shell the machine cannot start under the cover, and words it once the cover is gone", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return Response.json({ terminals: [] });
      posts.push(String(input));
      return Response.json(
        {
          error: { code: "not_connected", message: "No live forward to box; connect to it first." },
        },
        { status: 503 },
      );
    });
    toastStore.setState({ items: [] });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const scope = { projectId: "p", machineId: MACHINE, agentId: "a", sessionId: SESSION };

    account.machines = [machine({ connection: null })];
    const ui = await mount(h(ConversationDock));
    await settle();
    await run(() =>
      streams.history[0]!.handlers.onError({ code: "history_cache_miss", message: "No copy." }),
    );
    expect(coverWords()).toContain(cover.dockNote);
    expect(await createShell(scope)).toBe(false);
    expect(posts).toHaveLength(1);
    expect(toastStore.getState().items).toEqual([]);

    account.machines = [machine({ connection: { pid: 2 } })];
    await ui.rerender(h(ConversationDock));
    await settle();
    expect(coverWords()).toBe("");
    expect(await createShell(scope)).toBe(false);
    const said = toastStore.getState().items.map((item) => item.text);
    expect(said).toEqual([`${S.terminal.createFailed}: ${S.errors.byCode.not_connected}`]);
    expect(said[0]).not.toMatch(/\/api\/|[{}]|box/);
  });
});

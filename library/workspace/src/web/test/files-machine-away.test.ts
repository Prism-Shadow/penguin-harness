// @vitest-environment jsdom
/**
 * A folder on another machine while that machine is out of reach, in the Files panel
 * (workspace-browser.tsx) and the part-files browser (dir-browser.tsx), behind the package's
 * fetch fake: the machine's own routes answer as the hub does for a machine it holds no
 * connection to (503 `not_connected`) while the test says it is down, and the machines account is
 * the test's.
 *
 * - Given a listing and a file on screen, when the machine drops, the machine's cover stands over
 *   the panel with the dock's words, what it showed stays mounted under it, and a read sent
 *   meanwhile (a finished turn's) says nothing; once the machine is back the cover goes and the
 *   panel reads afresh, showing what changed meanwhile.
 * - Given a panel opened while the machine is away, the cover stands where nothing was listed,
 *   nothing says an error, and the folder is listed once the machine is back.
 * - Given a remote conversation's dock already under its cover, the panel lays none of its own,
 *   and reads again once that cover goes.
 * - Given a machine the account reads as connected, a read that never reached it lays the cover
 *   with one Retry, which reads again.
 * - Given a machine that answers, its own refusal is said as before, with no cover; given a
 *   Workspace on this server, a failed listing is said as before.
 * - Given typed changes in an open file, they stay in the editor through a drop, and save once
 *   the machine is back.
 * - Given the part-files browser opened while its machine is away, the cover stands over it, and
 *   once the machine is back it lands on its lead file.
 * - Given the Workspace picker on a machine ssh cannot reach, a folder it could not list wears the
 *   machine's cover rather than reading as missing, and is listed once ssh reaches the machine; a
 *   folder missing on a machine ssh reaches says so, as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h, type ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { toastStore } from "@prismshadow/penguin-ui";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-library-machine/contract";
import {
  AuthProvider,
  ProjectProvider,
  S,
  SessionsProvider,
} from "@prismshadow/penguin-web/internal";
import type { FilesScope } from "@prismshadow/penguin-web/internal";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import { DirBrowser } from "@prismshadow/penguin-library-workspace/web/dir-browser";
import { WorkspaceFinder } from "@prismshadow/penguin-library-workspace/web/workspace-finder";
import { DockCoverProvider } from "@prismshadow/penguin-library-session/web/dock/dock-cover";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";

const MACHINE = "box";
const ALIAS = "studio";

const account = vi.hoisted(() => ({
  machines: [] as MachineInfo[],
  listeners: new Set<() => void>(),
}));
vi.mock("@prismshadow/penguin-web/test/machines", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    account.listeners.add(listener);
    return () => account.listeners.delete(listener);
  };
  return {
    ...(await importOriginal<typeof import("@prismshadow/penguin-web/test/machines")>()),
    useMachines: () => {
      const machines = useSyncExternalStore(subscribe, () => account.machines);
      return {
        state: { machines, imageVersion: null, job: null, jobs: [] } as unknown as MachinesResponse,
        settled: true,
        error: null,
        refresh: async () => {},
        accept: () => {},
      };
    },
  };
});

/** The machine as the account lists it: connected, or dropped and being brought back. */
const listed = (down: boolean): MachineInfo =>
  ({
    id: "ssh:studio",
    alias: ALIAS,
    machineId: MACHINE,
    member: true,
    local: false,
    installed: { version: "1", at: "2026-11-01T00:00:00Z" },
    connection: down ? null : { pid: 1 },
    keepConnected: true,
    socket: null,
    api: null,
    status: null,
    root: "/data",
    ...(down
      ? {
          reconnect: {
            since: "2026-11-28T00:00:00Z",
            attempts: 1,
            maxAttempts: 5,
            nextAt: null,
            lastError: null,
            diagnosis: null,
          },
        }
      : {}),
  }) as MachineInfo;

/** Sets what the account lists, and tells the panel as the server's push does. */
async function listMachines(machines: MachineInfo[]): Promise<void> {
  await run(() => {
    account.machines = machines;
    for (const listener of account.listeners) listener();
  });
}
const setDown = (down: boolean) => listMachines([listed(down)]);

let opened = 0;
const ORIGINAL = "first line\n";

/** A Workspace with a file and a folder, on `machine` (null: this server). */
function workspace(machine: string | null) {
  opened += 1;
  const session = `session-${opened}`;
  let text = ORIGINAL;
  let version = 1;
  let down = false;
  const extra: string[] = [];
  /** Folders the machine refuses to list, as a machine that answers refuses one. */
  const refused = new Set<string>();
  const fetch = stubFetch(async (request) => {
    const { method, path, query } = request;
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (request.machine !== machine) return apiError(404, "not_found");
    if (down) return apiError(503, "not_connected");
    const base = `/api/sessions/${session}/files`;
    const dir = query.get("path") ?? "";
    if (path === base && method === "GET") {
      if (refused.has(dir)) return apiError(403, "path_forbidden");
      const mtime = "2026-11-01T00:00:00Z";
      const entries =
        dir === ""
          ? [
              { name: "notes.txt", kind: "file", sizeBytes: text.length, mtime },
              { name: "logs", kind: "dir", sizeBytes: 0, mtime },
              ...extra.map((name) => ({ name, kind: "file", sizeBytes: 1, mtime })),
            ]
          : [{ name: "run.log", kind: "file", sizeBytes: 1, mtime }];
      return json({ path: dir, entries });
    }
    if (path === `${base}/content` && method === "GET") {
      return new Response(query.get("path") === "notes.txt" ? text : "x\n", {
        headers: { "content-type": "text/plain", etag: `W/"${version}"` },
      });
    }
    if (path === `${base}/content` && method === "PUT") {
      text = Buffer.from((request.body as { dataBase64: string }).dataBase64, "base64").toString();
      version += 1;
      return new Response(null, { status: 204, headers: { etag: `W/"${version}"` } });
    }
    return apiError(404, "not_found");
  });
  const scope: FilesScope = { kind: "session", sessionId: session, machineId: machine };
  return {
    scope,
    text: () => text,
    writes: () => fetch.requests.filter((r) => r.method === "PUT").length,
    refuse: (dir: string) => refused.add(dir),
    /** The machine writes a file meanwhile (the Agent, say). */
    add: (name: string) => extra.push(name),
    /** The machine's routes stop answering (or answer again); the account is moved apart. */
    drop: (value: boolean) => {
      down = value;
    },
  };
}

const frame = (child: ReactElement) =>
  h(MemoryRouter, null, h(AuthProvider, null, h(SignedIn, null, child)));

const panel = (scope: FilesScope, props: { reloadSignal?: number } = {}) =>
  h(WorkspaceBrowser, { scope, active: true, ...props });

const row = (path: string) => document.querySelector<HTMLElement>(`[data-tree-path="${path}"]`);
const rows = () =>
  [...document.querySelectorAll("[data-tree-path]")].map((r) => r.getAttribute("data-tree-path"));
const preview = (): string =>
  [...document.querySelectorAll('[data-slot="source-code"] .line')]
    .map((l) => l.textContent)
    .join("\n");
/** The panel's own covered pane, and what its cover says ("" while none stands). */
const covered = () => document.querySelector('[data-slot="covered-pane"][data-covered]') !== null;
const cover = () =>
  document.querySelector('[data-slot="covered-pane"] > [data-slot="cover"]')?.textContent ?? "";
/** Anything that says the read failed, in the panel or as a toast. */
const failureSaid = () => (document.body.textContent ?? "").includes(S.errors.byCode.not_connected);
/** The kinds of the toasts so far: the kit's, and the failures `toastApiError` says. */
let heard: ReturnType<typeof hearToasts>;
const toasts = () => [
  ...heard.map(([kind]) => kind),
  ...toastStore.getState().items.map((item) => item.kind),
];
const editor = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label]");

beforeEach(async () => {
  heard = hearToasts();
  toastStore.setState({ items: [] });
  await setDown(false);
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("the Files panel while its machine is out of reach", () => {
  it("covers what it shows, says nothing of a read sent meanwhile, and reads afresh once back", async () => {
    const files = workspace(MACHINE);
    const mounted = await mount(frame(panel(files.scope)));
    await waitFor(() => row("notes.txt") !== null);
    await click(row("notes.txt")!);
    await waitFor(() => preview().includes("first line"));

    files.drop(true);
    await setDown(true);
    expect(covered()).toBe(true);
    expect(cover()).toContain(S.chat.machineCover.reconnecting(ALIAS));
    expect(cover()).toContain(S.chat.machineCover.dockNote);

    // A turn settles while the machine is away: its re-read never reaches it.
    await mounted.rerender(frame(panel(files.scope, { reloadSignal: 1 })));
    await settle();
    expect(rows()).toEqual(expect.arrayContaining(["notes.txt", "logs"]));
    expect(preview()).toContain("first line");
    expect(failureSaid()).toBe(false);
    expect(toasts()).toEqual([]);

    files.add("written-meanwhile.txt");
    files.drop(false);
    await setDown(false);
    await waitFor(() => row("written-meanwhile.txt") !== null);
    expect(covered()).toBe(false);
    expect(preview()).toContain("first line");
    expect(toasts()).toEqual([]);
  });

  it("stands where nothing was listed when opened while away, and lists the folder once back", async () => {
    const files = workspace(MACHINE);
    files.drop(true);
    await setDown(true);
    await mount(frame(panel(files.scope)));
    await settle();

    expect(covered()).toBe(true);
    expect(rows()).toEqual([]);
    expect(failureSaid()).toBe(false);
    expect(toasts()).toEqual([]);

    files.drop(false);
    await setDown(false);
    await waitFor(() => row("notes.txt") !== null);
    expect(covered()).toBe(false);
    expect(failureSaid()).toBe(false);
  });

  it("lays no cover of its own under a remote conversation's dock cover, and reads again once it goes", async () => {
    // A member the account lists no machines for: only the conversation's own read knows.
    await listMachines([]);
    const files = workspace(MACHINE);
    files.drop(true);
    const docked = (dockCover: ReactElement | null) =>
      frame(
        h(DockCoverProvider, { cover: dockCover, sessionId: "s", children: panel(files.scope) }),
      );
    const mounted = await mount(docked(h("p", null, "the dock's cover")));
    await settle();
    expect(covered()).toBe(false);
    expect(cover()).toBe("");
    expect(failureSaid()).toBe(false);

    files.drop(false);
    await mounted.rerender(docked(null));
    await waitFor(() => row("notes.txt") !== null);
    expect(covered()).toBe(false);
  });

  it("lays the cover with one Retry when a read never reached a machine the account reads as connected", async () => {
    const files = workspace(MACHINE);
    files.drop(true);
    await mount(frame(panel(files.scope)));
    await waitFor(() => covered());
    expect(cover()).toContain(S.chat.machineCover.reconnecting(ALIAS));
    expect(failureSaid()).toBe(false);

    files.drop(false);
    await click(button(S.common.retry));
    await waitFor(() => row("notes.txt") !== null);
    expect(covered()).toBe(false);
  });

  it("says the machine's own refusal, and a failure on this server, as before", async () => {
    const remote = workspace(MACHINE);
    remote.refuse("logs");
    await mount(frame(panel(remote.scope)));
    await waitFor(() => row("logs") !== null);
    await click(row("logs")!);
    await waitFor(() => toasts().length > 0);
    expect(toasts()).toEqual(["error"]);
    expect(covered()).toBe(false);
    await unmountAll();

    const local = workspace(null);
    await mount(frame(panel(local.scope)));
    await waitFor(() => row("notes.txt") !== null);
    local.drop(true);
    await click(button(S.files.refresh));
    await waitFor(() => failureSaid());
    expect(covered()).toBe(false);
  });

  it("keeps typed changes through a drop and saves them once the machine is back", async () => {
    const files = workspace(MACHINE);
    await mount(frame(panel(files.scope)));
    await waitFor(() => row("notes.txt") !== null);
    await click(row("notes.txt")!);
    await waitFor(() => preview().includes("first line"));
    await click(button(S.common.edit));
    await waitFor(() => editor() !== null);
    await type(editor()!, "first line, edited while it drops\n");

    files.drop(true);
    await setDown(true);
    expect(covered()).toBe(true);
    expect(editor()!.value).toBe("first line, edited while it drops\n");
    expect(files.writes()).toBe(0);

    files.drop(false);
    await setDown(false);
    await settle();
    expect(covered()).toBe(false);
    expect(editor()!.value).toBe("first line, edited while it drops\n");

    await click(button(S.files.saveAndClose));
    await waitFor(() => editor() === null);
    expect(files.text()).toBe("first line, edited while it drops\n");
    expect(failureSaid()).toBe(false);
    expect(toasts()).not.toContain("error");
  });
});

describe("the part-files browser while its machine is out of reach", () => {
  it("waits under the cover, and lands on its lead file once the machine is back", async () => {
    let down = true;
    stubFetch(async (request) => {
      const { method, path, query } = request;
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (request.machine !== MACHINE) return apiError(404, "not_found");
      if (down) return apiError(503, "not_connected");
      const base = "/api/projects/p/workspace-files";
      if (path === base && method === "GET") {
        const mtime = "2026-11-01T00:00:00Z";
        return json({
          path: query.get("path") ?? "",
          entries: [{ name: "SKILL.md", kind: "file", sizeBytes: 9, mtime }],
        });
      }
      if (path === `${base}/content` && method === "GET") {
        return new Response("# A skill\n", {
          headers: { "content-type": "text/plain", etag: 'W/"1"' },
        });
      }
      return apiError(404, "not_found");
    });
    await setDown(true);
    await mount(
      frame(
        h(DirBrowser, {
          scope: {
            kind: "workspace",
            projectId: "p",
            workspace: "/state/skills/a",
            machineId: MACHINE,
          },
          headerFallback: "a",
          lead: ["SKILL.md"],
        }),
      ),
    );
    await settle();
    expect(covered()).toBe(true);
    expect(cover()).toContain(S.chat.machineCover.reconnecting(ALIAS));
    expect(cover()).toContain(S.files.machineAwayNote);
    expect(failureSaid()).toBe(false);

    down = false;
    await setDown(false);
    await waitFor(() => (document.body.textContent ?? "").includes("A skill"));
    expect(covered()).toBe(false);
  });
});

/** An event stream that never delivers anything: jsdom has no `EventSource`. */
class SilentEventSource {
  readyState = 0;
  onmessage: unknown = null;
  onopen: unknown = null;
  onerror: unknown = null;
  addEventListener(): void {}
  close(): void {}
}

describe("the Workspace picker while ssh cannot reach the machine", () => {
  /** The machine's home `/srv` holds `data/`; ssh lists nothing while the test says it is down. */
  function sshDisk() {
    let down = false;
    stubFetch(async (request) => {
      const { path, query } = request;
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (path === "/api/projects") {
        return json({ projects: [{ projectId: "p", role: "owner", ownerUserId: "admin" }] });
      }
      if (path === "/api/projects/p/agents") return json({ agents: [] });
      if (path === `/api/projects/p/machines/${MACHINE}/dirs`) {
        const at = query.get("path") || "/srv";
        if (down || at !== "/srv") return apiError(404, "dir_not_found");
        const entries = [{ name: "data", path: "/srv/data", kind: "dir" }];
        return json({ path: at, parent: "/", entries, platform: "linux" });
      }
      return apiError(404, "not_found");
    });
    return {
      drop: (value: boolean) => {
        down = value;
      },
    };
  }

  const openFinder = (workspace: string) => {
    vi.stubGlobal("EventSource", SilentEventSource);
    return mount(
      frame(
        h(
          ProjectProvider,
          null,
          h(
            SessionsProvider,
            null,
            h(WorkspaceFinder, {
              open: true,
              onClose: () => {},
              onChoose: () => {},
              projectId: "p",
              workspace,
              machineId: MACHINE,
              title: "Choose a folder",
              clearLabel: "No folder",
            }),
          ),
        ),
      ),
    );
  };
  const finderRows = (): string[] =>
    [...document.querySelectorAll('[role="option"]')].map(
      (r) => r.getAttribute("aria-label") ?? "",
    );

  it("covers a folder it could not list with the machine's state, and lists it once ssh reaches the machine", async () => {
    const disk = sshDisk();
    disk.drop(true);
    await setDown(true);
    await openFinder("");
    await waitFor(() => covered());
    expect(cover()).toContain(S.chat.machineCover.reconnecting(ALIAS));
    expect(cover()).toContain(S.files.machineAwayNote);

    disk.drop(false);
    await setDown(false);
    await waitFor(() => finderRows().includes("data"));
    expect(covered()).toBe(false);
  });

  it("says a folder it could not list on a machine ssh reaches is missing, with no cover", async () => {
    const disk = sshDisk();
    disk.drop(true);
    await openFinder("");
    const missing = S.errors.byCode.dir_not_found;
    await waitFor(() => (document.body.textContent ?? "").includes(missing));
    expect(covered()).toBe(false);
    expect(finderRows()).toEqual([]);
  });
});

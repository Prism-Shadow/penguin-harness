// @vitest-environment jsdom
/**
 * The Files panel (features/workspace/workspace-browser.tsx) on a Workspace on another machine
 * while that machine is out of reach, behind the package's fetch fake: the machine's own routes
 * answer as the hub does for a machine it holds no connection to (503 `not_connected`) while the
 * test says it is down, and the machines account is the test's.
 *
 * - Given a listing and a file on screen, when the machine drops and the reader opens a folder, a
 *   file and presses Refresh, then the listing and the file stay, the machine's status stands at
 *   the panel's foot, and nothing says an error, reports or toasts.
 * - Given a machine that answers, a refusal of its own (a folder the reader may not list) is said
 *   as before.
 * - Given a Workspace on this server, a failed listing is said as before: there is no machine to
 *   wait for.
 * - Given typed changes in an open file, when the machine drops, Save waits with the reason and
 *   the text stays in the editor; once the machine is back, the panel reads afresh without
 *   touching the editor, and Save writes the typed text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { toastStore } from "@prismshadow/penguin-ui";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-server/api";
import { AuthProvider } from "../src/state/auth";
import { WorkspaceBrowser } from "../src/features/workspace/workspace-browser";
import type { FilesScope } from "../src/api/workspace-files";
import { S } from "../src/lib/strings";
import { ADMIN_ME } from "./helpers/admin-settings";
import { button, click, mount, run, settle, type, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { SignedIn } from "./helpers/signed-in";

const MACHINE = "box";
const ALIAS = "studio";

const account = vi.hoisted(() => ({
  machines: [] as MachineInfo[],
  listeners: new Set<() => void>(),
}));
vi.mock("../src/state/machines", async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    account.listeners.add(listener);
    return () => account.listeners.delete(listener);
  };
  return {
    ...(await original<typeof import("../src/state/machines")>()),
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

/** Moves the machine in the account, and tells the panel as the server's push does. */
async function setDown(down: boolean): Promise<void> {
  await run(() => {
    account.machines = [listed(down)];
    for (const listener of account.listeners) listener();
  });
}

let opened = 0;
const ORIGINAL = "first line\n";

/** A Workspace with a file and a folder, on `machine` (null: this server). */
function workspace(machine: string | null) {
  opened += 1;
  const session = `session-${opened}`;
  let text = ORIGINAL;
  let version = 1;
  let down = false;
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
      const entries =
        dir === ""
          ? [
              {
                name: "notes.txt",
                kind: "file",
                sizeBytes: text.length,
                mtime: "2026-11-01T00:00:00Z",
              },
              { name: "later.txt", kind: "file", sizeBytes: 1, mtime: "2026-11-01T00:00:00Z" },
              { name: "logs", kind: "dir", sizeBytes: 0, mtime: "2026-11-01T00:00:00Z" },
            ]
          : [{ name: "run.log", kind: "file", sizeBytes: 1, mtime: "2026-11-01T00:00:00Z" }];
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
    /** The machine's routes stop answering (or answer again); the account is moved apart. */
    drop: (value: boolean) => {
      down = value;
    },
  };
}

async function mountPanel(scope: FilesScope): Promise<void> {
  await mount(
    h(
      MemoryRouter,
      null,
      h(AuthProvider, null, h(SignedIn, null, h(WorkspaceBrowser, { scope, active: true }))),
    ),
  );
  await waitFor(() => row("notes.txt") !== null);
}

const row = (path: string) => document.querySelector<HTMLElement>(`[data-tree-path="${path}"]`);
const rows = () =>
  [...document.querySelectorAll("[data-tree-path]")].map((r) => r.getAttribute("data-tree-path"));
const preview = (): string =>
  [...document.querySelectorAll(".code-surface .line")].map((l) => l.textContent).join("\n");
const band = () => document.querySelector<HTMLElement>('[data-slot="pane-status"]')!;
const errors = () =>
  [...document.querySelectorAll(".text-tone-danger-fg")].map((e) => e.textContent);
const toasts = () => toastStore.getState().items;
const editor = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label]");

beforeEach(async () => {
  toastStore.setState({ items: [] });
  await setDown(false);
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("the Files panel while its machine is out of reach", () => {
  it("keeps the listing and the open file, and shows the machine's status instead of an error", async () => {
    const files = workspace(MACHINE);
    await mountPanel(files.scope);
    await click(row("notes.txt")!);
    await waitFor(() => preview().includes("first line"));

    files.drop(true);
    await setDown(true);
    await click(row("logs")!);
    await click(row("later.txt")!);
    await click(button(S.files.refresh));
    await settle();

    expect(rows()).toHaveLength(3);
    expect(rows()).toEqual(expect.arrayContaining(["notes.txt", "later.txt", "logs"]));
    expect(band().textContent).toContain(S.chat.machineCover.reconnecting(ALIAS));
    expect(band().textContent).toContain(S.files.machine.note(true, false));
    expect(document.body.textContent).toContain(S.files.machine.openLater);
    expect(errors()).toEqual([]);
    expect(toasts()).toEqual([]);
    expect(document.body.textContent).not.toContain(S.files.previewUnsupported);
  });

  it("says a refusal of the machine's own while it answers", async () => {
    const files = workspace(MACHINE);
    files.refuse("logs");
    await mountPanel(files.scope);

    await click(row("logs")!);
    await waitFor(() => toasts().length > 0);

    expect(toasts().map((t) => t.kind)).toEqual(["error"]);
    expect(band().textContent).toBe("");
  });

  it("says a failed listing of a Workspace on this server as before", async () => {
    const files = workspace(null);
    await mountPanel(files.scope);
    files.drop(true);

    await click(button(S.files.refresh));
    await waitFor(() => errors().length > 0);

    expect(band().textContent).toBe("");
  });

  it("keeps typed changes through a drop and saves them once the machine is back", async () => {
    const files = workspace(MACHINE);
    await mountPanel(files.scope);
    await click(row("notes.txt")!);
    await waitFor(() => preview().includes("first line"));
    await click(button(S.common.edit));
    await waitFor(() => editor() !== null);
    await type(editor()!, "first line, edited while it drops\n");

    files.drop(true);
    await setDown(true);
    const save = button(S.files.saveAndClose);
    expect(save.disabled).toBe(true);
    await click(save);
    expect(files.writes()).toBe(0);
    expect(editor()!.value).toBe("first line, edited while it drops\n");
    expect(band().textContent).toContain(S.files.machine.note(true, true));

    files.drop(false);
    await setDown(false);
    await settle();
    expect(editor()!.value).toBe("first line, edited while it drops\n");

    await click(button(S.files.saveAndClose));
    await waitFor(() => editor() === null);
    expect(files.text()).toBe("first line, edited while it drops\n");
    expect(errors()).toEqual([]);
    expect(toasts().map((t) => t.kind)).toEqual(["success"]);
  });
});

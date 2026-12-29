// @vitest-environment jsdom
/**
 * New folder in the Workspace finder (library/workspace/src/web/workspace-finder.tsx), against a server
 * behind the package's fetch fake that keeps a small disk for this server and one for a machine.
 *
 * - Given a folder on screen, when New folder is picked from the menu on the list's empty space,
 *   a name typed and Enter pressed, the folder is made inside it on the browsed machine — this server, or a machine through that
 *   machine's own server — and it is listed and selected without being opened; Choose then
 *   hands back its path on that machine.
 * - Given a name the folder on screen already lists, the reason reads under the field as it is
 *   typed, and Enter sends nothing.
 * - Given a folder of that name made elsewhere since the listing, the server's refusal reads
 *   under the field, the listing is read again, and the folder already there is selected.
 * - Given a folder the server may not write, its refusal reads under the field, the row stays on
 *   the name, and nothing is selected.
 * - Given a disk that lists the new folder in another form (decomposed), that folder is the one
 *   selected; given one that does not list it at all, the row stays open saying so, and nothing
 *   is selected — Choose does not fall back to the folder around it unannounced.
 * - Given the create on its way, neither × nor Escape closes the row; when it lands, the folder
 *   is selected.
 * - Given the row open with a name typed, Escape closes the row and not the finder, nothing is
 *   sent, and the row opens empty the next time.
 * - Given a navigation on its way, the menu's New folder is disabled and the open row is gone, so
 *   no create can run for the folder being left.
 * - Given a folder the server may not read, the menu on its empty space still lists New folder,
 *   disabled, with the reason under it.
 * - From the keyboard, the list's menu key opens that menu with New folder first and focused,
 *   and Ctrl+Shift+N (⇧⌘N on a Mac) opens the name row outright.
 * - In the filter and in the name, the caret keys are the field's own and leave the list's selection
 *   alone; from the filter ↓ steers the list, and Ctrl+↓ and Ctrl+↑ (⌘ on a Mac) open a folder
 *   and go to the one around it.
 * - Given the page around the finder is left and comes back, the finder is in the folder it was
 *   in, with the name half typed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Activity, createElement as h } from "react";
import type { DirEntryInfo, MachinesResponse } from "@prismshadow/penguin-library-machine/contract";
import {
  AuthProvider,
  ProjectProvider,
  MachinesProvider,
  SessionsProvider,
  S,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceFinder } from "@prismshadow/penguin-library-workspace/web/workspace-finder";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  dialogs,
  field,
  menuItem,
  mount,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FetchRequest } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";

const PROJECT = "proj";
const MACHINE = "M1";

const MACHINES: MachinesResponse = {
  machines: [
    {
      id: "ssh:lab",
      alias: "lab",
      machineId: MACHINE,
      installed: { version: "1.0.0", at: "2026-10-26T00:00:00.000Z" },
      local: false,
      connection: { pid: 1 },
      socket: null,
      api: null,
      root: "~/.penguin",
      status: null,
    },
  ],
  imageVersion: null,
  job: null,
  jobs: [],
} as unknown as MachinesResponse;

/** An event stream that never delivers anything: jsdom has no `EventSource`. */
class SilentEventSource {
  readyState = 0;
  onmessage: unknown = null;
  onopen: unknown = null;
  onerror: unknown = null;
  addEventListener(): void {}
  close(): void {}
}

/** A folder's entries on one machine's disk, by path; a missing path does not exist. */
type Disk = Map<string, DirEntryInfo[]>;

const entry = (dir: string, name: string, kind: "dir" | "file" = "dir"): DirEntryInfo => ({
  name,
  path: `${dir}/${name}`,
  kind,
});

interface World {
  /** Folder creates sent so far, on any server. */
  creates(): FetchRequest[];
  /** The next create is refused with this error instead. */
  refuseNext(status: number, code: string): void;
  /** Someone else makes a folder in this server's home, after the finder listed it. */
  madeElsewhere(name: string): void;
  /** The disk keeps a created folder under the name this gives, not the one sent. */
  storeAs(rename: (name: string) => string): void;
  /** The next request of this kind waits until the returned function is called. */
  holdNext(kind: "create" | "list"): () => void;
}

/**
 * This server's home `/home/me` holds `projects/` and `notes.txt`; the machine's `/srv` holds
 * `data/`; `/root` refuses to be read. A create makes the folder on the disk of the server the
 * request reached, or answers 409 `target_exists` when anything is at the path.
 */
function world(): World {
  const disks: Record<"here" | "there", Disk> = {
    here: new Map([
      ["/home", [entry("/home", "me")]],
      ["/home/me", [entry("/home/me", "projects"), entry("/home/me", "notes.txt", "file")]],
      ["/home/me/projects", []],
    ]),
    there: new Map([
      ["/srv", [entry("/srv", "data")]],
      ["/srv/data", []],
    ]),
  };
  const home = { here: "/home/me", there: "/srv" };
  let refusal: { status: number; code: string } | null = null;
  let rename = (name: string) => name;
  const holds: Record<"create" | "list", Promise<void> | null> = { create: null, list: null };
  /** Waits out a hold on `kind`, once. */
  const held = async (kind: "create" | "list") => {
    const hold = holds[kind];
    holds[kind] = null;
    if (hold !== null) await hold;
  };
  const listing = (disk: Disk, path: string) => {
    const entries = disk.get(path);
    if (entries === undefined) return apiError(404, "dir_not_found");
    const parent = path.slice(0, path.lastIndexOf("/")) || "/";
    return json({ path, parent, entries, platform: "linux" });
  };
  const fetch = stubFetch(async (request) => {
    const { method, path, query, machine } = request;
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === "/api/projects") {
      return json({ projects: [{ projectId: PROJECT, role: "owner", ownerUserId: "admin" }] });
    }
    const project = `/api/projects/${PROJECT}`;
    if (path === `${project}/machines`) return json(MACHINES);
    if (path === `${project}/agents`) return json({ agents: [] });
    if (path === `${project}/dirs`) {
      if (query.get("places") !== "1") await held("list");
      const at = query.get("path") || home.here;
      if (at === "/root") return apiError(403, "dir_permission_denied");
      return listing(disks.here, at);
    }
    if (path === `${project}/machines/${MACHINE}/dirs`) {
      return listing(disks.there, query.get("path") || home.there);
    }
    if (path === `${project}/workspace-files/create` && method === "POST") {
      await held("create");
      if (refusal !== null) {
        const answer = apiError(refusal.status, refusal.code);
        refusal = null;
        return answer;
      }
      const disk = machine === MACHINE ? disks.there : disks.here;
      const dir = query.get("workspace") ?? "";
      const { path: name } = request.body as { path: string; kind: string };
      const entries = disk.get(dir);
      if (entries === undefined) return apiError(400, "workspace_not_found");
      if (entries.some((e) => e.name === name)) return apiError(409, "target_exists");
      const stored = rename(name);
      disk.set(dir, [...entries, entry(dir, stored)]);
      disk.set(`${dir}/${stored}`, []);
      return new Response(null, { status: 204 });
    }
    return apiError(404, "not_found");
  });
  return {
    creates: () =>
      fetch.requests.filter(
        (r) => r.method === "POST" && r.path === `/api/projects/${PROJECT}/workspace-files/create`,
      ),
    refuseNext: (status, code) => {
      refusal = { status, code };
    },
    madeElsewhere: (name) => {
      const dir = home.here;
      disks.here.set(dir, [...(disks.here.get(dir) ?? []), entry(dir, name)]);
    },
    storeAs: (next) => {
      rename = next;
    },
    holdNext: (kind) => {
      let release = () => {};
      holds[kind] = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

/** Mounts the finder, open, on `machineId`'s home (or `workspace`, revealed in its parent). */
async function openFinder(opts: { machineId?: string | null; workspace?: string } = {}) {
  const onChoose = vi.fn();
  vi.stubGlobal("EventSource", SilentEventSource);
  const at = (mode: "visible" | "hidden") =>
    h(
      AuthProvider,
      null,
      h(
        SignedIn,
        null,
        h(
          ProjectProvider,
          null,
          h(
            MachinesProvider,
            null,
            h(
              SessionsProvider,
              null,
              h(Activity, {
                mode,
                children: h(WorkspaceFinder, {
                  open: true,
                  onClose: () => {},
                  onChoose,
                  projectId: PROJECT,
                  workspace: opts.workspace ?? "",
                  machineId: opts.machineId ?? null,
                  title: "Choose a folder",
                  clearLabel: "No folder",
                }),
              }),
            ),
          ),
        ),
      ),
    );
  const { rerender } = await mount(at("visible"));
  // The address bar names a folder once the first listing (or its refusal) has landed.
  await waitFor(() => document.querySelector('[aria-current="page"]') !== null);
  /** The page around the finder is left, and comes back. */
  const leaveAndReturn = async () => {
    await rerender(at("hidden"));
    await settle();
    await rerender(at("visible"));
    await settle();
  };
  return { onChoose, leaveAndReturn };
}

/** The names the list shows, in order. */
const rows = (): string[] =>
  [...document.querySelectorAll('[role="option"]')].map((r) => r.getAttribute("aria-label") ?? "");

/** The selected row's name, or null. */
const selectedRow = (): string | null =>
  document.querySelector('[role="option"][aria-selected="true"]')?.getAttribute("aria-label") ??
  null;

/** What the new-folder row says under its field, or null when it says nothing. */
const note = (): string | null => {
  const id = nameField().getAttribute("aria-describedby");
  return id === null ? null : (document.getElementById(id)?.textContent ?? null);
};

const cancelButton = () => button(S.chat.finder.newFolderCancel);

const nameField = () => field(S.files.newFolderName) as HTMLInputElement;
const hasNameField = () =>
  document.querySelector(`input[aria-label="${S.files.newFolderName}"]`) !== null;

const press = (target: Element, key: string, mods: KeyboardEventInit = {}) =>
  run(() =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods }),
    ),
  );

/** The list, whose empty space stands for the folder on screen. */
const list = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>("[data-finder-here]");
  if (found === null) throw new Error("no list on screen");
  return found;
};

/** A secondary click on the list's empty space. */
const rightClickList = () =>
  run(() =>
    list().dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: 40,
        clientY: 60,
      }),
    ),
  );

const newFolderItem = () => menuItem(S.files.newFolder);

/** New folder the way the pointer reaches it: the empty space's menu, then its row. */
async function startNewFolder() {
  await rightClickList();
  await click(newFolderItem());
}

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("new folder in the Workspace finder", () => {
  it.each([
    { where: "this server", machineId: null, home: "/home/me", made: "/home/me/drafts" },
    { where: "a machine", machineId: MACHINE, home: "/srv", made: "/srv/drafts" },
  ])(
    "on $where, a named folder is made where the finder stands, selected without opening, and Choose takes it",
    async ({ machineId, home, made }) => {
      const server = world();
      const { onChoose } = await openFinder({ machineId });

      await startNewFolder();
      await type(nameField(), " drafts ");
      await press(nameField(), "Enter");
      await waitFor(() => selectedRow() === "drafts");

      expect(server.creates().map((r) => [r.machine, r.query.get("workspace"), r.body])).toEqual([
        [machineId, home, { path: "drafts", kind: "dir" }],
      ]);
      expect(hasNameField()).toBe(false);
      expect(rows()).toContain("drafts");
      // Still in the folder it was made in: the address bar's current segment is that folder.
      expect(document.querySelector('[aria-current="page"]')?.textContent).toBe(
        home.split("/").pop(),
      );

      await click(button(S.chat.finder.choose));
      expect(onChoose).toHaveBeenCalledWith(made, machineId);
    },
  );

  it("a name the folder already lists is refused as it is typed, and Enter sends nothing", async () => {
    const server = world();
    await openFinder();

    await startNewFolder();
    await type(nameField(), "notes.txt");
    expect(note()).toBe(S.chat.finder.newFolderExists("notes.txt"));

    await press(nameField(), "Enter");
    expect(server.creates()).toEqual([]);
    expect(nameField().value).toBe("notes.txt");
  });

  it("a folder made elsewhere meanwhile is refused, read back and selected, with the reason kept", async () => {
    const server = world();
    const { onChoose } = await openFinder();
    server.madeElsewhere("drafts");

    await startNewFolder();
    await type(nameField(), "drafts");
    await press(nameField(), "Enter");
    await waitFor(() => selectedRow() === "drafts");

    expect(note()).toBe(S.chat.finder.newFolderExists("drafts"));
    expect(nameField().value).toBe("drafts");
    await click(button(S.chat.finder.choose));
    expect(onChoose).toHaveBeenCalledWith("/home/me/drafts", null);
  });

  it("a folder the server may not write is refused with the reason under the field, the row kept", async () => {
    const server = world();
    await openFinder();
    server.refuseNext(403, "dir_write_denied");

    await startNewFolder();
    await type(nameField(), "drafts");
    await press(nameField(), "Enter");
    await waitFor(() => note() !== null);

    expect(note()).toBe(S.errors.byCode.dir_write_denied);
    expect(nameField().value).toBe("drafts");
    expect(selectedRow()).toBeNull();
    expect(rows()).not.toContain("drafts");
  });

  it("a folder the disk lists decomposed is still the one selected", async () => {
    const server = world();
    const { onChoose } = await openFinder();
    server.storeAs((name) => name.normalize("NFD"));

    await startNewFolder();
    await type(nameField(), "Café");
    await press(nameField(), "Enter");
    await waitFor(() => selectedRow() !== null);

    expect(hasNameField()).toBe(false);
    await click(button(S.chat.finder.choose));
    expect(onChoose).toHaveBeenCalledWith(`/home/me/${"Café".normalize("NFD")}`, null);
  });

  it("a folder made but not listed keeps the row open saying so, and selects nothing", async () => {
    const server = world();
    await openFinder();
    server.storeAs(() => "something-else");

    await startNewFolder();
    await type(nameField(), "drafts");
    await press(nameField(), "Enter");
    await waitFor(() => note() !== null);

    expect(note()).toBe(S.chat.finder.newFolderNotListed("drafts"));
    expect(selectedRow()).toBeNull();
  });

  it("while the create is on its way, neither × nor Escape closes the row, and it lands selected", async () => {
    const server = world();
    await openFinder();
    const release = server.holdNext("create");

    await startNewFolder();
    await type(nameField(), "drafts");
    await press(nameField(), "Enter");
    expect(cancelButton().disabled).toBe(true);
    await press(nameField(), "Escape");
    expect(nameField().value).toBe("drafts");

    await run(release);
    await waitFor(() => selectedRow() === "drafts");
    expect(hasNameField()).toBe(false);
  });

  it("Escape closes the row and not the finder, sends nothing, and the row opens empty again", async () => {
    const server = world();
    await openFinder();

    await startNewFolder();
    await type(nameField(), "drafts");
    await press(nameField(), "Escape");

    expect(hasNameField()).toBe(false);
    expect(dialogs()).toHaveLength(1);
    expect(server.creates()).toEqual([]);

    await startNewFolder();
    expect(nameField().value).toBe("");
  });

  it("a navigation on its way closes the row and disables New folder, so nothing is made where the finder was", async () => {
    const server = world();
    await openFinder();
    await startNewFolder();
    await type(nameField(), "drafts");
    const release = server.holdNext("list");

    await click(button(S.chat.finder.up));

    expect(hasNameField()).toBe(false);
    await rightClickList();
    expect(newFolderItem().getAttribute("aria-disabled")).toBe("true");
    await run(release);
    await waitFor(() => rows().includes("me"));
    expect(server.creates()).toEqual([]);
  });

  it("a folder the server may not read keeps New folder in its menu, disabled, saying why", async () => {
    world();
    await openFinder({ workspace: "/root/inner" });
    await waitFor(() => document.body.textContent?.includes(S.chat.finder.deniedTitle) === true);

    await rightClickList();
    expect(newFolderItem().getAttribute("aria-disabled")).toBe("true");
    expect(newFolderItem().textContent).toContain(S.chat.finder.deniedTitle);
  });

  it("stays in its folder, with the name half typed, when its page is left and comes back", async () => {
    world();
    const { leaveAndReturn } = await openFinder({ workspace: "/home/me/projects" });
    await click(button(S.chat.finder.up));
    await waitFor(() => rows().includes("me"));
    await startNewFolder();
    await type(nameField(), "drafts");

    await leaveAndReturn();
    expect(rows()).toEqual(["me"]);
    expect(nameField().value).toBe("drafts");
  });

  it("from the keyboard, the list's menu key offers New folder first, and Ctrl+Shift+N opens the row outright", async () => {
    const server = world();
    await openFinder();

    await press(list(), "ContextMenu");
    expect(document.activeElement).toBe(newFolderItem());
    await click(newFolderItem());
    expect(document.activeElement).toBe(nameField());
    await press(nameField(), "Escape");
    expect(hasNameField()).toBe(false);

    await press(list(), "N", { ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(nameField());
    await type(nameField(), "drafts");
    await press(nameField(), "Enter");
    await waitFor(() => selectedRow() === "drafts");
    expect(server.creates()).toHaveLength(1);
  });

  it("leaves the caret keys to the text fields", async () => {
    world();
    await openFinder();
    const filter = field(S.chat.finder.filter);
    await press(filter, "ArrowDown");
    const selected = selectedRow();
    expect(selected).not.toBeNull();
    await startNewFolder();

    /** Whether the browser may do with the key what it does in a text field. */
    const isFieldsOwn = async (target: Element, key: string) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      await run(() => target.dispatchEvent(event));
      return !event.defaultPrevented;
    };
    for (const target of [filter, nameField()])
      for (const key of ["ArrowLeft", "ArrowRight", "Home", "End"])
        expect(await isFieldsOwn(target, key), key).toBe(true);
    expect(selectedRow()).toBe(selected);
  });

  it("opens a folder and goes back up from the filter, where the focus starts", async () => {
    world();
    await openFinder({ workspace: "/home/me/projects" });
    const here = () => document.querySelector('[aria-current="page"]')?.textContent;
    const filter = field(S.chat.finder.filter);
    expect(document.activeElement).toBe(filter);
    expect(here()).toBe("me");

    await press(filter, "ArrowDown", { ctrlKey: true });
    await waitFor(() => here() === "projects");
    await press(field(S.chat.finder.filter), "ArrowUp", { ctrlKey: true });
    await waitFor(() => here() === "me");
  });
});

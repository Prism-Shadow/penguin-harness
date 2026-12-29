/** @vitest-environment jsdom */
/**
 * - A bulk close across machines leaves failed groups selected and offers a targeted retry.
 * - Files lists archived workspaces without reading any resource counts.
 * - A Browser count refresh removes the last closed page’s Session, and an empty Session
 *   shortcut still opens its own workbench, docking it beside its Session as a returning tool
 *   (one that leaves a dock the user put away where it is).
 * - Searching the Browser directory finds an archived child beyond the first page.
 * - The directory of a tool whose page is built anew takes up its search and its rows, for the same
 *   person alone; what is gone meanwhile leaves with the answer.
 * - A directory kept off screen and shown again keeps what it showed while it reads anew: without a
 *   word when the answer is quick, with "Loading…" under it when it takes its time.
 * - A row whose terminals or pages were closed since it was read still opens, and says so.
 * - A read nobody asked for that fails on its way leaves the rows, with a word and Retry under them;
 *   one the server refuses takes them. Retry that fails says why and leaves them too.
 * - Terminal and Browser with nothing open have the button that opens one: beside the last
 *   conversation, or a new chat when there is none.
 */
import { Activity, act, createElement as h } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { SessionWorkbenchPage } from "@prismshadow/penguin-library-session/web/dock/session-workbench-page";
import { NothingOpen } from "@prismshadow/penguin-library-session/web/dock/tool-page";
import { ApiError } from "../src/api/client";
import { HttpStatusError } from "../src/lib/terminal-http";
import { en } from "../src/lib/strings-en";
import { setActiveStrings, zh } from "../src/lib/strings";
import {
  button,
  click,
  field,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
} from "./helpers/dom";

const fixture = vi.hoisted(() => {
  const agent = { agentId: "author" };
  const machines = [
    { machine: { machineId: "remote-a", label: "Studio" }, live: true, agents: [agent] },
    { machine: { machineId: "remote-b", label: "Workshop" }, live: true, agents: [agent] },
    { machine: { machineId: "offline", label: "Away" }, live: false, agents: [] },
  ];
  const row = {
    agentId: agent.agentId,
    projectId: "project",
    sessionId: "shared",
    title: "Notes",
    workspace: "/notes",
    lastActiveAt: "2026-11-23T09:00:00Z",
  };
  return {
    reader: "ida",
    agent,
    agents: [agent],
    machines,
    row,
    counts: vi.fn(),
    close: vi.fn(),
    open: vi.fn(),
    get: vi.fn(),
    list: vi.fn(),
    told: vi.fn(),
  };
});
vi.mock("@prismshadow/penguin-kit", async (original) => {
  const kit = await original<typeof import("@prismshadow/penguin-kit")>();
  return { ...kit, toast: Object.assign(() => "", kit.toast, { info: fixture.told }) };
});
vi.mock("../src/state/project", () => ({
  useProject: () => ({ currentProject: { projectId: "project" }, agents: fixture.agents }),
}));
vi.mock("../src/state/auth", async (original) => ({
  ...(await original<typeof import("../src/state/auth")>()),
  useAuth: () => ({ user: { userId: fixture.reader } }),
}));
vi.mock("../src/lib/machine-agent-lists", async (original) => ({
  ...(await original<typeof import("../src/lib/machine-agent-lists")>()),
  useMachineAgents: () => ({ lists: fixture.machines }),
}));
vi.mock("../src/lib/page-workspace-context", () => ({
  usePageWorkspace: () => ({ openBesideSession: fixture.open }),
}));
vi.mock("@prismshadow/penguin-library-session/web/dock/panel-registry", () => ({
  useSessionWorkbenchPanels: () => [
    { id: "terminal", label: () => "Terminal" },
    { id: "builtin-browser", label: () => "Browser" },
    { id: "workspace", label: () => "Files" },
  ],
}));
vi.mock("../src/api/endpoints", () => ({ listSessions: fixture.list, getSession: fixture.get }));
vi.mock("../src/lib/session-resource-counts", () => ({
  listSessionResourceCounts: fixture.counts,
  closeSessionResources: fixture.close,
}));

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.resetAllMocks();
  fixture.reader = "ida";
  setActiveStrings(zh);
});

async function directory(kind: string) {
  await mount(
    h(
      MemoryRouter,
      { initialEntries: ["/session-tools/" + kind] },
      h(Routes, null, h(Route, { path: "/session-tools/:kind", element: h(SessionWorkbenchPage) })),
    ),
  );
}

it.each(["terminal", "builtin-browser"])("%s retries only the failed machine", async (kind) => {
  const unit = kind === "terminal" ? "terminal" : "page";
  setActiveStrings(en);
  const live = new Map<string | null, number>([
    [null, 1],
    ["remote-a", 2],
  ]);
  fixture.get.mockResolvedValue({ session: fixture.row });
  // As these requests fail (lib/terminal-http.ts): the path stays in the log.
  const refused = new HttpStatusError(403, "GET /api/x → 403", "forbidden", "Not permitted");
  fixture.counts.mockImplementation(async (_kind, _project, machine: string | null) => {
    if (machine === "remote-b") throw refused;
    return { shared: live.get(machine) ?? 0 };
  });
  let retry = false;
  fixture.close.mockImplementation(
    async (_kind, _project, machine: string | null, ids: string[]) => {
      expect(ids).toEqual(["shared"]);
      if (machine === "remote-a" && !retry)
        return { results: [{ sessionId: "shared", closed: 0, error: "close_failed" }] };
      const count = live.get(machine) ?? 0;
      live.set(machine, 0);
      return { results: [{ sessionId: "shared", closed: count }] };
    },
  );
  await directory(kind);
  // The kit's Checkbox: a role="checkbox" control that carries the label and aria-checked.
  const checkbox = (host: string) =>
    document.querySelector<HTMLElement>(
      '[role="checkbox"][aria-label="Select Session Notes (' + host + ')"]',
    )!;
  await waitFor(() => checkbox("Studio") !== null);
  expect(checkbox("Workshop")).toBeNull();
  expect(fixture.list).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Away (Unavailable)");
  expect(document.body.textContent).toContain("Workshop: Not permitted");
  const activateRow = checkbox("Studio")
    .closest("li")!
    .querySelector<HTMLElement>('[data-slot="item"]')!;
  await click(activateRow);
  expect(fixture.open).toHaveBeenCalledWith(
    "shared",
    expect.objectContaining({ path: expect.stringContaining("machine=remote-a") }),
    expect.objectContaining({
      projectId: "project",
      machineId: "remote-a",
      session: fixture.row,
    }),
    // The directory stands alone here, in no panel the Session's tool could open in.
    { from: undefined },
  );
  expect(fixture.close).not.toHaveBeenCalled();
  await click(checkbox("This machine"));
  await click(checkbox("Studio"));
  await click(button("Close selected resources (2)"));
  const confirm = () => document.querySelector<HTMLElement>('[role="alertdialog"]')!;
  expect(confirm().textContent).toContain("Notes (This machine) 1 open " + unit);
  expect(confirm().textContent).toContain("Notes (Studio) 2 open " + unit + "s");
  await click(button("Close"));
  await waitFor(
    () => document.body.textContent?.includes("Studio (shared): close_failed") === true,
  );
  // A closed row fades out (the list's presence) before it leaves.
  await waitForMotion(() => checkbox("This machine") === null);
  expect(checkbox("Studio").getAttribute("aria-checked")).toBe("true");
  retry = true;
  await click(button("Close selected resources (1)"));
  await click(button("Close"));
  await waitForMotion(() => checkbox("Studio") === null);
  const targets = fixture.close.mock.calls.map((call) => call[2]);
  expect(targets.slice(0, 2)).toEqual(expect.arrayContaining([null, "remote-a"]));
  expect(targets.slice(2)).toEqual(["remote-a"]);
});

it("lists archived workspaces by path without counting terminal or browser resources", async () => {
  setActiveStrings(en);
  fixture.list.mockResolvedValue({ sessions: [{ ...fixture.row, archived: true }] });
  await directory("workspace");
  await waitFor(() => document.body.textContent?.includes("/notes") === true);
  expect(document.body.textContent).toContain("Archived");
  expect(document.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
  expect(fixture.counts).not.toHaveBeenCalled();
});

it("removes the Session when its last page closes and can open that empty Session by its shortcut", async () => {
  setActiveStrings(en);
  let pages = 2;
  fixture.counts.mockImplementation(async (_kind, _project, machine) =>
    machine === "remote-a" ? { shared: pages } : {},
  );
  fixture.get.mockResolvedValue({ session: fixture.row });
  await directory("builtin-browser");
  await waitFor(() => document.body.textContent?.includes("2 open pages") === true);
  expect(document.querySelectorAll("li")).toHaveLength(1);
  expect(document.querySelector("li")?.textContent).toContain("Studio");
  expect(fixture.list).not.toHaveBeenCalled();
  pages = 0;
  await run(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() => document.body.textContent?.includes("No open browser pages") === true);
  // The Session's row fades out (the list's presence) before it leaves.
  await waitForMotion(() => document.querySelector("li") === null);
  expect(document.querySelector("li")).toBeNull();
  expect(fixture.open).not.toHaveBeenCalled();
  await unmountAll();
  await directory("builtin-browser?project=project&session=shared&machine=remote-a");
  await waitFor(() => fixture.open.mock.calls.length === 1);
  expect(fixture.open).toHaveBeenCalledWith(
    "shared",
    expect.objectContaining({ path: expect.stringContaining("machine=remote-a") }),
    { projectId: "project", machineId: "remote-a", session: fixture.row },
    { returning: true },
  );
});

it("finds an archived child outside the first page of browser owners and excludes other Projects", async () => {
  setActiveStrings(en);
  vi.useFakeTimers();
  const ids = Array.from({ length: 33 }, (_, i) => "owner-" + String(i).padStart(2, "0"));
  fixture.counts.mockImplementation(async (_kind, _project, machine) =>
    machine === null ? Object.fromEntries(ids.map((id) => [id, 1])) : {},
  );
  fixture.get.mockImplementation(async (id: string) => ({
    session: {
      ...fixture.row,
      sessionId: id,
      ...(id === ids[0] ? { projectId: "another", title: "Recipe elsewhere" } : {}),
      ...(id === ids.at(-1) ? { title: "Recipe", source: "subagent", archived: true } : {}),
    },
  }));
  await directory("builtin-browser");
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(document.body.textContent).not.toContain("Recipe");
  const search = field("Search Sessions with open browser pages");
  await type(search, "recipe");
  await act(() => vi.advanceTimersByTimeAsync(150));
  const row = document.querySelector("li");
  expect(row?.textContent).toContain("Archived");
  expect(row?.textContent).toContain("Subagent");
  expect(row?.textContent).toContain(ids.at(-1));
  expect(document.querySelectorAll("li")).toHaveLength(1);
  await type(search, "no match");
  await act(() => vi.advanceTimersByTimeAsync(150));
  expect(document.body.textContent).toContain("No matching Sessions.");
  expect(document.body.textContent).not.toContain("No open browser pages");
  expect(fixture.list).not.toHaveBeenCalled();
});

it.each([
  ["terminal", "New terminal"],
  ["builtin-browser", "Open the browser"],
] as const)("opens the %s beside the last conversation when none is open", async (kind, action) => {
  setActiveStrings(en);
  const last = { ...fixture.row, workspace: "/work/penguin-site" } as unknown as SessionInfo;
  const opened = vi.fn();
  await mount(h(MemoryRouter, null, h(NothingOpen, { kind, last, onOpen: opened })));
  if (kind === "terminal") expect(document.body.textContent).toContain("in penguin-site");
  await click(button(action));
  expect(opened).toHaveBeenCalledWith(last);
});

it("offers a new chat when there is no conversation to open a terminal beside", async () => {
  setActiveStrings(en);
  fixture.counts.mockResolvedValue({});
  await directory("terminal");
  await waitFor(() => document.body.textContent?.includes("No open terminals") === true);
  const way = [...document.querySelectorAll("a")].find((a) => a.textContent === "New chat");
  expect(way?.getAttribute("href")).toBe("/chat/new");
});

it("keeps what it showed when the reader comes back to it", async () => {
  setActiveStrings(en);
  fixture.get.mockResolvedValue({ session: fixture.row });
  let open: Record<string, number> = {};
  fixture.counts.mockImplementation(async (_kind, _project, machine: string | null) =>
    machine === null ? open : {},
  );
  // Back and Forward keep a page in a hidden <Activity> (lib/page-slot.tsx).
  const page = (mode: "visible" | "hidden") =>
    h(Activity, {
      mode,
      children: h(
        MemoryRouter,
        { initialEntries: ["/session-tools/terminal"] },
        h(
          Routes,
          null,
          h(Route, { path: "/session-tools/:kind", element: h(SessionWorkbenchPage) }),
        ),
      ),
    });
  const shown = await mount(page("visible"));
  const text = () => document.body.textContent ?? "";
  await waitFor(() => text().includes("No open terminals"));

  let answer = Promise.withResolvers<void>();
  const late = () =>
    fixture.counts.mockImplementation(async (_kind, _project, machine: string | null) => {
      await answer.promise;
      return machine === null ? open : {};
    });
  const back = async () => {
    await shown.rerender(page("hidden"));
    late();
    const asked = fixture.counts.mock.calls.length;
    await shown.rerender(page("visible"));
    await waitFor(() => fixture.counts.mock.calls.length > asked);
  };
  await back();
  expect(text()).toContain("No open terminals");
  expect(text()).not.toContain("Loading");
  // An answer that takes its time: the page says that it is still asking, under what stood there.
  await waitForMotion(() => text().includes("Loading"));
  expect(text()).toMatch(/No open terminals.*Loading/s);
  open = { shared: 2 };
  await run(() => answer.resolve());
  await waitFor(() => text().includes("Notes"));
  expect(text()).not.toContain("Loading");

  // The list too, and it takes what changed meanwhile.
  answer = Promise.withResolvers<void>();
  await back();
  expect(text()).toContain("Notes");
  expect(text()).not.toContain("Loading");
  await waitForMotion(() => text().includes("Loading"));
  expect(text()).toMatch(/Notes.*2 open terminals.*Loading/s);
  open = {};
  await run(() => answer.resolve());
  await waitFor(() => text().includes("No open terminals"));
  expect(text()).not.toContain("Loading");

  // A quick answer: the word never comes, also not after its time.
  const said: string[] = [];
  const watch = new MutationObserver(() => said.push(text()));
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  answer = Promise.withResolvers<void>();
  await back();
  await run(() => answer.resolve());
  await new Promise((done) => setTimeout(done, 400));
  watch.disconnect();
  expect(said.filter((words) => words.includes("Loading"))).toEqual([]);
});

it.each([
  ["terminal", "The terminals of “Notes” were closed in the meantime"],
  ["builtin-browser", "The browser pages of “Notes” were closed in the meantime"],
] as const)("opens a row of %s whose resources are gone, and says so", async (kind, words) => {
  setActiveStrings(en);
  fixture.get.mockResolvedValue({ session: fixture.row });
  let open: Record<string, number> = { shared: 2 };
  fixture.counts.mockImplementation(async (_kind, _project, machine: string | null) =>
    machine === null ? open : {},
  );
  await directory(kind);
  await waitFor(() => document.body.textContent!.includes("Notes"));
  const row = () => [...document.querySelectorAll("li button")].at(-1) as HTMLElement;
  await click(row());
  expect(fixture.told).not.toHaveBeenCalled();
  open = {};
  await click(row());
  await waitFor(() => fixture.told.mock.calls.length > 0);
  expect(fixture.told).toHaveBeenCalledWith(words);
});

it("takes up the search and the rows of the page that was left", async () => {
  setActiveStrings(en);
  const chat = (title: string) => ({ ...fixture.row, sessionId: title, title });
  let there = ["Boat one", "Boat two", "Harbour"].map(chat);
  let answer = Promise.resolve();
  fixture.list.mockImplementation(async (_project, _agent, { search = "" }, machine) => {
    await answer;
    const sessions = there.filter(({ title }) => title.toLowerCase().includes(search));
    return { sessions: machine === null ? sessions : [] };
  });
  await directory("workspace");
  const text = () => document.body.textContent ?? "";
  await waitFor(() => text().includes("Harbour"));
  await type(field(en.dock.searchSessions), "boat");
  await waitForMotion(() => text().includes("Boat two") && !text().includes("Harbour"));

  await unmountAll();
  there = [chat("Boat one")];
  const late = Promise.withResolvers<void>();
  answer = late.promise;
  await directory("workspace");
  expect(field(en.dock.searchSessions).value).toBe("boat");
  expect(text()).toContain("Boat one");
  expect(text()).toContain("Boat two");
  await waitFor(() => fixture.list.mock.calls.length > 0);
  expect(text()).not.toContain("Loading");
  await run(() => late.resolve());
  await waitForMotion(() => !text().includes("Boat two"));
  expect(text()).toContain("Boat one");

  await unmountAll();
  answer = Promise.withResolvers<void>().promise;
  fixture.reader = "bo";
  await directory("workspace");
  expect(field(en.dock.searchSessions).value).toBe("");
  expect(text()).not.toContain("Boat");
});

it("keeps the rows of the page that was left when reading them again fails", async () => {
  setActiveStrings(en);
  fixture.reader = "cleo";
  const chat = (title: string) => ({ ...fixture.row, sessionId: title, title });
  let fails: Error | null = null;
  let there = ["Boat one", "Boat two"].map(chat);
  fixture.list.mockImplementation(async (_project, _agent, _query, machine) => {
    if (fails) throw fails;
    return { sessions: machine === null ? there : [] };
  });
  const text = () => document.body.textContent ?? "";
  const failed = en.common.refreshFailed;
  await directory("workspace");
  await waitFor(() => text().includes("Boat two"));

  await unmountAll();
  fails = new ApiError(500, "internal", "The server hit an internal error");
  await directory("workspace");
  await waitForMotion(() => text().includes(failed));
  expect(text()).toMatch(/Boat one.*Boat two/s);
  expect(text()).not.toContain("internal error");

  await click(button("Retry"));
  await waitForMotion(() => text().includes("internal error"));
  expect(text()).toMatch(/Boat one.*Boat two/s);
  expect(text()).not.toContain(failed);

  fails = null;
  there = [chat("Boat one")];
  await click(button("Retry"));
  await waitForMotion(() => !text().includes("Boat two"));
  expect(text()).toContain("Boat one");
  expect(text()).not.toContain("internal error");

  await unmountAll();
  fails = new ApiError(403, "forbidden", "Not permitted");
  await directory("workspace");
  await waitForMotion(() => text().includes("Not permitted"));
  await waitForMotion(() => !text().includes("Boat"));
});

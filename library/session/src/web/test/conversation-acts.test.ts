// @vitest-environment jsdom
/**
 * The acts on a conversation (session-list/conversation-acts.tsx) and the pins they share
 * (session-list/use-pinned-sessions.ts), against the fetch fake.
 *
 * - A menu gets only the acts that work: an archived conversation is neither pinned nor archived,
 *   one of another Project is not forked.
 * - A pin set anywhere shows everywhere, in the conversation's own Project, and is read again when
 *   another page of the app wrote it.
 * - Renaming asks in a dialog that says why it was refused and stays open; once it lands, the caller
 *   hears the new row, and that the dialog has closed.
 * - Archiving stops nothing: its line says whether the work goes on or waits for an approval, and
 *   its Undo brings the row back. A person who opened something else by the time the server
 *   answers, or by the time they undo it, stays there; a refusal is said.
 * - Archiving or deleting keeps a held row in step and never puts one in that the list does not
 *   hold; deleting leaves nothing behind of the conversation, and leaves the page only when it was
 *   the one open, also when a tool stands beside it.
 */
import { createElement as h } from "react";
import { Toaster, toast } from "@prismshadow/penguin-kit";
import { toastStore } from "@prismshadow/penguin-ui";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  AuthProvider,
  LocaleProvider,
  ProjectProvider,
  S,
  createSessionsStore,
} from "@prismshadow/penguin-web/internal";
import {
  archiveConversation,
  deleteConversation,
  useConversationActs,
  type ActPlace,
  type ConversationActs,
} from "@prismshadow/penguin-library-session/web/session-list/conversation-acts";
import { AFTER_DELETE } from "@prismshadow/penguin-library-session/web/lib/leaving-session";
import {
  loadPinnedSessions,
  savePinnedSessions,
} from "@prismshadow/penguin-library-session/web/session-list/pinned-sessions";
import {
  pinnedSessionsOf,
  usePinnedSessions,
} from "@prismshadow/penguin-library-session/web/session-list/use-pinned-sessions";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const PROJECT = "proj";

afterEach(async () => {
  // An Undo still offered goes with its test: the next one's would bring its line back.
  await run(() => toast.close("offer-undo"));
  await unmountAll();
  localStorage.clear();
});

const session = (over: Partial<SessionInfo> = {}): SessionInfo =>
  ({
    sessionId: "session-1",
    projectId: PROJECT,
    agentId: "a1",
    title: "Tide tables",
    workspace: "/srv/harbour",
    source: "user",
    status: "idle",
    hasTrace: true,
    archived: false,
    createdAt: "2026-12-20T00:00:00.000Z",
    lastActiveAt: "2026-12-20T00:00:00.000Z",
    ...over,
  }) as SessionInfo;

/** The account and its Project, and a server that takes every change to a conversation. */
const server = () =>
  stubFetch((request) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === "/api/projects") {
      const project = { projectId: PROJECT, name: "Project", role: "owner", ownerUserId: "admin" };
      return json({ projects: [{ ...project, createdAt: "2026-01-01T00:00:00Z" }] });
    }
    if (request.path === `/api/projects/${PROJECT}/agents`) return json({ agents: [] });
    if (request.path === "/api/sessions/session-1" && request.method === "PATCH")
      return json({ session: { ...session(), ...(request.body as object) } });
    if (request.path === "/api/sessions/session-1" && request.method === "DELETE")
      return json({ ok: true });
    return apiError(404, "not_found");
  });

/** The hook on a page of its own, handed out as `acts`; `pins` is what a second surface shows. */
async function mountActs(address = "/") {
  const seen = {
    acts: null as unknown as ConversationActs,
    pins: new Set() as ReadonlySet<string>,
    renders: 0,
    address,
  };
  function Host() {
    seen.address = useLocation().pathname;
    seen.acts = useConversationActs();
    seen.renders += 1;
    return seen.acts.dialogs;
  }
  function Pins() {
    seen.pins = usePinnedSessions(PROJECT);
    return null;
  }
  await mount(
    h(
      MemoryRouter,
      { initialEntries: [address] },
      h(LocaleProvider, null, h(AuthProvider, null, h(ProjectProvider, null, h(Host), h(Pins)))),
    ),
  );
  await waitFor(() => seen.acts.run(session()).fork !== undefined);
  return seen;
}

const place = (over: Partial<ActPlace> = {}): ActPlace => ({
  navigate: vi.fn(),
  user: null,
  projectId: PROJECT,
  setCurrentAgentId: vi.fn(),
  store: createSessionsStore(),
  activeSessionId: null,
  ...over,
});
const at = (over?: Partial<ActPlace>) => ({ current: place(over) });

describe("what a conversation's menu is given", () => {
  it("leaves out what cannot work on the conversation", async () => {
    server();
    const seen = await mountActs();
    const acts = (s: SessionInfo) => Object.keys(seen.acts.run(s)).sort();
    const all = ["archive", "copy", "delete", "fork", "messaging", "pin", "rename"];
    expect(acts(session())).toEqual(all);
    expect(acts(session({ projectId: "other" }))).toEqual(all.filter((id) => id !== "fork"));
    expect(acts(session({ archived: true }))).toEqual(
      all.filter((id) => id !== "pin" && id !== "archive"),
    );
  });
});

describe("pins", () => {
  it("shows a pin everywhere, in the conversation's own Project", async () => {
    server();
    const seen = await mountActs();
    await run(() => seen.acts.run(session()).pin!());
    expect([...seen.pins]).toEqual(["session-1"]);
    expect([...loadPinnedSessions(PROJECT)]).toEqual(["session-1"]);
    await run(() => seen.acts.run(session({ projectId: "other", sessionId: "s2" })).pin!());
    expect([...seen.pins]).toEqual(["session-1"]);
    expect([...loadPinnedSessions("other")]).toEqual(["s2"]);
    await run(() => seen.acts.run(session()).pin!());
    expect(seen.pins.size).toBe(0);
  });

  it("is the same set until something changes it, and reads what another page wrote", () => {
    const first = pinnedSessionsOf(PROJECT);
    expect(pinnedSessionsOf(PROJECT)).toBe(first);
    savePinnedSessions(PROJECT, new Set(["session-9"]));
    expect([...pinnedSessionsOf(PROJECT)]).toEqual(["session-9"]);
  });
});

describe("the dialogs", () => {
  it("renames, says why it could not, and tells the caller what changed and when it closed", async () => {
    const fetch = server();
    const seen = await mountActs();
    const heard: string[] = [];
    const options = {
      onChanged: (row: SessionInfo | null) => heard.push(`changed ${row?.title}`),
      onClosed: () => heard.push("closed"),
    };
    const before = seen.renders;
    await run(() => seen.acts.run(session(), options).rename!());
    // The question is the dialogs' own state: the surface that asked is not drawn again.
    expect(seen.renders).toBe(before);
    const field = () => document.querySelector<HTMLInputElement>("#rename-session")!;
    expect(field().value).toBe("Tide tables");

    fetch.answer(() => apiError(500, "internal"));
    await type(field(), "Harbour tides");
    await click(button(S.common.save));
    await waitFor(() => field().getAttribute("aria-invalid") === "true");
    expect(heard).toEqual([]);

    fetch.answer((request) =>
      json({ session: { ...session(), ...(request.body as { title: string }) } }),
    );
    await click(button(S.common.save));
    await waitForMotion(() => field() === null);
    expect(heard).toEqual(["changed Harbour tides", "closed"]);
  });

  it("asks before it deletes, and deletes nothing when it is told no", async () => {
    const fetch = server();
    const seen = await mountActs();
    const onChanged = vi.fn();
    const deletes = () => fetch.requests.filter((request) => request.method === "DELETE").length;
    const asked = () => document.querySelector('[role="alertdialog"]');
    await run(() => seen.acts.run(session(), { onChanged }).delete!());
    expect(asked()!.textContent).toContain("Tide tables");
    await click(button(S.common.cancel));
    await waitForMotion(() => asked() === null);
    expect(deletes()).toBe(0);

    await run(() => seen.acts.run(session(), { onChanged }).delete!());
    await click(button(S.common.delete));
    await waitForMotion(() => asked() === null);
    expect(deletes()).toBe(1);
    expect(onChanged).toHaveBeenCalledExactlyOnceWith(null);
  });
});

describe("the list it keeps in step", () => {
  const holding = (...sessions: SessionInfo[]) => {
    const store = createSessionsStore();
    store.setState({ projectId: PROJECT, sessions });
    return store;
  };

  it("archives a held row in place, and puts in none the list does not hold", async () => {
    await mount(h(Toaster));
    server();
    const held = holding(session());
    await archiveConversation(at({ store: held }), session());
    expect(held.getState().sessions.map((s) => s.archived)).toEqual([true]);
    const without = holding();
    await archiveConversation(at({ store: without }), session());
    expect(without.getState().sessions).toEqual([]);
  });

  it("says of an archived conversation what still goes on in it, and undoes it", async () => {
    await mount(h(Toaster));
    const line = () => document.querySelector('[data-slot="toast-title"]');
    const undo = () =>
      [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(S.common.undo));
    const said = async (going: Partial<SessionInfo>) => {
      const fetch = server();
      fetch.answer((request) =>
        json({ session: { ...session(going), ...(request.body as object) } }),
      );
      const held = holding(session());
      const heard: string[] = [];
      const archived = () => held.getState().sessions[0]!.archived;
      await run(() =>
        archiveConversation(at({ store: held }), session(), {
          onStart: () => heard.push(`starts, archived: ${archived()}`),
          onChanged: () => heard.push(`changed, archived: ${archived()}`),
        }),
      );
      expect(heard).toEqual(["starts, archived: false", "changed, archived: true"]);
      await waitFor(() => undo() !== undefined);
      const words = line()!.textContent;
      await click(undo()!);
      await waitForMotion(() => line() === null);
      expect(archived()).toBe(false);
      return words;
    };
    expect(await said({})).toBe(S.chat.sessionArchived);
    expect(await said({ status: "running" })).toBe(S.chat.sessionArchivedRunning);
    const background = { processes: 1, subagents: 0 };
    expect(await said({ backgroundTasks: background })).toBe(S.chat.sessionArchivedRunning);
    expect(await said({ status: "running", pendingApprovalCount: 1 })).toBe(
      S.chat.sessionArchivedWaiting,
    );
  });

  it("leaves an archived conversation for a new chat, and undoing it goes back only from there", async () => {
    await mount(h(Toaster));
    server();
    const undo = () =>
      [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(S.common.undo));
    const navigate = vi.fn();
    const here = at({ navigate, activeSessionId: "session-1" });
    const open = (activeSessionId: string) => (here.current = place({ navigate, activeSessionId }));
    const archive = async (meanwhile: () => void = () => undefined) => {
      navigate.mockClear();
      await run(async () => {
        const answered = archiveConversation(here, session());
        meanwhile();
        await answered;
      });
      await waitFor(() => undo() !== undefined);
    };
    const paths = () => navigate.mock.calls.map(([path]) => path as string);

    await archive();
    expect(paths()).toEqual(["/chat/new"]);
    open("new");
    await click(undo()!);
    await waitFor(() => paths().length === 2);
    expect(paths()[1]).toBe("/chat/session-1");

    // Another conversation was opened from the new chat.
    open("session-1");
    await archive();
    open("session-2");
    await click(undo()!);
    await waitForMotion(() => undo() === undefined);
    expect(paths()).toEqual(["/chat/new"]);

    // Another one was opened while the server had not answered.
    open("session-1");
    await archive(() => open("session-2"));
    expect(paths()).toEqual([]);
  });

  it("says that an archive was refused", async () => {
    toastStore.setState({ items: [] });
    const fetch = server();
    fetch.answer(() => apiError(500, "internal"));
    const held = holding(session());
    const onRefused = vi.fn();
    await run(() => archiveConversation(at({ store: held }), session(), { onRefused }));
    expect(toastStore.getState().items.map((toast) => toast.kind)).toEqual(["error"]);
    expect(onRefused).toHaveBeenCalledOnce();
    expect(held.getState().sessions[0]!.archived).toBe(false);
  });

  it("leaves nothing of a deleted conversation, and leaves the page only when it was open", async () => {
    server();
    const next = session({ sessionId: "session-2" });
    savePinnedSessions(PROJECT, new Set(["session-1", "session-2"]));
    const away = place({ store: holding(session(), next) });
    await deleteConversation(away, session());
    expect(away.store!.getState().sessions).toEqual([next]);
    expect([...pinnedSessionsOf(PROJECT)]).toEqual(["session-2"]);
    expect(away.navigate).not.toHaveBeenCalled();

    const open = place({ store: holding(session(), next), activeSessionId: "session-1" });
    await deleteConversation(open, session());
    expect(open.navigate).toHaveBeenCalledExactlyOnceWith("/chat/session-2", {
      state: AFTER_DELETE,
    });
    const last = place({ store: holding(session()), activeSessionId: "session-1" });
    await deleteConversation(last, session());
    expect(last.navigate).toHaveBeenCalledExactlyOnceWith("/chat/new", { state: AFTER_DELETE });
  });

  it("leaves the conversation it archives when a tool stands beside it", async () => {
    server();
    const seen = await mountActs("/apps?beside=session-1");
    await run(() => seen.acts.run(session()).archive!());
    await waitFor(() => seen.address !== "/apps");
    expect(seen.address).toBe("/chat/new");
  });
});

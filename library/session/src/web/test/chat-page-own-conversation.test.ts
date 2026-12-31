// @vitest-environment jsdom
/**
 * What the chat page takes from the conversation list (session/main-chat-inputs.tsx): its own
 * conversation, and nothing of the others.
 *
 * - A title, a state or a new conversation of the list's leaves the page as it stands: React has
 *   nothing to do in it. Its own title it follows.
 * - An address that names no conversation goes on to the last one, and so does one that names a
 *   conversation of another Project, which a switch of the Project leaves behind, and the page of
 *   an archived one that is deleted there. On the way it never says that there are no conversations,
 *   on the first visit or a later one, nor on the way to a new one where there is none.
 * - It warns of an Agent that this server's list lacks, and never while that list is being read.
 * - What stands behind `/chat` in the address stays there on the way: it names an open dialog.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Profiler, createElement as h } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router";
import type { NavigateFunction } from "react-router";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import {
  CompanyContext,
  S,
  ThemeProvider,
  useSessionsStore,
} from "@prismshadow/penguin-web/internal";
import type { CompanyContextValue } from "@prismshadow/penguin-web/internal";
import {
  click,
  run,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  AGENT_ID,
  PROJECT_ID,
  draftWorld,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import { windowEvents } from "@prismshadow/penguin-web/test-helpers/history-stream";
import { json } from "@prismshadow/penguin-web/test-helpers/fetch";
import { socketWorld } from "@prismshadow/penguin-web/test-helpers/api-socket-world";

// The page's own stream handlers receive what the server announces (api-socket-world.ts).
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

let store: NonNullable<ReturnType<typeof useSessionsStore>>;
let navigate: NavigateFunction;
/** The address with its query and hash. */
let whole: string;
/** Commits in which React had something to do in the chat page. */
let commits: number;

function Here() {
  store = useSessionsStore()!;
  navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  whole = pathname + search + hash;
  return h("output", null, pathname);
}

const address = () => document.querySelector("output")!.textContent;
const box = () => document.querySelector<HTMLTextAreaElement>('[data-slot="composer"] textarea');
const row = (sessionId: string) => store.getState().sessions.find((s) => s.sessionId === sessionId);
const says = (event: unknown) => run(() => socketWorld.push("/api/events", event as ServerEvent));
const title = (sessionId: string, words: string) =>
  says({ type: "session_title", projectId: PROJECT_ID, sessionId, title: words });
/** A frame, and what it sets off. */
const frames = () => run(() => new Promise((resolve) => setTimeout(resolve, 120)));
/**
 * The server answers the page's read of its messages: there are none yet. Until then the page is
 * not at rest: a second into the wait it draws the read's progress in place of the bars.
 */
async function answersHistory(sessionId: string) {
  const path = `/api/sessions/${sessionId}/history`;
  await waitFor(() => socketWorld.streams.some((stream) => stream.path.includes(path)));
  await run(() => {
    for (const { name, data } of windowEvents({ messages: [] })) socketWorld.emit(path, name, data);
    socketWorld.emit(path, "filled", {});
  });
  await waitForMotion(() => document.querySelector('[data-slot="skeleton"]') === null);
}
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === name);

function open(path: string) {
  const page = h(Profiler, { id: "chat", onRender: () => (commits += 1) }, h(ChatPage));
  return mountInWorld(
    h(
      ThemeProvider,
      null,
      h(
        CompanyContext.Provider,
        { value: { workMode: "development" } as unknown as CompanyContextValue },
        h(Here),
        h(
          Routes,
          null,
          h(Route, { path: "/chat/new", element: h("i", null, "a draft") }),
          h(Route, { path: "/chat/:sessionId?", element: page }),
        ),
      ),
    ),
    path,
  );
}

beforeEach(async () => {
  localStorage.clear();
  commits = 0;
  draftWorld();
  for (let i = 0; i < 2; i++) {
    await fetch(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
      method: "POST",
      body: "{}",
    });
  }
});
afterEach(unmountAll);

it("is not drawn again for another conversation", async () => {
  await open("/chat/session-1");
  await waitFor(() => box() !== null && store.getState().sessions.length === 2);
  await answersHistory("session-1");
  // This Project's model has no key, which a dialog says over everything.
  await waitForMotion(() => button(S.defaultModels.later) !== undefined);
  await click(button(S.defaultModels.later)!);
  await waitForMotion(() => button(S.defaultModels.later) === undefined);
  await frames();
  commits = 0;

  await title("session-2", "Another conversation");
  await says({
    type: "session_state",
    projectId: PROJECT_ID,
    sessionId: "session-2",
    state: "running",
    lastActiveAt: new Date().toISOString(),
    hasTrace: true,
  });
  await frames();
  expect(row("session-2")).toMatchObject({ title: "Another conversation", status: "running" });
  expect(commits).toBe(0);

  await run(() => store.getState().reload());
  await frames();
  expect(commits).toBe(0);

  await title("session-1", "This conversation");
  await frames();
  expect(commits).toBeGreaterThan(0);
  expect(document.body.textContent).toContain("This conversation");
});

it("goes on to the last conversation where its address names none", async () => {
  await open("/chat");
  await waitFor(() => /session-\d$/.test(address()!));
  expect(address()).toBe("/chat/session-2");
});

it.each([
  ["the last conversation", 2, "/chat/session-2"],
  ["a new one where there is none", 0, "/chat/new"],
])("keeps a dialog that the address names open on the way to %s", async (_, conversations, to) => {
  if (conversations === 0) draftWorld();
  await open("/chat?projectSettings=security#rules");
  await waitFor(() => address() === to);
  expect(whole).toBe(`${to}?projectSettings=security#rules`);
});

it("never says on the way that there are no conversations", async () => {
  // Every commit, also one that stands for a single frame.
  let said = 0;
  const watch = new MutationObserver(() => {
    if (document.body.textContent!.includes(S.chat.noSessions)) said += 1;
  });
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  await open("/chat");
  await waitFor(() => address() === "/chat/session-2");
  await run(() => navigate("/chat/new"));
  await run(() => navigate("/chat"));
  await waitFor(() => address() === "/chat/session-2");
  await unmountAll();

  draftWorld();
  await open("/chat");
  await waitFor(() => address() === "/chat/new");
  watch.disconnect();
  expect(said).toBe(0);
});

it("goes on to the last conversation from one of another Project", async () => {
  await open("/chat/session-1");
  await waitFor(() => box() !== null && store.getState().sessions.length === 2);
  const elsewhere = { ...row("session-1")!, sessionId: "elsewhere", projectId: "other" };
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", (...asked: Parameters<typeof fetch>) =>
    String(asked[0]) === "/api/sessions/elsewhere"
      ? Promise.resolve(json({ session: elsewhere }))
      : answer(...asked),
  );
  // What the address says about that conversation is not said about the other.
  await run(() => navigate("/chat/elsewhere?at=4"));
  await waitFor(() => address() !== "/chat/elsewhere");
  expect(whole).toBe("/chat/session-2");
});

it("goes on to the last conversation from an archived one that is deleted on its page", async () => {
  await open("/chat/session-1");
  await waitFor(() => box() !== null && store.getState().sessions.length === 2);
  const archived = { ...row("session-1")!, sessionId: "old", title: "An old one", archived: true };
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", (...asked: Parameters<typeof fetch>) =>
    String(asked[0]) === "/api/sessions/old"
      ? Promise.resolve(json(asked[1]?.method === "DELETE" ? {} : { session: archived }))
      : answer(...asked),
  );
  await run(() => navigate("/chat/old"));
  const remove = () =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${S.chat.deleteSession}"]`);
  await waitFor(() => remove() !== null);
  await click(remove()!);
  await waitForMotion(() => button(S.common.delete) !== undefined);
  await click(button(S.common.delete)!);
  await waitFor(() => address() !== "/chat/old");
  expect(address()).toBe("/chat/session-2");
});

it("warns of an Agent the server doesn't list, but not while the list is being read", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const missing = () =>
    warn.mock.calls.filter(([words]) => String(words).includes("not in this server's Agent list"));
  const server = globalThis.fetch;
  let list = () => {};
  const read = new Promise<void>((resolve) => (list = resolve));
  vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
    if (String(asked[0]).split("?")[0] === `/api/projects/${PROJECT_ID}/agents`) await read;
    return server(...asked);
  });
  await open("/chat/session-1");
  await waitFor(() => box() !== null);
  await frames();
  expect(missing()).toEqual([]);
  await run(() => list());
  await waitFor(() => store.getState().sessions.length === 2);
  await frames();
  expect(missing()).toEqual([]);

  const stray = { ...row("session-1")!, sessionId: "stray", agentId: "gone" };
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", (...asked: Parameters<typeof fetch>) =>
    String(asked[0]) === "/api/sessions/stray"
      ? Promise.resolve(json({ session: stray }))
      : answer(...asked),
  );
  await run(() => navigate("/chat/stray"));
  await waitFor(() => missing().length > 0);
  expect(missing()).toHaveLength(1);
  warn.mockRestore();
});

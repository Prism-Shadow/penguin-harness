// @vitest-environment jsdom
/**
 * The chat page when its conversation goes while it is open (body/main-chat-body.tsx,
 * gone-conversation.tsx). Whoever is typing in it must never find the words in another one.
 *
 * - Deleted in another window: the page stays at its address and says that the conversation was
 *   deleted; what was typed is there to read, also after every reload, and nothing is sent. It is
 *   this browser's alone: the account is told to drop its draft, and never gets the text again.
 * - What was typed starts a new chat, unsent, and leaves the deleted conversation's draft.
 * - With nothing typed, the page offers a new chat alone.
 * - Gone from the list and nobody said why: the page asks the server. Not there any more: the same
 *   page. Still there, or no answer: the conversation stays open.
 * - Deleted in this window: the next conversation opens with its own draft, and not a frame says
 *   that the conversation was deleted. That its box leaves the keyboard alone is not tested here:
 *   the box takes it only once its page is shown, which this page without the workspace is not.
 * - Deleted from the list while another conversation is open: coming back to it, it says so.
 * - A deletion the server refuses leaves the conversation as it was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Activity, createElement as h } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import { GoneConversation } from "@prismshadow/penguin-library-session/web/chat/gone-conversation";
import { isLeaving } from "@prismshadow/penguin-library-session/web/lib/leaving-session";
import { deleteConversation } from "@prismshadow/penguin-library-session/web/session-list/conversation-acts";
import {
  AttachmentTray,
  CompanyContext,
  PageArrival,
  S,
  ThemeProvider,
  useSessions,
  useSessionsStore,
} from "@prismshadow/penguin-web/internal";
import type { CompanyContextValue } from "@prismshadow/penguin-web/internal";
import {
  click,
  mount,
  run,
  type,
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
import type { DraftWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";
import { apiError, json } from "@prismshadow/penguin-web/test-helpers/fetch";
import { socketWorld } from "@prismshadow/penguin-web/test-helpers/api-socket-world";
import { flushAccountSync } from "../../../../../packages/web/src/lib/account-sync/sync";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  loadDraft,
  saveDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";

// The page's own stream handlers receive what the server announces (api-socket-world.ts).
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

type DraftsPatch = { drafts: Record<string, unknown> };
const TYPED = "half a sentence about the harbour";
/** Messages a stopped run left, by what the server answers this person about them. */
const LEFT = { mine: "gulls first", theirs: "somebody else's plan", unread: "then the tide" };
const USER = ADMIN_ME.user.userId;

let world: DraftWorld;
let place: {
  navigate: (to: string) => void;
  list: ReturnType<typeof useSessions>;
  /** The sidebar's confirmed deletion of the conversation on screen, or of `doomed`. */
  deleteOpen: () => Promise<void>;
};
let doomed: string | null = null;

/** The sidebar's deletion with the conversation on screen as its target, and the address. */
function Here() {
  const list = useSessions();
  const navigate = useNavigate();
  const path = useLocation().pathname;
  const activeSessionId = path.split("/")[2] ?? null;
  const store = useSessionsStore();
  const deleteOpen = async () => {
    const gone = store!
      .getState()
      .sessions.find((s) => s.sessionId === (doomed ?? activeSessionId));
    await deleteConversation(
      {
        navigate,
        user: ADMIN_ME.user,
        projectId: PROJECT_ID,
        setCurrentAgentId: () => {},
        store,
        activeSessionId,
      },
      gone!,
    ).catch(() => undefined);
  };
  place = { navigate, list, deleteOpen };
  return h("output", null, path);
}

const address = () => document.querySelector("output")!.textContent;
const box = () => document.querySelector<HTMLTextAreaElement>('[data-slot="composer"] textarea');
/** The box on the page of a conversation that has gone. */
const keptBox = () =>
  [...document.querySelectorAll("textarea")].find((t) => !t.closest('[data-slot="composer"]'));
const kept = () => keptBox()?.value;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === name);
const says = (words: string) => document.body.textContent!.includes(words);
const inOtherWindow = (sessionId: string) =>
  fetch(`/api/sessions/${sessionId}`, { method: "DELETE" });

async function open(sessionId: string) {
  await mountInWorld(
    h(
      ThemeProvider,
      null,
      h(
        CompanyContext.Provider,
        { value: { workMode: "development" } as unknown as CompanyContextValue },
        h(Here),
        h(Routes, null, h(Route, { path: "/chat/:sessionId", element: h(ChatPage) })),
      ),
    ),
    `/chat/${sessionId}`,
  );
}

/** The page of a conversation that has gone, with words and a file, on and off the screen. */
function goneWithAFile() {
  let stored = TYPED;
  const tray = new AttachmentTray();
  tray.bringBack([
    {
      kind: "file",
      id: "f",
      name: "tides.csv",
      size: 3,
      type: "text/csv",
      blob: null,
      url: null,
      server: null,
      upload: null,
    },
  ]);
  const page = (shown: boolean, times: number) =>
    h(PageArrival.Provider, {
      value: times,
      children: h(Activity, {
        mode: shown ? "visible" : "hidden",
        children: h(GoneConversation, {
          deleted: true,
          typed: () => stored,
          onTextChange: (text) => (stored = text),
          keep: (text) => void (stored = text),
          tray,
          onNewChat: () => (stored = ""),
          onOverview: () => {},
        }),
      }),
    });
  return { page, stored: () => stored };
}

/** Two conversations of one Agent. The first was opened from the list. */
beforeEach(async () => {
  localStorage.clear();
  doomed = null;
  world = draftWorld({
    extra: ({ path, method }) => {
      if (path === "/api/sessions/session-2/sent/k") {
        return json({ taken: { sessionId: "session-2" }, keptMs: 3_600_000 });
      }
      const left = path.split("/api/sessions/session-1/steer/")[1];
      if (left === undefined) return undefined;
      if (left === "theirs") return apiError(409, "not_pending");
      if (left === "unread") return apiError(500, "internal");
      return method === "GET"
        ? json({ text: LEFT.mine, images: [], files: [] })
        : new Response(null, { status: 204 });
    },
  });
  for (let i = 0; i < 2; i++) {
    await fetch(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
      method: "POST",
      body: "{}",
    });
  }
  saveDraft(sessionDraftKey(USER, "session-2"), { text: "the other draft" });
  await open("session-2");
  await waitFor(() => box() !== null && place.list.sessions.length === 2);
  await run(() => place.navigate("/chat/session-1"));
  await waitFor(() => box()?.value === "");
  // This Project's model has no key, which a dialog says over everything.
  await waitForMotion(() => button(S.defaultModels.later) !== undefined);
  await click(button(S.defaultModels.later)!);
  await waitForMotion(() => button(S.defaultModels.later) === undefined);
  await run(() => box()!.focus());
});
afterEach(unmountAll);

describe("a conversation that goes while it is open", () => {
  /** Both halves of one deletion, as this window hears of them. */
  const news = {
    "the list": () => run(() => place.list.reload()),
    "the notice": async (sessionId: string) => {
      const event = { type: "session_deleted", projectId: PROJECT_ID, sessionId };
      await run(() => socketWorld.push("/api/events", event as ServerEvent));
    },
  };
  for (const [opened, sessionId] of [
    ["from the list", "session-1"],
    ["by its address", "session-2"],
  ] as const) {
    for (const order of [
      ["the list", "the notice"],
      ["the notice", "the list"],
    ] as const) {
      it(`says so, opened ${opened}, when ${order[0]} comes before ${order[1]}`, async () => {
        if (sessionId === "session-2") {
          await unmountAll();
          await open(sessionId);
          await waitFor(() => box() !== null && place.list.sessions.length === 2);
        }
        await type(box()!, TYPED);
        world.lose(sessionId, "deleted");
        for (const which of order) {
          await news[which](sessionId);
          // Whatever the page makes of the first is over before the second comes.
          await run(() => new Promise((resolve) => setTimeout(resolve, 120)));
        }
        expect(place.list.isDeleted(sessionId)).toBe(true);
        await waitForMotion(() => says(S.chat.sessionDeleted));
        expect(address()).toBe(`/chat/${sessionId}`);
        expect(kept()).toBe(TYPED);
        expect(world.tasks()).toHaveLength(0);
      });
    }
  }

  it("stays and says so when another window deletes it, with what was typed", async () => {
    await type(box()!, TYPED);
    await run(() => inOtherWindow("session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
    expect(address()).toBe("/chat/session-1");
    expect(kept()).toBe(TYPED);
    expect(box()).toBeNull();

    // The keyboard is at the end of the words, and the sentence goes on there.
    expect(document.activeElement).toBe(keptBox());
    expect(keptBox()!.selectionStart).toBe(TYPED.length);
    const whole = `${TYPED} at night`;
    await type(keptBox()!, whole);
    expect(world.tasks()).toHaveLength(0);

    // The window that deleted it cleared the stored draft; every reload still has the words.
    for (let reload = 0; reload < 2; reload++) {
      await unmountAll();
      await open("session-1");
      await waitForMotion(() => kept() !== undefined);
      expect(kept()).toBe(whole);
    }
    expect(address()).toBe("/chat/session-1");
  });

  it("keeps what was typed in this browser, and none of it with the account", async () => {
    // The account's drafts as the server keeps them.
    const account: Record<string, unknown> = {};
    await unmountAll();
    world = draftWorld({
      extra: ({ method, path, body }) => {
        if (path !== "/api/me/drafts") return undefined;
        if (method === "GET") return json({ drafts: account });
        for (const [key, value] of Object.entries((body as DraftsPatch).drafts)) {
          if (value === null) delete account[key];
          else account[key] = value;
        }
        return new Response(null, { status: 204 });
      },
    });
    await fetch(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
      method: "POST",
      body: "{}",
    });
    await open("session-1");
    await waitFor(() => box() !== null);
    await type(box()!, TYPED);
    await run(() => new Promise((resolve) => setTimeout(resolve, 350)));
    await flushAccountSync();
    expect(account["session:session-1"]).toMatchObject({ text: TYPED });

    await type(box()!, `${TYPED}, and more`);
    // What the server does with the drafts of a Session it deletes.
    delete account["session:session-1"];
    await run(() => inOtherWindow("session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
    // Words that follow on this page are this browser's too.
    await type(keptBox()!, `${TYPED}, and more, and then`);
    await run(() => new Promise((resolve) => setTimeout(resolve, 350)));
    for (let reload = 0; reload < 2; reload++) {
      await flushAccountSync();
      expect(Object.keys(account)).not.toContain("session:session-1");
      await unmountAll();
      await open("session-1");
      await waitForMotion(() => kept() !== undefined);
      expect(kept()).toBe(`${TYPED}, and more, and then`);
    }
    await click(button(S.chat.newChatWithTyped)!);
    expect(JSON.stringify(localStorage)).not.toContain("goneDraft");
  });

  it("starts a new chat with what was typed, unsent", async () => {
    await type(box()!, TYPED);
    await run(() => inOtherWindow("session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
    await click(button(S.chat.newChatWithTyped)!);
    await waitForMotion(() => address() === "/chat/new" && box() !== null);
    expect(box()!.value).toBe(TYPED);
    expect(loadDraft(sessionDraftKey(USER, "session-1")).text ?? "").toBe("");
    expect(world.tasks()).toHaveLength(0);
  });

  it("has a message a stopped run left once, and none of another person", async () => {
    await type(box()!, TYPED);
    const left = Object.entries(LEFT).map(([id, text]) => ({ id, text, images: 0, files: 0 }));
    const path = socketWorld.streams.find((s) => s.path.includes("session-1/stream"))!.path;
    await run(() =>
      socketWorld.push(path, {
        type: "task_state",
        state: "idle",
        queued: 0,
        returnedSteering: left,
      }),
    );
    await waitFor(() => box()!.value === `${LEFT.mine}\n${TYPED}`);
    await run(() => inOtherWindow("session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
    expect(kept()).toBe(`${LEFT.unread}\n\n${LEFT.mine}\n${TYPED}`);
  });

  it.each(["was off the screen", "had not gone yet"])(
    "has nothing again on the way back to a page that %s",
    async (how) => {
      await unmountAll();
      const { page, stored } = goneWithAFile();
      const { rerender } = await mount(page(true, 1));
      await click(button(S.chat.newChatWithTyped)!);
      // Until the new chat is there, nothing on it moves.
      expect(kept()).toBe(TYPED);
      expect(says("tides.csv")).toBe(true);
      if (how === "was off the screen") await rerender(page(false, 1));
      await rerender(page(true, 2));
      expect(kept()).toBeUndefined();
      expect(says("tides.csv")).toBe(false);
      expect(stored()).toBe("");
      expect(button(S.nav.newChat)).toBeDefined();
    },
  );

  // Another page with unsaved work can keep the way to the new chat closed.
  it("keeps what is typed after a new chat that did not open", async () => {
    await unmountAll();
    const { page, stored } = goneWithAFile();
    const { rerender } = await mount(page(true, 1));
    await click(button(S.chat.newChatWithTyped)!);
    await type(keptBox()!, "typed afterwards");
    await rerender(page(false, 1));
    await rerender(page(true, 2));
    expect(kept()).toBe("typed afterwards");
    expect(stored()).toBe("typed afterwards");
  });

  it("stays when a message of it turns out to have begun another conversation", async () => {
    await unmountAll();
    const sending = { sentAt: "2026-12-23T10:00:00.000Z", text: TYPED, to: "session-2", key: "k" };
    saveDraft(sessionDraftKey(USER, "session-1"), { id: "d", text: TYPED, sending });
    await inOtherWindow("session-1");
    await open("session-1");
    await waitForMotion(() => kept() !== undefined);
    await run(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(address()).toBe("/chat/session-1");
    expect(kept()).toBe(TYPED);
  });

  it("offers a new chat alone when nothing was typed", async () => {
    await run(() => inOtherWindow("session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
    expect(kept()).toBeUndefined();
    await click(button(S.nav.newChat)!);
    expect(address()).toBe("/chat/new");
  });

  it("asks the server when the list lets go of it, and says that it isn't there", async () => {
    await type(box()!, TYPED);
    world.lose("session-1", "deleted");
    await run(() => place.list.reload());
    await waitForMotion(() => says(S.chat.sessionNotFound));
    expect(address()).toBe("/chat/session-1");
    expect(kept()).toBe(TYPED);
  });

  it.each(["unlisted", "unanswered"] as const)("stays open while it is only %s", async (how) => {
    await type(box()!, TYPED);
    world.lose("session-1", how);
    const asked = world.fetch.requests.length;
    await run(() => place.list.reload());
    const looked = () =>
      world.fetch.requests.slice(asked).some((r) => r.path === "/api/sessions/session-1");
    await waitForMotion(looked);
    await run(() => {});
    expect(address()).toBe("/chat/session-1");
    expect(box()!.value).toBe(TYPED);
    expect(says(S.chat.sessionDeleted)).toBe(false);
  });

  it("goes on to the next conversation when this window deletes it", async () => {
    await type(box()!, TYPED);
    let said = false;
    const watch = new MutationObserver(() => {
      said ||= says(S.chat.sessionDeleted);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await run(() => place.deleteOpen());
    await waitForMotion(() => box()?.value === "the other draft");
    watch.disconnect();
    expect(address()).toBe("/chat/session-2");
    expect(said).toBe(false);
  });

  it("says so when it is opened again after the list deleted it behind another one", async () => {
    doomed = "session-1";
    await run(() => place.navigate("/chat/session-2"));
    await waitFor(() => box()?.value === "the other draft");
    await run(() => place.deleteOpen());
    expect(address()).toBe("/chat/session-2");
    // Its page can still be there, in the background, and shows what it held while this is true.
    expect(isLeaving("session-1")).toBe(false);
    await run(() => place.navigate("/chat/session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
  });

  it("has what was typed when the list deletes it behind another one and it is opened again", async () => {
    doomed = "session-1";
    await type(box()!, TYPED);
    await run(() => place.navigate("/chat/session-2"));
    await waitFor(() => box()?.value === "the other draft");
    await run(() => place.deleteOpen());
    expect(address()).toBe("/chat/session-2");
    expect(loadDraft(sessionDraftKey(USER, "session-1")).text ?? "").toBe("");
    await run(() => place.navigate("/chat/session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
    expect(kept()).toBe(TYPED);
  });

  it("stays as it was when the server refuses the deletion", async () => {
    await type(box()!, TYPED);
    world.refuseNext("delete", { status: 500, code: "internal" });
    await run(() => place.deleteOpen());
    expect(address()).toBe("/chat/session-1");
    expect(box()!.value).toBe(TYPED);
    // A deletion elsewhere, later, is still said: the mark of this one is gone.
    await run(() => inOtherWindow("session-1"));
    await waitForMotion(() => says(S.chat.sessionDeleted));
  });
});

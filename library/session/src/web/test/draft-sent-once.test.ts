// @vitest-environment jsdom
/**
 * A message goes once, never vanishes without a word, and takes no other words with it: from New
 * chat (draft-view.tsx, against the draft world's server) and from a conversation's composer
 * (chat-input.tsx, use-session-draft.ts), over sent-draft.ts.
 *
 * - Given a message is on its way, the page opened again shows its text and does not send it a
 *   second time; when it has gone, the box and the stored draft are empty, also when the page was
 *   hidden at that moment, and New chat goes on to the conversation. Refused, its text stays and can be sent.
 * - Given other words are written there meanwhile, they can be sent at once and stay, in the box
 *   and in the stored draft, also when they begin like the message or are the same.
 * - Given another conversation is opened meanwhile, what is typed there stays its own draft.
 * - Given New chat is pressed meanwhile, the message's draft in the sidebar goes with it, and the
 *   same words sent from the new New chat go too. Another draft that begins alike is left alone.
 * - Given words are typed after Enter, they go along to the conversation the message opens; with
 *   the page gone, they stay in the draft.
 * - Given Enter before the new chat's models are in, the page says that the message waits and
 *   sends it once they are, also when the Project's defaults (draft-chat-defaults.test.ts) come
 *   before them. Editing it takes that back, and so does leaving, which a toast says.
 */
import { Activity, createElement as h, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatDefaultsDto } from "@prismshadow/penguin-server/api";
import { S, setSteerMode } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { DraftView } from "@prismshadow/penguin-library-session/web/chat/body/draft-view";
import {
  draftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
  type SendingMark,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  draftSessionsKey,
  removeDraftSession,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import {
  followSend,
  landedAt,
  sendUnderWay,
  sendingMark,
  whereArrived,
  type SentDraft,
} from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { prepareNewChatDraft } from "@prismshadow/penguin-library-session/web/chat/new-chat";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { json } from "@prismshadow/penguin-web/test-helpers/fetch";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import {
  button,
  hasButton,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  MODELS,
  PROJECT_ID,
  draftWorld,
  mountDraft,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";

// The page's socket is the test's to drive, as in draft-send.test.ts: mocked at the stand-in the
// app imports (vitest.config.ts).
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const SENT = "Plan the migration";
const USER = ADMIN_ME.user.userId;

let heard: ReturnType<typeof hearToasts>;
beforeEach(() => (heard = hearToasts()));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

const composer = () => document.querySelector("textarea")!;
const canSend = () => hasButton(S.chat.send) && !button(S.chat.send).disabled;
const toasts = () => heard.map(([, text]) => text);
/** Send says that a message waits, or is on its way. */
const waits = () => hasButton(S.chat.sendWaiting);
const enter = () =>
  run(() =>
    composer().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );

/** Typing without a pause for the page to store it: for use inside one `run`. */
function write(text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  set.call(composer(), text);
  composer().dispatchEvent(new Event("input", { bubbles: true }));
}

/** New chat with `text` typed. */
async function newChat(text: string) {
  const router = await mountDraft();
  await waitFor(() => composer() !== null, 40);
  await type(composer(), text);
  return router;
}
type Router = Awaited<ReturnType<typeof mountDraft>>;
const storedNewChat = () => loadDraft(draftKey(USER, PROJECT_ID)).text ?? "";
/** The texts of the drafts in the sidebar. */
const inSidebar = () =>
  (
    JSON.parse(localStorage.getItem(draftSessionsKey(USER, PROJECT_ID)) ?? "[]") as {
      draft: { text?: string };
    }[]
  ).map((entry) => entry.draft.text);

async function leave(router: Router) {
  await run(() => router.navigate("/chat/another"));
  await waitFor(() => composer() === null, 40);
}
async function openNewChat(router: Router) {
  await run(() => router.navigate("/chat/new"));
  await waitFor(() => composer() !== null && (hasButton(S.chat.send) || waits()), 40);
}
/** The conversation of another chat, then New chat again. */
async function leaveAndReturn(router: Router) {
  await leave(router);
  await openNewChat(router);
}
/** New chat pressed on New chat: what is typed there moves to the sidebar. */
async function pressNewChat(router: Router) {
  await run(() => prepareNewChatDraft(USER, PROJECT_ID));
  await leaveAndReturn(router);
}

/** New chat with {@link SENT} on its way to a server that has not answered. */
async function onItsWay() {
  const world = draftWorld();
  const router = await newChat(SENT);
  await waitFor(canSend, 40);
  world.hold("task");
  await enter();
  await waitFor(() => world.tasks().length === 1, 40);
  return { world, router };
}

describe("the first message of a new chat", () => {
  it("is not sent twice from New chat opened again, whose box is empty once it has gone", async () => {
    const { world, router } = await onItsWay();
    await leaveAndReturn(router);
    expect(composer().value).toBe(SENT);
    expect(canSend()).toBe(false);
    await enter();
    world.release();
    // The page goes on to the conversation, as it would have without being left.
    await waitFor(() => router.state.location.pathname === "/chat/session-1", 40);
    expect(world.creates()).toHaveLength(1);
    expect(world.tasks()).toHaveLength(1);

    await openNewChat(router);
    expect(composer().value).toBe("");
  });

  it("stays in New chat opened again when it is refused, and can be sent", async () => {
    const world = draftWorld();
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    world.hold("task");
    world.refuseNext("task", { status: 500, code: "internal" });
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);
    await leaveAndReturn(router);
    world.release();
    await waitFor(canSend, 40);
    expect(composer().value).toBe(SENT);
    await enter();
    await waitFor(() => world.tasks().length === 2, 40);
    await waitFor(() => router.state.location.pathname !== "/chat/new", 40);
  });

  it("does not hold up another one written meanwhile, which stays when it has gone", async () => {
    const { world, router } = await onItsWay();
    await leaveAndReturn(router);
    await type(composer(), "Something else");
    expect(canSend()).toBe(true);
    await run(() => world.release());
    await settle();
    expect(router.state.location.pathname).toBe("/chat/new");
    expect(composer().value).toBe("Something else");
    await leaveAndReturn(router);
    expect(composer().value).toBe("Something else");
  });

  it("goes with its draft when New chat is pressed, and the same words sent again go too", async () => {
    const { world, router } = await onItsWay();
    await pressNewChat(router);
    expect(inSidebar()).toEqual([SENT]);
    expect(composer().value).toBe("");
    await type(composer(), SENT);
    expect(canSend()).toBe(true);
    await enter();
    world.release();
    await waitFor(() => world.tasks().length === 2, 40);
    expect(world.creates()).toHaveLength(2);
    await waitFor(() => router.state.location.pathname !== "/chat/new", 40);
    expect(inSidebar()).toEqual([]);
    expect(storedNewChat()).toBe("");
  });

  it("leaves its draft in the sidebar when it is refused after New chat was pressed", async () => {
    const world = draftWorld();
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    world.hold("task");
    world.refuseNext("task", { status: 500, code: "internal" });
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);
    await pressNewChat(router);
    world.release();
    await waitFor(() => toasts().length === 1, 40);
    expect(inSidebar()).toEqual([SENT]);
  });

  it("takes what is typed after it along to its conversation", async () => {
    const { world, router } = await onItsWay();
    await type(composer(), `${SENT} and test it`);
    world.release();
    await waitFor(() => router.state.location.pathname !== "/chat/new", 40);
    const sessionId = router.state.location.pathname.split("/").at(-1)!;
    expect(loadDraft(sessionDraftKey(USER, sessionId)).text).toBe("and test it");
    await openNewChat(router);
    expect(composer().value).toBe("");
  });

  it("leaves what is typed after it in New chat when the page is left", async () => {
    const { world, router } = await onItsWay();
    await type(composer(), `${SENT} and test it`);
    await leave(router);
    world.release();
    await waitFor(() => storedNewChat() !== `${SENT} and test it`, 40);
    expect(storedNewChat()).toBe("and test it");
    await openNewChat(router);
    expect(composer().value).toBe("and test it");
    expect(canSend()).toBe(true);
  });

  it("waits for the models once it has waited for the Project's defaults", async () => {
    const known = Promise.withResolvers<ChatDefaultsDto>();
    const world = draftWorld({ chatDefaults: () => known.promise, modelsLate: true });
    await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await enter();
    expect(waits()).toBe(true);
    await run(() => known.resolve({}));
    expect(waits()).toBe(true);
    expect(composer().value).toBe(SENT);
    expect(world.creates()).toHaveLength(0);
    await run(() => world.modelsRead());
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.creates()).toHaveLength(1);
    expect(toasts()).toEqual([]);
  });

  it("waits for the models when Enter comes before they are read", async () => {
    const world = draftWorld({ modelsLate: true });
    await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await waitFor(waits, 40);
    expect(world.creates()).toHaveLength(0);
    await run(() => world.modelsRead());
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.creates()[0]!.body).toMatchObject({ provider: "custom", modelId: "m-1" });
  });

  it("stays, with what is typed after it, when it is edited while it waits", async () => {
    const world = draftWorld({ modelsLate: true });
    await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await type(composer(), `${SENT} and test it`);
    expect(waits()).toBe(false);
    await run(() => world.modelsRead());
    expect(world.creates()).toHaveLength(0);
    expect(composer().value).toBe(`${SENT} and test it`);
    expect(canSend()).toBe(true);
  });

  it("says that a default model is missing when the models it waited for hold none", async () => {
    const world = draftWorld({
      modelsLate: true,
      models: { ...MODELS, defaultModel: { provider: "custom", modelId: "a-tool" } },
    });
    await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await run(() => world.modelsRead());
    await waitFor(() => toasts().length > 0, 40);
    expect(toasts()).toEqual([S.defaultModels.composerNone]);
    expect(composer().value).toBe(SENT);
    expect(world.creates()).toHaveLength(0);
  });

  it("is a draft, and says so, when the page is left while it waits", async () => {
    const world = draftWorld({ modelsLate: true });
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await waitFor(waits, 40);
    await leaveAndReturn(router);
    expect(toasts()).toEqual([S.chat.notSentInNewChat]);
    await run(() => world.modelsRead());
    await waitFor(canSend, 40);
    expect(composer().value).toBe(SENT);
    expect(world.creates()).toHaveLength(0);
  });
});

describe("a draft in the sidebar", () => {
  const ids = ["draft-0000000a", "draft-0000000b"] as const;
  const draft = (draftId: string) =>
    h(DraftView, { key: draftId, projectId: PROJECT_ID, models: MODELS, ownsDocks: true, draftId });
  // The list is also kept in memory, for longer than one test, and stored after a pause.
  afterEach(() => {
    ids.forEach((id) => removeDraftSession(USER, PROJECT_ID, id));
    window.dispatchEvent(new Event("pagehide"));
  });

  const park = (...texts: string[]) =>
    localStorage.setItem(
      draftSessionsKey(USER, PROJECT_ID),
      JSON.stringify(
        texts.map((text, i) => ({
          id: ids[i],
          savedAt: "2026-12-23T00:00:00Z",
          draft: { text, workspace: "", modelRef: MODELS.defaultModel },
        })),
      ),
    );

  it("keeps words typed there in the moment its message goes", async () => {
    const world = draftWorld();
    park(SENT);
    world.hold("task");
    await mountInWorld(draft(ids[0]));
    await waitFor(() => composer() !== null && canSend(), 40);
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);
    await unmountAll();
    await mountInWorld(draft(ids[0]));
    await waitFor(() => composer() !== null && waits(), 40);
    // Typed and answered in one go, before the page has stored a word.
    await run(() => {
      write(`${SENT} and test it`);
      world.release();
    });
    // They go along to the conversation the message began.
    const there = sessionDraftKey(USER, "session-1");
    await waitFor(() => loadDraft(there).text === "and test it", 40);
    expect(inSidebar()).toEqual([]);
  });

  it("keeps its words when another one that begins it is sent", async () => {
    const world = draftWorld();
    park("Fix the tests", "Fix the tests in the parser first");
    world.hold("task");
    await mountInWorld(draft(ids[0]));
    await waitFor(() => composer() !== null && canSend(), 40);
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);
    await unmountAll();
    await mountInWorld(draft(ids[1]));
    await waitFor(() => composer() !== null && canSend(), 40);
    world.release();
    await waitFor(() => inSidebar().length === 1, 40);
    expect(composer().value).toBe("Fix the tests in the parser first");
    expect(inSidebar()).toEqual(["Fix the tests in the parser first"]);
  });
});

describe("a message in a conversation", () => {
  const KEY = sessionDraftKey(USER, "a");
  const stored = () => loadDraft(KEY).text ?? "";

  /** The composer of conversation "a" over its stored draft; `post` is the server's answer. */
  function Conversation({
    post,
    steer,
    id = "a",
  }: {
    post: () => Promise<boolean>;
    /** Given, the Agent is at work and the message steers it. */
    steer?: () => Promise<"queued">;
    id?: string;
  }) {
    const draft = useSessionDraft(id);
    const { unanswered } = draft;
    // As the page does it (main-chat-sends.tsx, main-chat-transcript.tsx).
    const [found, setFound] = useState<{ mark: SendingMark; went: boolean } | null>(null);
    useEffect(() => {
      if (unanswered === null) return undefined;
      let current = true;
      const release = followSend(unanswered);
      void whereArrived(unanswered, id, () => current).then((fate) => {
        if (current) setFound({ mark: unanswered, went: landedAt(fate) !== null });
      });
      return () => {
        current = false;
        release();
      };
    }, [unanswered, id]);
    const known = found?.mark === unanswered ? found : null;
    const sending = async <T>(
      sent: SentDraft,
      request: () => Promise<T>,
      went: (r: T) => boolean,
    ) => {
      draft.markSending(sendingMark(sent, { to: id, key: "k", body: sent.text }));
      const underWay = sendUnderWay(sent);
      const answer = await request();
      if (went(answer)) draft.discard(sent);
      else draft.refuse(sent);
      underWay.end(went(answer) ? { sessionId: id, attachments: [] } : null);
      return answer;
    };
    return h(ChatInput, {
      key: id,
      status: steer ? "running" : "idle",
      onSend: (_input: unknown, _goal: unknown, sent: SentDraft) => sending(sent, post, Boolean),
      ...(steer && {
        onSteer: (_text: string, _images: unknown, _files: unknown, sent: SentDraft) =>
          sending(sent, steer, () => true),
      }),
      sendWaiting: unanswered !== null && known === null && !draft.isAnother,
      alreadySent: known?.went ? unanswered : null,
      onAlreadySent: (sent: SentDraft) => draft.discard(sent),
      onStop: async () => undefined,
      modelRef: null,
      contextNow: 0,
      vision: true,
      approvalMode: "always-ask",
      approvalModes: ["always-ask"],
      sandbox: { mode: "danger-full-access", network: "open" },
      onChangePermission: () => undefined,
      modeSaving: false,
      agents: [],
      machineId: null,
      skills: ["one", "two"].map((name) => ({ name, description: name, version: "1.0.0" })),
      initialText: draft.initial.text ?? "",
      onTextChange: draft.onTextChange,
      initialSkills: draft.initial.skills,
      onSkillsChange: draft.onSkillsChange,
    } as Parameters<typeof ChatInput>[0] & { key: string });
  }
  let show: (on: boolean) => void;
  /** The conversation's page, which can be hidden the way the page area hides one. */
  function Page({ post }: { post: () => Promise<boolean> }) {
    const [on, setOn] = useState(true);
    show = setOn;
    return h(Activity, {
      mode: on ? "visible" : "hidden",
      children: h(Conversation, { post }),
    });
  }

  /** `text` sent and on its way, then the page taken down and opened again. */
  async function openedAgain(text: string) {
    let taken: { sessionId: string } | null = null;
    draftWorld({
      extra: ({ path }) =>
        path === "/api/sessions/a/sent/k" ? json({ keptMs: 3_600_000, taken }) : undefined,
    });
    saveDraft(KEY, { text });
    const gone = Promise.withResolvers<boolean>();
    const first = vi.fn(() => gone.promise);
    await mountInWorld(h(Page, { post: first }));
    await waitFor(() => composer() !== null && canSend(), 40);
    await enter();
    expect(first).toHaveBeenCalledTimes(1);
    await unmountAll();
    const again = vi.fn(async () => true);
    await mountInWorld(h(Page, { post: again }));
    await waitFor(() => composer()?.value === text, 40);
    return {
      again,
      answer: (went: boolean) => {
        taken = went ? { sessionId: "a" } : null;
        return run(() => gone.resolve(went));
      },
    };
  }

  it("is waited for, and leaves the box with what was typed after it kept", async () => {
    const { again, answer } = await openedAgain(SENT);
    expect(canSend()).toBe(false);
    await enter();
    await type(composer(), `${SENT} and test it`);
    expect(canSend()).toBe(false);
    await answer(true);
    await waitFor(canSend, 40);
    expect(composer().value).toBe("and test it");
    expect(again).not.toHaveBeenCalled();
    await unmountAll();
    expect(stored()).toBe("and test it");
  });

  it("has left the box when it went while the page was hidden", async () => {
    const { again, answer } = await openedAgain(SENT);
    await run(() => show(false));
    await answer(true);
    expect(stored()).toBe("");
    await run(() => show(true));
    await enter();
    await waitFor(() => composer().value === "", 40);
    await enter();
    expect(again).not.toHaveBeenCalled();
  });

  it("takes nothing from another conversation opened on the same page meanwhile", async () => {
    draftWorld();
    saveDraft(KEY, { text: SENT });
    const gone = Promise.withResolvers<boolean>();
    let open!: (id: string) => void;
    function ChatPage() {
      const [id, setId] = useState("a");
      open = setId;
      return h(Conversation, { post: () => gone.promise, id });
    }
    await mountInWorld(h(ChatPage));
    await waitFor(() => composer() !== null && canSend(), 40);
    await enter();
    await run(() => open("b"));
    await waitFor(() => composer().value === "", 40);
    // Typed and answered in one go, before the page has stored a word.
    await run(() => {
      write(`${SENT} in the other one`);
      gone.resolve(true);
    });
    expect(stored()).toBe("");
    await unmountAll();
    expect(loadDraft(sessionDraftKey(USER, "b")).text).toBe(`${SENT} in the other one`);
  });

  it("takes nothing from it either when it steered with a skill", async () => {
    draftWorld();
    setSteerMode("steer");
    const B = sessionDraftKey(USER, "b");
    saveDraft(KEY, { text: SENT, skills: ["one"] });
    saveDraft(B, { text: "", skills: ["two"] });
    const gone = Promise.withResolvers<"queued">();
    const steered = vi.fn(() => gone.promise);
    let open!: (id: string) => void;
    function ChatPage() {
      const [id, setId] = useState("a");
      open = setId;
      return h(Conversation, { post: async () => true, steer: steered, id });
    }
    await mountInWorld(h(ChatPage));
    await waitFor(() => composer() !== null && hasButton(S.chat.steerSend), 40);
    await run(() => button(S.chat.steerSend).click());
    expect(steered).toHaveBeenCalledTimes(1);
    await run(() => open("b"));
    await waitFor(() => composer().value === "", 40);
    await run(() => {
      write("in the other one");
      gone.resolve("queued");
    });
    await unmountAll();
    expect(stored()).toBe("");
    expect(loadDraft(B)).toMatchObject({ text: "in the other one", skills: ["two"] });
  });

  it("leaves other words alone that begin like it, typed or pasted over it", async () => {
    for (const pasted of [false, true]) {
      const { answer } = await openedAgain("go");
      if (pasted) {
        await run(() => {
          composer().setSelectionRange(0, 2);
          composer().dispatchEvent(new InputEvent("beforeinput", { bubbles: true }));
        });
      } else await type(composer(), "");
      await type(composer(), "google the error first");
      expect(canSend()).toBe(true);
      await answer(true);
      expect(composer().value).toBe("google the error first");
      await unmountAll();
      expect(stored()).toBe("google the error first");
    }
  });
});

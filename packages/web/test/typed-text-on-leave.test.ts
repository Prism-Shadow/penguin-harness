// @vitest-environment jsdom
/**
 * What was typed last is kept when the window closes at once (chat/on-page-leave.ts). Every message
 * box writes its text a moment after the last key; the page may be gone before that.
 *
 * - Given text just typed on the new-chat page, in an open conversation or in a company's channel,
 *   it is stored when the page goes (`pagehide`), and when it goes out of sight, which is all a
 *   killed page is told.
 * - Given nothing typed since the last write, leaving writes nothing: another window may have
 *   written newer text for the same conversation.
 * - Given a message that has gone, leaving does not bring its text back.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import {
  draftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { useSending } from "@prismshadow/penguin-library-session/web/chat/on-its-way";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/older-session-draft";
import {
  channelDraftKey,
  loadChannelDraft,
  useChannelDraft,
} from "@prismshadow/penguin-library-organization/web/company/channel-draft";
import { ADMIN_ME } from "./helpers/admin-settings";
import { type, unmountAll, waitFor } from "./helpers/dom";
import { PROJECT_ID, draftWorld, mountDraft, mountInWorld } from "./helpers/draft-world";

vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const NEW_CHAT = draftKey(ADMIN_ME.user.userId, PROJECT_ID);
const CONVERSATION = sessionDraftKey(ADMIN_ME.user.userId, "session-1");
const CHANNEL = channelDraftKey(ADMIN_ME.user.userId, PROJECT_ID, "acme", "dev");

let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });

const LEAVING = {
  "the page goes": () => window.dispatchEvent(new Event("pagehide")),
  "the page goes out of sight": () => {
    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
  },
};

/** The clock stands from here on, so the delayed write cannot come first on a slow machine. */
const stopClock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
/** `run` of helpers/dom waits for a timer, which a standing clock never gives. */
const now = (work: () => unknown) => act(async () => void work());

afterEach(async () => {
  vi.useRealTimers();
  visibility = "visible";
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

let draft: ReturnType<typeof useSessionDraft>;
let begin: ReturnType<typeof useSending>["begin"];
function OpenConversation() {
  draft = useSessionDraft("session-1");
  ({ begin } = useSending(draft.box, "", { current: null }, () => undefined));
  return h("p", null, "open");
}

let channel: ReturnType<typeof useChannelDraft>;
function OpenChannel() {
  channel = useChannelDraft(PROJECT_ID, "acme", "dev");
  return h("p", null, "open");
}

async function openConversation(Page = OpenConversation) {
  draftWorld();
  await mountInWorld(h(Page));
  await waitFor(() => document.querySelector("p") !== null, 40);
  stopClock();
}

describe.each(Object.entries(LEAVING))("%s right after a key", (_name, leave) => {
  it("keeps the text of a new chat", async () => {
    draftWorld();
    await mountDraft();
    await waitFor(() => document.querySelector("textarea") !== null, 40);
    stopClock();
    await type(document.querySelector("textarea")!, "The last words");
    expect(loadDraft(NEW_CHAT).text ?? "").toBe("");
    await now(leave);
    expect(loadDraft(NEW_CHAT).text).toBe("The last words");
  });

  it("keeps the text of an open conversation", async () => {
    await openConversation();
    await now(() => draft.onTextChange("The last words"));
    expect(loadDraft(CONVERSATION).text).toBeUndefined();
    await now(leave);
    expect(loadDraft(CONVERSATION).text).toBe("The last words");
  });

  it("keeps the text of a company's channel, but not of a message that has gone", async () => {
    await openConversation(OpenChannel);
    await now(() => channel.onTextChange("The last words"));
    expect(loadChannelDraft(CHANNEL)).toBe("");
    await now(leave);
    expect(loadChannelDraft(CHANNEL)).toBe("The last words");
    await now(() => channel.discard());
    await now(leave);
    expect(loadChannelDraft(CHANNEL)).toBe("");
  });

  it("writes nothing when nothing waits", async () => {
    await openConversation();
    await now(() => draft.onTextChange("Mine"));
    await now(() => vi.runAllTimers());
    saveDraft(CONVERSATION, { text: "Newer, from another window" });
    await now(leave);
    expect(loadDraft(CONVERSATION).text).toBe("Newer, from another window");
  });

  it("does not bring back the text of a message that has gone", async () => {
    await openConversation();
    await now(() => draft.onTextChange("Sent"));
    await now(() => {
      const message = begin("Sent");
      draft.discard();
      message.end(true);
    });
    await now(leave);
    expect(loadDraft(CONVERSATION).text).toBeUndefined();
  });
});

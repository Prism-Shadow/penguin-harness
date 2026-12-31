// @vitest-environment jsdom
/**
 * Every message box stores its text with each key, so a window that closes right after one loses
 * nothing: on the new-chat page, in an open conversation and in a company's channel. A message that
 * has gone leaves no text behind. The same in a parked draft, whose row in the sidebar is drawn
 * again only when its title changes.
 */
import { afterEach, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import {
  draftKey,
  loadDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  draftSessionsKey,
  getDraftSession,
  parkActiveDraft,
  saveDraftSession,
  useDraftSessions,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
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

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

let draft: ReturnType<typeof useSessionDraft>;
function OpenConversation() {
  draft = useSessionDraft("session-1");
  return h("p", null, "open");
}

let channel: ReturnType<typeof useChannelDraft>;
function OpenChannel() {
  channel = useChannelDraft(PROJECT_ID, "acme", "dev");
  return h("p", null, "open");
}

async function open(Page: () => ReturnType<typeof h>) {
  draftWorld();
  await mountInWorld(h(Page));
  await waitFor(() => document.querySelector("p") !== null, 40);
}

it("stores each key of a new chat", async () => {
  draftWorld();
  await mountDraft();
  await waitFor(() => document.querySelector("textarea") !== null, 40);
  const typed = type(document.querySelector("textarea")!, "The last words");
  expect(loadDraft(NEW_CHAT).text).toBe("The last words");
  await typed;
});

it("stores each key of an open conversation, and nothing of a message that has gone", async () => {
  await open(OpenConversation);
  draft.onTextChange("The last words");
  expect(loadDraft(CONVERSATION).text).toBe("The last words");
  draft.discard();
  expect(loadDraft(CONVERSATION)).toEqual({});
});

it("stores each key of a company's channel, and nothing of a message that has gone", async () => {
  await open(OpenChannel);
  channel.onTextChange("The last words");
  expect(loadChannelDraft(CHANNEL)).toBe("The last words");
  channel.discard();
  expect(loadChannelDraft(CHANNEL)).toBe("");
});

it("stores each key of a parked draft, and leaves the sidebar alone until its title changes", async () => {
  const user = ADMIN_ME.user.userId;
  let drawn: unknown[] = [];
  function Sidebar() {
    drawn.push(useDraftSessions(user, PROJECT_ID));
    return h("p", null, "open");
  }
  localStorage.setItem(NEW_CHAT, JSON.stringify({ text: "Title" }));
  const id = parkActiveDraft(user, PROJECT_ID)!;
  await open(Sidebar);
  drawn = [];
  const save = (text: string) => act(async () => saveDraftSession(user, PROJECT_ID, id, { text }));

  await save("Title\nThe last words");
  expect(getDraftSession(user, PROJECT_ID, id)?.draft.text).toBe("Title\nThe last words");
  expect(localStorage.getItem(draftSessionsKey(user, PROJECT_ID))).toContain("The last words");
  expect(drawn).toEqual([]);

  await save("Another title");
  expect(drawn).toHaveLength(1);
});

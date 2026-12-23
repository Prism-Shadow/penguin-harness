// @vitest-environment jsdom
/**
 * Words that another window writes into the draft on screen: the conversation's box
 * (chat/use-session-draft.ts) and New chat's (chat/body/draft-view.tsx). What the account does
 * between two devices is in packages/web/test/draft-words.test.ts; the caret, the undo history and
 * a composing input method need a browser.
 *
 * - Given both windows write, each box and the stored draft hold the words of both. One that can't
 *   be given them stores them beside its own, and is given them later.
 * - Given the message was sent there, only what was typed here since is left, in the box and
 *   stored, and it is another draft; one deleted with its conversation leaves the box alone.
 * - Given New chat opened from an older copy of the draft, opening it and picking an option
 *   replaces no word, and the box shows them.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import {
  draftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  draftSessionsKey,
  getDraftSession,
  parkActiveDraft,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import type { SentDraft } from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { S } from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { whereIs } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  PROJECT_ID,
  draftWorld,
  mountDraft,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";

const USER = ADMIN_ME.user.userId;
const KEY = sessionDraftKey(USER, "session-a");
const NEW_CHAT = draftKey(USER, PROJECT_ID);

/** Another window writes `text`; null sends or empties the draft, undefined deletes it. */
const elsewhere = (key: string, text: string | null | undefined) =>
  run(() => {
    const oldValue = localStorage.getItem(key);
    const left = typeof text === "string" ? JSON.stringify({ id: "other", text }) : null;
    if (left === null) localStorage.removeItem(key);
    else localStorage.setItem(key, left);
    // An emptied one goes in two steps, and both are done before anybody hears of them.
    for (const newValue of text === null ? ["null", null] : [left])
      window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue }));
  });

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

describe("a conversation's box", () => {
  /** The conversation's page with a box that can be made to refuse words. */
  async function page() {
    draftWorld();
    let draft: ReturnType<typeof useSessionDraft> | undefined;
    const Page = () => {
      draft = useSessionDraft("session-a");
      return null;
    };
    await mountInWorld(h(Page));
    await waitFor(() => draft !== undefined);
    const box = { text: draft!.initial.text ?? "", takes: true };
    draft!.outside.attach((text) => {
      if (box.takes) box.text = text;
      return box.takes;
    });
    const typed = (text: string, isStored = true) => {
      box.text = text;
      draft!.onTextChange(text);
      if (!isStored) return;
      // The words go into the store at once, as when the page is left.
      window.dispatchEvent(new Event("pagehide"));
    };
    const nothing = { text: "", skills: [], references: [] };
    const sent: SentDraft = {
      ...{ sentAt: "", text: "", skills: [], attachments: [], box: null },
      ...{ left: () => nothing, handOver: () => nothing },
    };
    const keyOf = (words: string) => draft!.keyFor("session-a", words, sent);
    return { box, typed, keyOf, retry: () => draft!.outside.retry() };
  }
  const stored = () => loadDraft(KEY).text ?? "";

  it("holds the words of both windows", async () => {
    const { box, typed } = await page();
    typed("mine");
    await elsewhere(KEY, "theirs\nmine");
    expect(box.text).toBe("theirs\nmine");
    typed("theirs\nmine too");
    expect(stored()).toBe("theirs\nmine too");
  });

  it("is given later what it can't take now, and loses nothing meanwhile", async () => {
    const { box, typed, retry } = await page();
    typed("ni");
    box.takes = false;
    await elsewhere(KEY, "theirs\nni");
    typed("nihao");
    expect([box.text, stored()]).toEqual(["nihao", "theirs\nnihao"]);
    box.takes = true;
    retry();
    expect([box.text, stored()]).toEqual(["theirs\nnihao", "theirs\nnihao"]);
  });

  it("keeps only what was typed since of a message sent there", async () => {
    saveDraft(KEY, { id: "one", text: "hello" });
    const { box, typed } = await page();
    typed("hello xy", false);
    await elsewhere(KEY, null);
    expect([box.text, stored()]).toEqual(["xy", "xy"]);
  });

  it("empties with it, and stays as it is when the conversation was deleted", async () => {
    saveDraft(KEY, { id: "one", text: "hello" });
    const { box, typed, keyOf } = await page();
    await elsewhere(KEY, undefined);
    expect(box.text).toBe("hello");
    await elsewhere(KEY, "hello");
    const key = keyOf("hello");
    await elsewhere(KEY, null);
    expect([box.text, stored()]).toEqual(["", ""]);
    // The same words again are another message.
    typed("hello");
    expect(keyOf("hello")).not.toBe(key);
  });
});

describe("New chat", () => {
  const box = () => document.querySelector("textarea")!;

  it("replaces no word written elsewhere, and shows them", async () => {
    draftWorld();
    await mountDraft();
    await waitFor(() => box() !== null);
    await elsewhere(NEW_CHAT, "from the other window");
    expect(box().value).toBe("from the other window");
    await type(box(), "from the other window, and here");
    window.dispatchEvent(new Event("pagehide"));
    expect(loadDraft(NEW_CHAT).text).toBe("from the other window, and here");
    await elsewhere(NEW_CHAT, null);
    expect(box().value).toBe("");
  });

  it("sent in one window, keeps what the other one wrote", async () => {
    const world = draftWorld();
    const router = await mountDraft();
    await waitFor(() => box() !== null);
    await type(box(), "send this");
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    world.hold("task");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 1, 40);
    // The other window has written into the draft that is on its way.
    const draft = loadDraft(NEW_CHAT);
    localStorage.setItem(NEW_CHAT, JSON.stringify({ ...draft, text: "send this, keep that" }));
    await run(() => world.release());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(loadDraft(NEW_CHAT).text).toContain("keep that");
    expect(loadDraft(NEW_CHAT).text).not.toContain("send");
  });

  it("whose message did not arrive is a draft again, without its mark", async () => {
    draftWorld();
    const mark = { sentAt: "2026-12-23T10:00:00.000Z", text: "maybe lost" };
    saveDraft(NEW_CHAT, { id: "one", text: "maybe lost", sending: mark });
    await mountDraft();
    await waitFor(() => loadDraft(NEW_CHAT).sending === undefined, 40);
    expect(loadDraft(NEW_CHAT).text).toBe("maybe lost");
  });

  it("parked, and sent elsewhere: what is typed on is listed again", async () => {
    draftWorld();
    saveDraft(NEW_CHAT, { id: "one", text: "parked" });
    const id = parkActiveDraft(USER, PROJECT_ID)!;
    const list = draftSessionsKey(USER, PROJECT_ID);
    await mountDraft(id);
    await waitFor(() => box()?.value === "parked");
    await run(() => {
      const oldValue = localStorage.getItem(list);
      localStorage.removeItem(list);
      window.dispatchEvent(new StorageEvent("storage", { key: list, oldValue, newValue: "null" }));
    });
    await waitFor(() => box().value === "");
    await type(box(), "typed since");
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => getDraftSession(USER, PROJECT_ID, id)?.draft.text === "typed since", 40);
  });
});

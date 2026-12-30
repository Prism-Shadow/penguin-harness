// @vitest-environment jsdom
/**
 * A conversation's draft whose message is on its way (chat/use-session-draft.ts), when the page it
 * was sent from is gone by the time the answer comes. The same in a browser, with the composer:
 * packages/web/e2e/home-send-reload.spec.mjs.
 *
 * - Given the page is still there, the message leaves the draft and what was written after it stays.
 * - Given the page is gone, and more was written in another one since, the message leaves and all of
 *   that stays; a refusal takes away the mark and nothing else.
 * - Given the box emptied meanwhile and written in anew, that text stays whole, also when it begins
 *   with the words that were sent; the stored mark names none any more, for after a reload.
 * - Given the page opened again meanwhile, words written over the message are known as another one,
 *   and words after it are not.
 * - Given a newer message is on its way from the draft by then, the older one's answer changes
 *   nothing.
 * - Given the draft took in a message the server handed back and still offers, it stays named there
 *   when the draft is sent, whether the page is there or gone.
 * - Given two pages with the same draft, a message from either goes out under one key, until it was
 *   sent or the box was emptied: what is written then is another draft.
 * - Given another window sent the message both show, this page is told once it left the draft
 *   there, and what that window has written since is kept.
 * - Given a draft with nothing in it but the mark of a message, the mark is over unless the message
 *   is still being sent from here.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import {
  loadDraft,
  saveDraft,
  sessionDraftKey,
  type DraftCache,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  sendUnderWay,
  sendingMark,
  textAfterSend,
  type SentDraft,
} from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { draftWorld, mountInWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";

const KEY = sessionDraftKey(ADMIN_ME.user.userId, "session-a");
const stored = () => loadDraft(KEY);

type Draft = ReturnType<typeof useSessionDraft>;

/** The conversation's page, with `text` typed in its box. */
async function page(text = "") {
  draftWorld();
  let draft: Draft | undefined;
  const Page = () => {
    draft = useSessionDraft("session-a");
    return null;
  };
  await mountInWorld(h(Page));
  await waitFor(() => draft !== undefined);
  if (text !== "") draft!.onTextChange(text);
  return () => draft!;
}

/** "fix", sent from a box that holds `box` by the time its answer is in. */
const message = (sentAt: string, box: string): SentDraft => ({
  sentAt,
  text: "fix",
  skills: [],
  box: null,
  attachments: [],
  left: () => ({ text: textAfterSend(box, { sentAt, text: "fix" }), references: [], skills: [] }),
  handOver: () => ({ text: "", references: [], skills: [] }),
});
const sent = message("2026-12-23T10:00:00.000Z", "fix and more");

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

describe("a message on its way out of a conversation's draft", () => {
  it("leaves what was written after it", async () => {
    const draft = await page("fix");
    draft().markSending(sendingMark(sent, { body: "fix" }));
    expect(stored()).toMatchObject({ text: "fix", sending: { sentAt: sent.sentAt, body: "fix" } });
    draft().onTextChange("fix and more");
    draft().discard(sent);
    expect(stored()).toEqual({ id: expect.any(String), text: "and more" });
  });

  it.each<[string, (draft: Draft) => void, DraftCache]>([
    ["accepted", (draft) => draft.discard(sent), { text: "and more, from the next page" }],
    ["refused", (draft) => draft.refuse(sent), { text: "fix and more, from the next page" }],
  ])("%s when its page is gone, touches nothing else", async (_, answer, left) => {
    const draft = await page("fix");
    draft().markSending(sendingMark(sent, { body: "fix" }));
    draft().onTextChange("fix and more");
    await unmountAll();
    saveDraft(KEY, { ...stored(), text: "fix and more, from the next page" });
    answer(draft());
    expect(stored()).toMatchObject(left);
    expect(stored().sending).toBeUndefined();
  });

  it.each(["there", "gone"])("leaves words written anew whole, its page %s", async (where) => {
    const draft = await page("fix");
    const again = message("2026-12-23T10:01:00.000Z", "fixtures come first");
    draft().markSending(sendingMark(again, { body: "fix" }));
    for (const text of ["", "fix", "fixtures come first"]) draft().onTextChange(text);
    if (where === "gone") {
      await unmountAll();
      expect(stored().sending).toMatchObject({ sentAt: again.sentAt, text: "", body: "fix" });
    }
    draft().discard(again);
    expect(stored().text).toBe("fixtures come first");
    expect(stored().sending).toBeUndefined();
  });

  it.each(["there", "gone"])("names a returned message as sent, its page %s", async (where) => {
    const draft = await page();
    draft().takeBack("returned", "fix");
    draft().markSending(sendingMark(sent, { body: "fix" }));
    if (where === "gone") await unmountAll();
    draft().discard(sent);
    expect(stored()).toMatchObject({ sentOn: ["returned"] });
    expect(stored().tookBack).toBeUndefined();
    expect(draft().whereIs("returned")).toBe("sent");
  });

  it("is told from other words written over it on the page opened again", async () => {
    const again = message("2026-12-23T10:02:00.000Z", "fix");
    const underWay = sendUnderWay(again);
    saveDraft(KEY, { text: "fix", sending: sendingMark(again, { body: "fix" }) });
    const draft = await page();
    const typed = (text: string) => run(() => draft().onTextChange(text));
    await typed("fix and more");
    expect(draft().isAnother).toBe(false);
    await typed("");
    await typed("fixtures come first");
    expect(draft().isAnother).toBe(true);
    await run(() => underWay.end(null));
  });

  it("changes nothing once a newer message is on its way", async () => {
    const draft = await page("fix");
    draft().markSending(sendingMark(sent, { body: "fix" }));
    await unmountAll();
    const newer = {
      text: "fix it all",
      sending: sendingMark(message("2026-12-23T10:05:00.000Z", "")),
    };
    saveDraft(KEY, newer);
    draft().discard(sent);
    draft().refuse(sent);
    expect(stored()).toEqual(newer);
  });
});

describe("the key of a message", () => {
  const key = (draft: Draft) => draft.keyFor("session-a", "fix", sent);

  it("is the same from every page that shows its draft, until it was sent", async () => {
    const one = await page("fix");
    one().markSending(sendingMark(sent, { body: "fix" }));
    one().refuse(sent);
    const first = key(one());
    const other = await page();
    expect(other().initial.text).toBe("fix");
    expect(key(other())).toBe(first);
    one().discard(sent);
    expect(key(one())).not.toBe(first);
    expect(key(other())).toBe(first);
    other().onTextChange("");
    expect(key(other())).not.toBe(first);
  });
});

describe("a message another window sent out of the same draft", () => {
  /** What the other window writes in the draft, as this one hears of it. */
  const written = (newValue: DraftCache | null) => {
    const oldValue = localStorage.getItem(KEY);
    if (newValue === null) localStorage.removeItem(KEY);
    else saveDraft(KEY, newValue);
    const change = { key: KEY, oldValue, newValue: localStorage.getItem(KEY) };
    window.dispatchEvent(new StorageEvent("storage", change));
  };
  const mark = sendingMark(sent, { body: "fix", key: "k" });

  it("is looked for here once it has gone, and keeps what is written there", async () => {
    saveDraft(KEY, { id: "one", text: "fix" });
    const draft = await page();
    written({ id: "one", text: "fix", sending: mark });
    expect(draft().unanswered).toBeNull();
    written({ id: "two", text: "next" });
    await waitFor(() => draft().unanswered !== null);
    expect(draft().unanswered).toEqual(mark);
    draft().discard(message(sent.sentAt, "fix"));
    await waitFor(() => draft().unanswered === null);
    expect(stored()).toEqual({ id: "two", text: "next" });
  });

  it("is nothing to this page when it was refused, or another draft is written here", async () => {
    saveDraft(KEY, { id: "one", text: "fix" });
    const draft = await page();
    written({ id: "one", text: "fix", sending: mark });
    written({ id: "one", text: "fix" });
    draft().onTextChange("");
    draft().onTextChange("something else");
    written({ id: "one", text: "fix", sending: mark });
    written(null);
    await new Promise((resolve) => setTimeout(resolve));
    expect(draft().unanswered).toBeNull();
  });
});

describe("a draft with nothing in it but a message's mark", () => {
  const picture = { ...sent, text: "" };
  const mark = sendingMark(picture, { body: "" });

  it("is an empty one, unless the message is still being sent", async () => {
    saveDraft(KEY, { text: "", sending: mark });
    expect((await page())().unanswered).toBeNull();
    await unmountAll();

    saveDraft(KEY, { text: "", sending: mark });
    const { end } = sendUnderWay(picture);
    expect((await page())().unanswered).toEqual(mark);
    end(null);
  });
});

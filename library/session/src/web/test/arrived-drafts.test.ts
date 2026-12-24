// @vitest-environment jsdom
/**
 * The drafts in the sidebar whose message arrived although the page was loaded again before they
 * had left with it (chat/use-arrived-drafts.ts). The same in a browser:
 * packages/web/e2e/home-send-reload.spec.mjs.
 *
 * - Given the server has the message, the draft goes, or keeps what was written after it.
 * - Given the server never got it, or the message was not posted yet, the draft stays as it is.
 * - Given that draft is the one on screen, it stays for its own page to see to.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import {
  draftKey,
  saveDraft,
  type DraftCache,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  parkActiveDraft,
  useDraftSessions,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { sendingMark } from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { useArrivedDrafts } from "@prismshadow/penguin-library-session/web/chat/use-arrived-drafts";
import { mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const sent = {
  sentAt: "2026-12-23T10:00:00.000Z",
  text: "fix",
  skills: [],
  attachments: [],
};
/** The mark a build up to 0.2.23 stored; since, it dies with its page (draft-cache.ts). */
const { sentAt, text: words } = sent;
const posted = { sentAt, text: words, to: "session-a", key: "k" };
/** A user of its own for every case: the parked drafts are kept in memory by user and Project. */
let users = 0;

/** The sidebar over one parked draft, with what the server says of its message. */
async function sidebar(draft: DraftCache, taken: boolean, open: "elsewhere" | "it" = "elsewhere") {
  const user = `u${(users += 1)}`;
  const answer = { keptMs: Number.MAX_SAFE_INTEGER };
  const server = stubFetch(() =>
    json(taken ? { ...answer, taken: { sessionId: "session-a" } } : answer),
  );
  saveDraft(draftKey(user, "proj"), draft);
  const id = parkActiveDraft(user, "proj");
  let texts: (string | undefined)[] = [];
  const List = () => {
    const drafts = useDraftSessions(user, "proj");
    useArrivedDrafts(user, "proj", drafts, open === "it" ? id : null);
    texts = drafts.map((entry) => entry.draft.text);
    return null;
  };
  await mount(h(List));
  return { server, texts: () => texts };
}

afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  localStorage.clear();
});

describe("a parked draft whose message was on its way when the page was loaded again", () => {
  it.each<[string, string, string[]]>([
    ["goes with a message that arrived", "fix", []],
    ["keeps what was written after it", "fix and more", ["and more"]],
  ])("%s", async (_, text, left) => {
    const { texts } = await sidebar({ text, sending: posted }, true);
    await waitFor(() => texts().join() === left.join());
  });

  it("stays when the server never got it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const { server, texts } = await sidebar({ text: "fix", sending: posted }, false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.requests).toHaveLength(2);
    expect(texts()).toEqual(["fix"]);
  });

  it.each<[string, DraftCache, "elsewhere" | "it"]>([
    ["was not posted yet", { text: "fix", sending: { sentAt, text: words } }, "elsewhere"],
    ["is on screen", { text: "fix", sending: posted }, "it"],
    ["was never sent", { text: "fix" }, "elsewhere"],
  ])("is not asked after when it %s", async (_, draft, open) => {
    const { server, texts } = await sidebar(draft, true, open);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(server.requests).toEqual([]);
    expect(texts()).toEqual(["fix"]);
  });
});

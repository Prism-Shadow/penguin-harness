// @vitest-environment jsdom
/**
 * What a conversation posts for a message (chat/session/main-chat-sends.tsx, `postWithFiles` in
 * chat/sent-draft.ts).
 *
 * - Given a message or steering whose file the server has lost, the box uploads it again and it goes
 *   once more, naming the new copy, under the same key; given that is lost too, or the box has no copy,
 *   it ends as refused, says why, and is not tried again.
 * - Every message says which permission the page showed, also one to a running Agent.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMainChatSends } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-sends";
import type { SentDraft } from "@prismshadow/penguin-library-session/web/chat/sent-draft";
import { LocaleProvider, shownPermission } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";

const SESSION = {
  sessionId: "s-1",
  approvalMode: "always-ask",
  sandbox: { mode: "workspace-write", network: "none" },
} as never;
let server: FakeFetch;
/** How often the server says that a file is gone. */
let lost: number;
let toasts: ReturnType<typeof hearToasts>;
let sends: ReturnType<typeof useMainChatSends>;

beforeEach(async () => {
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  toasts = hearToasts();
  lost = 0;
  server = stubFetch(() =>
    lost-- > 0 ? apiError(400, "upload_missing") : json({ sessionId: "s-1" }, 202),
  );
  const scope = {
    selected: SESSION,
    user: null,
    offlineOwner: "studio",
    stream: { retry: vi.fn(), error: null, unread: null, taskState: "running" },
    discardSessionDraft: vi.fn(),
    markDraftSending: vi.fn(),
    refuseDraft: vi.fn(),
    loseDraftAnswer: vi.fn(),
    messageKeyFor: () => "k",
    syncHealedSessionId: async () => {},
    unanswered: null,
    waitingHere: [],
    alreadySent: null,
    handedOn: null,
    sendWaiting: false,
    isDraftOpen: () => true,
    allItems: [],
    switches: { on: [] },
  };
  const Host = () => {
    sends = useMainChatSends(scope as never);
    return null;
  };
  await mount(h(LocaleProvider, null, h(Host)));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const sent = (uploadAgain?: SentDraft["uploadAgain"]) =>
  ({
    sentAt: "2026-12-30T10:00:00.000Z",
    text: "read it",
    skills: [],
    attachments: ["att-1"],
    ...(uploadAgain && { uploadAgain }),
  }) as unknown as SentDraft;
const bodies = () => server.requests.map((r) => r.body as Record<string, unknown>);

const WAYS = {
  message: async (draft: SentDraft) => {
    const input = [
      { type: "text" as const, text: "read it" },
      { type: "file" as const, fileName: "a.txt", uploadId: "up-old" },
    ];
    return (await sends.onSend(input, null, draft)) ? "queued" : "failed";
  },
  steering: (draft: SentDraft) =>
    sends.onSteer("read it", [], [{ fileName: "a.txt", uploadId: "up-old" }], draft),
};

it.each(["message", "steering"] as const)("uploads a %s's lost file again, once", async (way) => {
  const uploadAgain = vi.fn(async () => new Map([["up-old", "up-new"]]));
  for (const [times, answer] of [
    [1, "queued"],
    [2, "failed"],
  ] as const) {
    lost = times;
    server.requests.length = 0;
    uploadAgain.mockClear();
    let end: string | undefined;
    await act(async () => void (end = await WAYS[way](sent(uploadAgain))));
    expect(end).toBe(answer);
    expect(uploadAgain.mock.calls).toEqual([[["up-old"]]]);
    const [first, second] = bodies();
    expect(server.requests).toHaveLength(2);
    expect(second).toEqual(JSON.parse(JSON.stringify(first).replace("up-old", "up-new")));
    expect(second!.messageKey).toBe("k");
    expect(toasts).toHaveLength(times - 1);
  }
});

it("says why when there is no copy to upload again", async () => {
  lost = 1;
  let end: string | undefined;
  await act(async () => void (end = await WAYS.message(sent(async () => null))));
  expect(end).toBe("failed");
  expect(server.requests).toHaveLength(1);
  expect(toasts).toHaveLength(1);
});

it.each(["message", "steering"] as const)("a %s says which permission was shown", async (way) => {
  await act(async () => void (await WAYS[way](sent())));
  expect(bodies()).toEqual([expect.objectContaining({ noLooserThan: shownPermission(SESSION) })]);
});

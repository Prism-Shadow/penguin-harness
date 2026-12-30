// @vitest-environment jsdom
/**
 * An answer to an approval that changes nothing says why (chat/session/main-chat-composer.tsx).
 *
 * - Given an answer to an approval that didn't arrive, the approval stays open and a message says
 *   why; given somebody else answered first, it closes and nothing is said.
 * - Given a message whose answer was lost, the notice that this is being found out closes as soon as
 *   it is known, whether the message arrived or not (chat/session/main-chat-sends.tsx).
 * - Given Interrupt on a waiting message, the answer leaves its row alone: only the event that puts
 *   it in the other queue does that, and the answer can come first.
 *
 * An archive that was refused: conversation-acts.test.ts. That neither is said twice while
 * PenguinHarness is out of reach: packages/web's server-away.test.ts.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "@prismshadow/penguin-kit";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { useMainChatComposer } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-composer";
import { useMainChatSends } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-sends";
import { LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const SESSION = { sessionId: "s-1" } as never;
let status: number;
let toasts: ReturnType<typeof hearToasts>;

beforeEach(() => {
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  toasts = hearToasts();
  stubFetch(() => apiError(status, "some_code"));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What a hook returns when it is given only the part of the page this press uses. */
async function hook<Scope, Result>(use: (scope: Scope) => Result, part: object): Promise<Result> {
  let result: Result | undefined;
  const Host = () => {
    result = use(part as Scope);
    return null;
  };
  await mount(h(LocaleProvider, null, h(Host)));
  return result!;
}

it("says that an answer to an approval didn't arrive, unless somebody else gave one", async () => {
  const resolveApproval = vi.fn();
  const stream = { markLocalDecision: vi.fn(), forgetLocalDecision: vi.fn(), resolveApproval };
  const { onApprove } = await hook(useMainChatComposer, {
    selected: SESSION,
    unanswered: null,
    handedOn: null,
    stream,
  });
  status = 500;
  await act(() => onApprove("call-1", "allow", []));
  expect(resolveApproval).not.toHaveBeenCalled();
  expect(toasts).toHaveLength(1);
  status = 404;
  await act(() => onApprove("call-2", "allow", []));
  expect(resolveApproval).toHaveBeenCalledOnce();
  expect(toasts).toHaveLength(1);
});

it("leaves a waiting message in its row when the answer to Interrupt comes before the event", async () => {
  const forgetSteering = vi.fn();
  const { onInterruptSteering } = await hook(useMainChatComposer, {
    selected: SESSION,
    unanswered: null,
    handedOn: null,
    stream: { forgetSteering },
    onInterruptSteering: async () => true,
  });
  expect(await onInterruptSteering("steer-1")).toBe(true);
  expect(forgetSteering).not.toHaveBeenCalled();
});

it.each([
  ["didn't arrive", null],
  ["is in the conversation", { id: "m-1" }],
])(
  "closes the notice about a lost answer once it knows that the message %s",
  async (_, alreadySent) => {
    const close = vi.spyOn(toast, "close");
    const sent = { sentAt: "2026-12-25T10:00:00.000Z", text: "go on", skills: [], attachments: [] };
    const scope = {
      selected: { sessionId: "s-1", approvalMode: "always-ask", sandbox: {} },
      user: null,
      offlineOwner: "studio",
      stream: { retry: vi.fn(), error: null, unread: null, taskState: "idle" },
      discardSessionDraft: vi.fn(),
      markDraftSending: vi.fn(),
      refuseDraft: vi.fn(),
      loseDraftAnswer: vi.fn(),
      messageKeyFor: () => "k",
      unanswered: null,
      waitingHere: [],
      alreadySent: null,
      handedOn: null,
      sendWaiting: false,
      isDraftOpen: () => true,
      allItems: [],
      switches: { on: [] },
    };
    let onSend: ReturnType<typeof useMainChatSends>["onSend"];
    const Host = ({ now }: { now: object }) => {
      ({ onSend } = useMainChatSends({ ...scope, ...now } as never));
      return null;
    };
    const page = (now: object) => h(LocaleProvider, null, h(Host, { now }));
    const { rerender } = await mount(page({}));
    stubFetch(() => apiError(502, "not_the_server"));
    await act(() => onSend([{ type: "text", text: "go on" }], null, sent as never));
    expect(toasts).toEqual([["warning", S.chat.answerLost]]);
    const notice = vi.mocked(toast.warning).mock.results[0]!.value;

    await rerender(page({ unanswered: sent, sendWaiting: true }));
    expect(close).not.toHaveBeenCalled();
    await rerender(page({ unanswered: sent, alreadySent }));
    expect(close.mock.calls).toEqual([[notice]]);
    expect(toasts.slice(1)).toEqual(alreadySent ? [] : [["error", S.chat.notArrived]]);
  },
);

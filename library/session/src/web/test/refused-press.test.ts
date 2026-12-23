// @vitest-environment jsdom
/**
 * A press that changes nothing says why (session-list/main-sidebar-archive-session.tsx,
 * chat/session/main-chat-composer.tsx).
 *
 * - Given a conversation that can't be archived, its row stays and a message says why.
 * - Given an answer to an approval that didn't arrive, the approval stays open and a message says
 *   why; given somebody else answered first, it closes and nothing is said.
 *
 * That neither is said twice while PenguinHarness is out of reach: packages/web's
 * server-away.test.ts.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toastStore } from "@prismshadow/penguin-ui";
import { useMainChatComposer } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-composer";
import { useMainSidebarArchiveSession } from "@prismshadow/penguin-library-session/web/session-list/main-sidebar-archive-session";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const SESSION = { sessionId: "s-1" } as never;
let status: number;
const toasts = () => toastStore.getState().items;

beforeEach(() => {
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  toastStore.setState({ items: [] });
  stubFetch(() => apiError(status, "some_code"));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

/** What a hook returns when it is given only the part of the page these two presses use. */
async function hook<Scope, Result>(use: (scope: Scope) => Result, part: object): Promise<Result> {
  let result: Result | undefined;
  const Host = () => {
    result = use(part as Scope);
    return null;
  };
  await mount(h(LocaleProvider, null, h(Host)));
  return result!;
}

it("keeps the row of a conversation that can't be archived, and says so", async () => {
  const replace = vi.fn();
  const { archiveSession } = await hook(useMainSidebarArchiveSession, { replace });
  status = 500;
  await act(() => archiveSession(SESSION));
  expect(replace).not.toHaveBeenCalled();
  expect(toasts()).toHaveLength(1);
});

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
  expect(toasts()).toHaveLength(1);
  status = 404;
  await act(() => onApprove("call-1", "allow", []));
  expect(resolveApproval).toHaveBeenCalledOnce();
  expect(toasts()).toHaveLength(1);
});

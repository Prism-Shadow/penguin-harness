// @vitest-environment jsdom
/**
 * The message box of a page that was left (chat-input.tsx, lib/page-asked.ts in packages/web).
 *
 * - Given the address already names another conversation, or the next one is still being prepared,
 *   Enter and the send button send nothing, and the words stay in the box.
 * - Given the address names this conversation again, they send as ever, but not by an Enter that is
 *   held since it opened the conversation.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AuthProvider,
  LocaleProvider,
  PageIdentity,
  goAhead,
  type OpenPage,
} from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    return apiError(404, "not_found");
  });
});
afterEach(async () => {
  await act(async () => goAhead(null));
  await unmountAll();
  resetAllSessionUiSnapshots();
});

it("sends nothing from a page that was left, and keeps the words", async () => {
  const onSend = vi.fn(async () => true);
  const props = {
    status: "idle",
    sessionId: "here",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    initialText: "for the other one",
    onSend,
    onStop: async () => {},
  } as unknown as ComponentProps<typeof ChatInput>;
  const page: OpenPage = { id: "chat:here", kind: "session", title: "Here", path: "/chat/here" };
  const input = h(PageIdentity.Provider, { value: page }, h(ChatInput, props));
  const app = h(SignedIn, null, h(LocaleProvider, null, input));
  await mount(h(MemoryRouter, null, h(AuthProvider, null, app)));
  await waitFor(() => document.querySelector("textarea")?.value === "for the other one");
  const box = document.querySelector("textarea")!;
  const enter = async (repeat = false) => {
    await act(async () => {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, repeat }));
    });
    await settle();
  };

  await act(async () => goAhead({ session: "there" }));
  await enter();
  expect(onSend).not.toHaveBeenCalled();
  expect(box.value).toBe("for the other one");

  await act(async () => goAhead(null));
  await enter(true);
  expect(onSend).not.toHaveBeenCalled();
  await enter();
  expect(onSend).toHaveBeenCalledOnce();
});

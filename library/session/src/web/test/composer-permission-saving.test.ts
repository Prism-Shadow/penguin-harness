// @vitest-environment jsdom
/**
 * Sending while a permission picked a moment ago is still being saved (chat-input.tsx).
 * - Given the save under way, neither Send nor Enter sends, and the text stays; once it has
 *   settled, Send works again.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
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
  stubFetch(async ({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    return apiError(404, "not_found");
  });
});
afterEach(unmountAll);

it("holds the message until the permission is saved", async () => {
  const onSend = vi.fn(async () => true);
  const page = (modeSaving: boolean) => {
    const props = {
      status: "idle",
      sessionId: "s-saving",
      agents: [],
      skills: [],
      approvalMode: "always-ask",
      approvalModes: ["always-ask"],
      modelRef: { provider: "openai", modelId: "gpt-4o" },
      contextNow: 0,
      initialText: "Tidy up",
      modeSaving,
      onSend,
      onStop: async () => {},
    } as unknown as ComponentProps<typeof ChatInput>;
    const signedIn = h(SignedIn, null, h(LocaleProvider, null, h(ChatInput, props)));
    return h(MemoryRouter, null, h(AuthProvider, null, signedIn));
  };
  const view = await mount(page(true));
  await waitFor(() => document.querySelector("textarea")?.value === "Tidy up");
  expect(button(S.chat.send).disabled).toBe(true);
  const box = document.querySelector("textarea")!;
  await act(async () => {
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
  expect(onSend).not.toHaveBeenCalled();
  expect(box.value).toBe("Tidy up");

  await view.rerender(page(false));
  await click(button(S.chat.send));
  expect(onSend).toHaveBeenCalledOnce();
});

// @vitest-environment jsdom
/**
 * The notice over the message box that the model can't hold the compaction threshold
 * (chat-input.tsx) goes with the button in it that was pressed.
 *
 * - Given it, when "Change to 175k" has changed the threshold, or it is dismissed, the keyboard is
 *   in the message box. When the change is refused, the notice and the keyboard stay. Given the
 *   person is in another field by the time the server answers, the keyboard stays there.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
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
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    return apiError(404, "not_found");
  });
});
afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
});

/** The box of a conversation whose model holds 200k, for an Agent that compacts at 300k. */
async function composer(sessionId: string, change: () => Promise<void>) {
  const props: Partial<ComponentProps<typeof ChatInput>> = {
    status: "idle",
    sessionId,
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    contextWindow: 200_000,
    compactionLimit: 300_000,
    onChangeCompactionLimit: change,
    onSend: async () => true,
    onStop: async () => {},
  };
  const input = h(ChatInput, props as ComponentProps<typeof ChatInput>);
  const page = h(SignedIn, null, h(LocaleProvider, null, input));
  await mount(h(MemoryRouter, null, h(AuthProvider, null, page)));
  await waitFor(() => document.querySelector("[data-slot=alert]") !== null);
}
/** Presses it as the mouse does: it has the keyboard then. */
async function press(label: string) {
  const pressed = button(label);
  act(() => pressed.focus());
  await click(pressed);
  await settle();
  return pressed;
}
const box = () => document.querySelector("textarea");
const fix = () => S.chat.contextWindowUnderThresholdFix("175k");

it("gives the keyboard back to the message box once the threshold is changed", async () => {
  const change = vi.fn(async () => {});
  await composer("s-change", change);
  await press(fix());
  expect(change).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(box());
});

it("leaves the keyboard in a field the person went to before the answer", async () => {
  let answer = () => {};
  await composer("s-elsewhere", () => new Promise<void>((resolve) => (answer = resolve)));
  await press(fix());
  const elsewhere = document.body.appendChild(document.createElement("input"));
  act(() => elsewhere.focus());
  await act(async () => answer());
  await settle();
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

it("gives the keyboard back to the message box when it is dismissed", async () => {
  await composer("s-dismiss", async () => {});
  await press(S.chat.contextWindowUnderThresholdDismiss);
  expect(document.activeElement).toBe(box());
});

it("keeps the keyboard when the change is refused", async () => {
  await composer("s-refused", () => Promise.reject(new Error("refused")));
  const pressed = await press(fix());
  expect(document.activeElement).toBe(pressed);
});

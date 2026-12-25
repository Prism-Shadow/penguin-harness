// @vitest-environment jsdom
/** After Stop, the messages that were still queued stand in the box in the order they were typed. */
import { createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type Props = ComponentProps<typeof ChatInput>;

function composer(extra: Partial<Props>) {
  const props = {
    status: "idle",
    sessionId: "s-stopped",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend: async () => true,
    onStop: async () => {},
    ...extra,
  } as Props;
  return h(
    MemoryRouter,
    { initialEntries: ["/"] },
    h(AuthProvider, null, h(SignedIn, null, h(LocaleProvider, null, h(ChatInput, props)))),
  );
}

beforeEach(() => {
  stubLocalStorage(memoryStorage());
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

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

it("puts them back in the order they were typed, over what is in the box", async () => {
  const words = ["first thing", "second thing", "third thing"];
  await mount(
    composer({
      initialText: "typed since",
      returnedSteering: words.map((text) => ({ id: text, text })) as Props["returnedSteering"],
      onRecallSteering: async (id) => ({ text: id, images: [], files: [] }),
    }),
  );
  await waitFor(() => document.querySelector("textarea")?.value.split("\n").length === 4);
  expect(document.querySelector("textarea")!.value.split("\n")).toEqual([...words, "typed since"]);
});

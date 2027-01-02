// @vitest-environment jsdom
/**
 * `/agent` opens a list that the page is still reading when it appears. Run that early, it is not
 * sent to the model as a message: its row says that the list is loading, or that it could not be
 * read and choosing it reads it again, and the command opens the list once it is there.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ChatInput, type ListRead } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, type, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type Props = ComponentProps<typeof ChatInput>;

const AGENTS = [{ agentId: "default_agent", name: "General Agent" }] as Props["agents"];

const onSend = vi.fn(async () => true);
const again = vi.fn();
const LOADING: ListRead = { state: "loading", again };

function composer(extra: Partial<Props>) {
  const props = {
    status: "idle",
    sessionId: "s-wait",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend,
    onStop: async () => {},
    onHandoff: async () => true,
    onSwitchModel: async () => true,
    ...extra,
  } as Props;
  return h(
    MemoryRouter,
    { initialEntries: ["/"] },
    h(AuthProvider, null, h(SignedIn, null, h(LocaleProvider, null, h(ChatInput, props)))),
  );
}

const text = () => document.querySelector("textarea")!;
const press = (key: string) =>
  act(async () => {
    text().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
/** The rows of the "/" menu: the command and the words beside it. */
const rows = () =>
  [...document.querySelectorAll("button")]
    .map((row) => row.textContent ?? "")
    .filter((row) => row.startsWith("/"));
const agentList = () =>
  document.querySelector(`input[placeholder="${S.chat.agentSearchPlaceholder}"]`);

/** The box with `words` in it and Enter pressed. */
async function entered(words: string, extra: Partial<Props>) {
  const box = await mount(composer(extra));
  await waitFor(() => document.querySelector("textarea") !== null);
  await type(text(), words);
  await press("Enter");
  return box;
}

beforeEach(() => {
  onSend.mockClear();
  again.mockClear();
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

it("/agent says that its list is loading or not read, and opens it once it is there", async () => {
  const box = await entered("/agent", { agentsRead: LOADING });
  expect(rows()).toEqual([`/agent${S.common.loading}`]);

  await box.rerender(composer({ agentsRead: { state: "failed", again } }));
  expect(rows()).toEqual([`/agent${S.chat.commandListFailed}`]);
  await press("Enter");
  expect(again).toHaveBeenCalledTimes(1);
  expect(text().value).toBe("/agent");

  await box.rerender(composer({ agents: AGENTS }));
  await press("Enter");
  await waitFor(() => agentList() !== null);
  expect(text().value).toBe("");
  expect(onSend).not.toHaveBeenCalled();
});

// @vitest-environment jsdom
/**
 * `/agent` and `/model` open lists that the page is still reading when it appears. Run that early,
 * a command is not sent to the model as a message: its row says that the list is loading, and the
 * list opens when it comes, unless the person has gone on to something else. After a read that
 * failed the row says so, and choosing it reads the list again. Words that only look like a command
 * are a message.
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
const MODELS = [{ provider: "openai", modelId: "gpt-4o" }] as NonNullable<Props["models"]>;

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
/** The rows of the "/" menu, and those of them that say they are waiting. */
const rows = () =>
  [...document.querySelectorAll('[data-slot="command-item"]')].map((row) => row.textContent);
const agentList = () =>
  document.querySelector(`input[placeholder="${S.chat.agentSearchPlaceholder}"]`);

/** The box with `words` in it and Enter pressed. */
async function entered(words: string, extra: Partial<Props>) {
  const box = await mount(composer(extra));
  await waitFor(() => document.querySelector("textarea") !== null);
  text().focus();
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

it.each([
  ["/agent", { agentsRead: LOADING }, { agents: AGENTS }],
  ["/model", { modelsRead: LOADING }, { models: MODELS }],
])("%s says that its list is loading, and opens it when it comes", async (cmd, before, after) => {
  const box = await entered(cmd, before);
  expect(rows()).toEqual([`${cmd}${S.common.loading}`]);
  expect(text().value).toBe(cmd);

  await box.rerender(composer(after));
  await waitFor(() => agentList() !== null || document.querySelector('[role="dialog"]') !== null);
  expect(text().value).toBe("");
  expect(onSend).not.toHaveBeenCalled();
});

it.each([
  ["other words are in the box", () => type(text(), "/agent or not")],
  ["Escape closed the menu", () => press("Escape")],
  ["the focus is elsewhere", async () => text().blur()],
])("a list that comes when %s stays closed", async (_, goOn) => {
  const box = await entered("/agent", { agentsRead: LOADING });
  await goOn();
  const left = text().value;
  await box.rerender(composer({ agents: AGENTS }));
  expect(agentList()).toBeNull();
  expect(text().value).toBe(left);
  // Typed again later, the command waits for a new Enter.
  text().focus();
  await type(text(), "/agent");
  expect(agentList()).toBeNull();
  expect(onSend).not.toHaveBeenCalled();
});

it("a read that failed says so in the row, and choosing it reads again and opens the list", async () => {
  const box = await entered("/agent", { agentsRead: { state: "failed", again } });
  expect(rows()).toEqual([`/agent${S.chat.commandListFailed}`]);
  expect(again).toHaveBeenCalledTimes(1);
  expect(text().value).toBe("/agent");

  await box.rerender(composer({ agentsRead: LOADING }));
  await box.rerender(composer({ agents: AGENTS }));
  await waitFor(() => agentList() !== null);
  expect(onSend).not.toHaveBeenCalled();
});

it("a name that only looks like the command is a message", async () => {
  await entered("/agents", { agentsRead: LOADING, modelsRead: LOADING });
  expect(onSend).toHaveBeenCalledTimes(1);
});

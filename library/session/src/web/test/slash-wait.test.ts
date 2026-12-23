// @vitest-environment jsdom
/**
 * `/agent` and `/model` open lists that the page is still reading when it appears. Run that early,
 * a command is not sent to the model as a message: it waits, says so in its row, and opens its list
 * when that arrives. Writing on or Escape ends the wait and leaves the text. After a read that
 * failed the row says so, and choosing it reads the list again. Words that only look like a command
 * are a message.
 */
import { act, createElement as h, useState, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const FAILED: ListRead = { state: "failed", again };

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
/** The rows of the "/" menu that say they are waiting. */
const waiting = () =>
  [...document.querySelectorAll('[data-slot="command-item"][aria-busy="true"]')].map(
    (row) => row.textContent,
  );
const rows = () =>
  [...document.querySelectorAll('[data-slot="command-item"]')].map((row) => row.textContent);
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

describe("a command that is run before its list has arrived", () => {
  it("/agent waits in its row, then opens the list by itself", async () => {
    const box = await entered("/agent", { agentsRead: LOADING });
    expect(onSend).not.toHaveBeenCalled();
    expect(text().value).toBe("/agent");
    expect(waiting()).toHaveLength(1);
    expect(waiting()[0]).toContain(S.common.loading);
    expect(agentList()).toBeNull();

    await box.rerender(composer({ agents: AGENTS }));
    await waitFor(() => agentList() !== null);
    expect(text().value).toBe("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("/model waits the same way, for the models", async () => {
    const box = await entered("/model", { modelsRead: LOADING, agents: AGENTS });
    expect(text().value).toBe("/model");
    expect(waiting()).toHaveLength(1);

    await box.rerender(composer({ models: MODELS, agents: AGENTS }));
    await waitFor(() => document.querySelector('[role="dialog"]') !== null);
    expect(text().value).toBe("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("writing on ends the wait", async () => {
    const box = await entered("/agent", { agentsRead: LOADING });
    await type(text(), "/agent of change");
    await box.rerender(composer({ agents: AGENTS }));
    expect(agentList()).toBeNull();
    expect(text().value).toBe("/agent of change");
  });

  it("Escape ends the wait", async () => {
    const box = await entered("/agent", { agentsRead: LOADING });
    await press("Escape");
    await box.rerender(composer({ agents: AGENTS }));
    expect(agentList()).toBeNull();
    expect(text().value).toBe("/agent");
  });

  it("a read that failed says so in the row, and choosing the row again reads it again", async () => {
    const box = await entered("/agent", { agentsRead: LOADING });
    await box.rerender(composer({ agentsRead: FAILED }));
    expect(waiting()).toHaveLength(0);
    expect(rows()).toEqual([`/agent${S.chat.commandListFailed}`]);
    expect(again).not.toHaveBeenCalled();

    await press("Enter");
    expect(again).toHaveBeenCalledTimes(1);
    expect(text().value).toBe("/agent");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("the list opens by itself after the second read", async () => {
    let arrive = () => {};
    function Page() {
      const [read, setRead] = useState<ListRead["state"] | "there">("failed");
      arrive = () => setRead("there");
      return composer(
        read === "there"
          ? { agents: AGENTS }
          : { agentsRead: { state: read, again: () => setRead("loading") } },
      );
    }
    await mount(h(Page));
    await waitFor(() => document.querySelector("textarea") !== null);
    await type(text(), "/agent");
    await press("Enter");
    expect(waiting()).toHaveLength(1);
    await act(async () => arrive());
    await waitFor(() => agentList() !== null);
    expect(text().value).toBe("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("nothing waits before the command is run", async () => {
    await mount(composer({ agentsRead: LOADING }));
    await waitFor(() => document.querySelector("textarea") !== null);
    await type(text(), "/agent");
    expect(document.querySelectorAll('[data-slot="command-item"]')).toHaveLength(1);
    expect(waiting()).toHaveLength(0);
  });

  it("a name that only looks like the command is a message", async () => {
    await entered("/agents", { agentsRead: LOADING, modelsRead: LOADING });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

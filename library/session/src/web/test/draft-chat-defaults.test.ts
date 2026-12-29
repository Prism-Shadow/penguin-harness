// @vitest-environment jsdom
/**
 * A new conversation waits for its Project's new-chat defaults (chat/body/draft-view.tsx,
 * chat/draft-permission.ts): the Workspace of the first message and the approval mode shown beside
 * it come from them, so a message sent before they are known, or after a read that failed, never
 * goes out as if there were none.
 *
 * - Given defaults still on their way, a message sent creates nothing and stays in the box, and the
 *   page says what it waits for; when they arrive, one Session is created in the Project's
 *   Workspace.
 * - Given a Project that asks, the create says so and names no approval mode, whether the message
 *   was sent before the defaults arrived or after: nobody picked one, so the server applies the
 *   Project's.
 * - Given such a waiting message, editing it or opening the folder picker takes the send back:
 *   nothing goes out by itself.
 * - Given a first read that fails, they are read again and the waiting message goes out with them.
 * - Given every read failing, nothing is created, the text stays, and the page says so with a way
 *   to try again; the message sent after that starts in the Project's Workspace.
 * - Given the page left before they arrived, the next visit still starts in the Project's
 *   Workspace.
 * - The same for the Agents and the models, which a Session is created for: Send is on while they
 *   are on their way, and a message sent then says what it waits for and goes out once. Agents that
 *   can't be read end the wait: the text stays, and the page says so with a way to try again. The
 *   models are read until they come, and the message goes out then. Models that arrive with none to
 *   start with end the wait, and the page says that a default one is missing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { toastStore } from "@prismshadow/penguin-ui";
import type { ChatDefaultsDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import { S } from "@prismshadow/penguin-web/internal";
import { draftKey, saveDraft } from "@prismshadow/penguin-library-session/web";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { whereIs } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  AGENT_ID,
  MODELS,
  PROJECT_ID,
  draftWorld,
  mountDraft,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import type { DraftWorld } from "@prismshadow/penguin-web/test-helpers/draft-world";

// The page's socket is the test's to drive, as in draft-send.test.ts.
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("@prismshadow/penguin-web/internal")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const DRAFT_KEY = draftKey(ADMIN_ME.user.userId, PROJECT_ID);
const TEXT = "Look at the build";
/** What the Project's owner set for new conversations. */
const DEFAULTS: ChatDefaultsDto = {
  approvalMode: "always-ask",
  workspace: "/srv/default",
  sandbox: { mode: "danger-full-access", network: "open", defaultApprovalMode: "allow-all" },
};

const composer = () => document.querySelector("textarea")!;
const page = () => document.body.textContent;
/** Each create so far: the Workspace it named. */
const creates = (world: DraftWorld) =>
  world.creates().map((r) => (r.body as { workspace?: string }).workspace);

/** Something read that arrives, or fails, when the test says so; a read after that one succeeds. */
function lateRead<T>(value: T) {
  let settle: (fails: boolean) => void = () => {};
  let isFirst = true;
  const read = () => {
    if (!isFirst) return Promise.resolve(value);
    isFirst = false;
    return new Promise<T>((resolve, reject) => {
      settle = (fails) => (fails ? reject(new Error("no answer")) : resolve(value));
    });
  };
  return { read, arrive: () => settle(false), fail: () => settle(true) };
}

/** Defaults that arrive when the test says so. */
function late() {
  let arrive: () => void = () => {};
  const defaults = new Promise<ChatDefaultsDto>((resolve) => {
    arrive = () => resolve(DEFAULTS);
  });
  return { defaults, arrive };
}

/** The draft page as a returning person finds it: its Agent known at once, its text in the box. */
async function draftReady() {
  saveDraft(DRAFT_KEY, { agentId: AGENT_ID, text: TEXT });
  const router = await mountDraft();
  await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
  return router;
}

/** A clock the test moves on by itself; it also keeps going, for the helpers that settle on it. */
const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });

/** Lets `ms` of the page's own waiting pass at once, and what it asks for then answer. */
async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => toastStore.setState({ items: [] }));
afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a new conversation and its Project's defaults", () => {
  it("holds the message until they are known, then starts with them", async () => {
    const { defaults, arrive } = late();
    const world = draftWorld({ chatDefaults: () => defaults });
    const router = await draftReady();

    await click(button(S.chat.send));
    await settle();
    expect(creates(world)).toEqual([]);
    expect(composer().value).toBe(TEXT);
    expect(page()).toContain(S.chat.newChatDefaultsWaiting);

    await run(arrive);
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual(["/srv/default"]);
  });

  it.each(["before", "after"])(
    "leaves the approval mode to the server when sent %s they arrive",
    async (sent) => {
      const { defaults, arrive } = late();
      const world = draftWorld({ chatDefaults: () => defaults });
      const router = await draftReady();
      if (sent === "after") await run(arrive);
      await click(button(S.chat.send));
      if (sent === "before") await run(arrive);
      await waitFor(() => whereIs(router) === "/chat/session-1", 40);
      expect(creates(world)).toEqual(["/srv/default"]);
      expect(world.creates()[0]!.body).not.toHaveProperty("approvalMode");
      expect(world.creates()[0]!.body).toHaveProperty("shownApprovalMode", "always-ask");
    },
  );

  it("sends nothing by itself once the folder picker was opened", async () => {
    const { defaults, arrive } = late();
    const world = draftWorld({ chatDefaults: () => defaults });
    await draftReady();
    await click(button(S.chat.send));
    await click(button(`${S.chat.workspaceAuto}, ${S.chat.workspace}`));
    expect(page()).not.toContain(S.chat.newChatDefaultsWaiting);

    await run(arrive);
    await settle();
    expect(creates(world)).toEqual([]);
    expect(composer().value).toBe(TEXT);
  });

  it("sends nothing by itself once the waiting message was edited", async () => {
    const { defaults, arrive } = late();
    const world = draftWorld({ chatDefaults: () => defaults });
    const router = await draftReady();
    await click(button(S.chat.send));
    await type(composer(), `${TEXT}, then`);
    expect(page()).not.toContain(S.chat.newChatDefaultsWaiting);

    await run(arrive);
    await settle();
    expect(creates(world)).toEqual([]);
    expect(composer().value).toBe(`${TEXT}, then`);

    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual(["/srv/default"]);
  });

  it("reads them again when the read fails, and the message goes out with them", async () => {
    let failures = 2;
    const world = draftWorld({
      chatDefaults: () => (failures-- > 0 ? apiError(503, "server_unavailable") : DEFAULTS),
    });
    fakeClock();
    const router = await draftReady();
    await click(button(S.chat.send));
    await pass(1);
    expect(creates(world)).toEqual([]);

    await pass(8_000);
    expect(whereIs(router)).toBe("/chat/session-1");
    expect(creates(world)).toEqual(["/srv/default"]);
  });

  it("creates nothing while they cannot be read, says so, and reads them again when asked", async () => {
    let down = true;
    const world = draftWorld({
      chatDefaults: () => (down ? apiError(503, "server_unavailable") : DEFAULTS),
    });
    fakeClock();
    const router = await draftReady();
    await click(button(S.chat.send));
    await pass(12_000);
    expect(creates(world)).toEqual([]);
    expect(whereIs(router)).toBe("/chat/new");
    expect(composer().value).toBe(TEXT);
    expect(page()).toContain(S.chat.newChatDefaultsFailed);

    down = false;
    await click(button(S.common.retry));
    await pass(1);
    expect(page()).not.toContain(S.chat.newChatDefaultsFailed);
    expect(creates(world)).toEqual([]);
    await click(button(S.chat.send));
    await pass(1_000);
    expect(whereIs(router)).toBe("/chat/session-1");
    expect(creates(world)).toEqual(["/srv/default"]);
  });

  /** One of the lists is late; the page is a first visit's, with no Agent chosen yet. */
  const lists = {
    models: () => {
      const { read, ...late } = lateRead(MODELS);
      return { world: draftWorld({ readModels: read }), ...late };
    },
    agents: () => {
      const { read, ...late } = lateRead<Response | void>(undefined);
      const beforeAgents = () => read().catch(() => apiError(503, "server_unavailable"));
      return { world: draftWorld({ beforeAgents }), ...late };
    },
  };
  /** A press on Send, or Enter in the box. */
  const presses = {
    Send: () => click(button(S.chat.send)),
    Enter: () =>
      run(() =>
        composer().dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
        ),
      ),
  };
  /** The lists are read again by themselves after a while: time passes, really. */
  const until = async (ready: () => boolean) => {
    for (const end = Date.now() + 10_000; !ready() && Date.now() < end;)
      await run(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(ready()).toBe(true);
  };
  const mountTyped = async () => {
    saveDraft(DRAFT_KEY, { text: TEXT });
    const router = await mountDraft();
    await waitFor(() => hasButton(S.chat.send), 40);
    await settle();
    return router;
  };

  it.each([
    ["models", "Send"],
    ["models", "Enter"],
    ["agents", "Send"],
    ["agents", "Enter"],
  ] as const)("holds the message until the %s are known when sent by %s", async (list, how) => {
    const { world, arrive } = lists[list]();
    const router = await mountTyped();
    expect(button(S.chat.send).disabled).toBe(false);
    await presses[how]();
    await settle();
    expect(creates(world)).toHaveLength(0);
    expect(composer().value).toBe(TEXT);
    expect(page()).toContain(
      list === "models" ? S.chat.newChatModelsWaiting : S.chat.newChatAgentWaiting,
    );

    await run(arrive);
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toHaveLength(1);
  });

  it("goes on waiting when the models cannot be read, and sends once they are", async () => {
    const { world, fail } = lists.models();
    const router = await mountTyped();
    await click(button(S.chat.send));
    await run(fail);
    await settle();
    expect(page()).toContain(S.chat.newChatModelsWaiting);
    expect(composer().value).toBe(TEXT);
    expect(creates(world)).toHaveLength(0);
    // They are asked for again by themselves, a second later.
    await until(() => whereIs(router) === "/chat/session-1");
    expect(creates(world)).toHaveLength(1);
  });

  it("offers to read the models again when they cannot be read, and sends nothing by that", async () => {
    const { world, fail } = lists.models();
    const router = await mountTyped();
    await run(fail);
    await waitFor(() => page()!.includes(S.chat.newChatListsFailed), 40);

    await click(button(S.common.retry));
    await waitFor(() => !page()!.includes(S.chat.newChatListsFailed), 40);
    await settle();
    expect(creates(world)).toHaveLength(0);
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toHaveLength(1);
  });

  it("reads the models again for a message sent after they could not be read", async () => {
    const { world, fail } = lists.models();
    const router = await mountTyped();
    await run(fail);
    await waitFor(() => page()!.includes(S.chat.newChatListsFailed), 40);
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toHaveLength(1);
  });

  /** The Agents cannot be read until `up`. */
  const agentsDown = () => {
    let down = true;
    const beforeAgents = async () => (down ? apiError(503, "server_unavailable") : undefined);
    return { world: draftWorld({ beforeAgents }), up: () => (down = false) };
  };

  it("sends the waiting message when a read of the agents that failed is made up for", async () => {
    const { world, up } = agentsDown();
    const router = await mountTyped();
    await click(button(S.chat.send));
    expect(page()).toContain(S.chat.newChatAgentWaiting);
    up();
    await until(() => whereIs(router) === "/chat/session-1");
    expect(creates(world)).toHaveLength(1);
  });

  it("keeps the message while the agents cannot be read, and reads them again for the next one", async () => {
    const { world, up } = agentsDown();
    const router = await mountTyped();
    await click(button(S.chat.send));
    await until(() => page()!.includes(S.chat.newChatListsFailed));
    expect(creates(world)).toHaveLength(0);
    expect(composer().value).toBe(TEXT);

    up();
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toHaveLength(1);
  });

  it("says that a default model is missing when the models arrive without one", async () => {
    const { read, arrive } = lateRead({ ...MODELS, defaultModel: undefined } as ModelsResponse);
    const world = draftWorld({ readModels: read });
    await mountTyped();
    await click(button(S.chat.send));
    await run(arrive);
    await waitFor(() => page()!.includes(S.defaultModels.composerNone), 40);
    expect(page()).not.toContain(S.chat.newChatModelsWaiting);
    expect(button(S.chat.send).disabled).toBe(true);
    expect(creates(world)).toHaveLength(0);
    expect(composer().value).toBe(TEXT);
  });

  it("keeps the Project's Workspace for a draft left before they arrived", async () => {
    let answers = false;
    const world = draftWorld({
      chatDefaults: () => (answers ? DEFAULTS : new Promise<ChatDefaultsDto>(() => {})),
    });
    await draftReady();
    await unmountAll();

    answers = true;
    const router = await mountDraft();
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual(["/srv/default"]);
  });
});

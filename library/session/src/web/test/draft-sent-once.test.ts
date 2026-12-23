// @vitest-environment jsdom
/**
 * A message goes once, and never vanishes without a word: from New chat (draft-view.tsx, against
 * the draft world's server) and from a conversation's composer (chat-input.tsx, sent-elsewhere.ts).
 *
 * - Given the first message is on its way, New chat left and opened again shows its text and does
 *   not send it a second time; when it has gone, the box is empty.
 * - Given that message is refused after New chat was opened again, its text stays and can be sent.
 * - Given another text is written in the New chat opened meanwhile, that one can be sent at once.
 * - Given Enter before the new chat's models are in, the message goes once they are, also when the
 *   Project's defaults, which it waits for first (draft-chat-defaults.test.ts), come before them.
 * - Given the page is left while the message waits for them, nothing is sent; a toast says so, and
 *   the text is still in New chat.
 * - Given a conversation is opened again while its message is on its way, its composer waits, and
 *   gives up what was sent when it has gone, keeping what was typed after it.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStore } from "@prismshadow/penguin-ui";
import type { ChatDefaultsDto } from "@prismshadow/penguin-server/api";
import { S } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  button,
  hasButton,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  draftWorld,
  mountDraft,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";

// The page's socket is the test's to drive, as in draft-send.test.ts: mocked at the stand-in the
// app imports (vitest.config.ts).
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual =
    await importActual<typeof import("@prismshadow/penguin-web/test/socket-stand-in")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const SENT = "Plan the migration";

beforeEach(() => toastStore.setState({ items: [] }));
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

const composer = () => document.querySelector("textarea")!;
const canSend = () => hasButton(S.chat.send) && !button(S.chat.send).disabled;
const toasts = () => toastStore.getState().items.map((item) => item.text);
const enter = () =>
  run(() =>
    composer().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );

/** New chat with `text` typed. */
async function newChat(text: string) {
  const router = await mountDraft();
  await waitFor(() => composer() !== null, 40);
  await type(composer(), text);
  return router;
}
type Router = Awaited<ReturnType<typeof mountDraft>>;
/** The conversation of another chat, then New chat again. */
async function leaveAndReturn(router: Router) {
  await run(() => router.navigate("/chat/another"));
  await waitFor(() => composer() === null, 40);
  await run(() => router.navigate("/chat/new"));
  await waitFor(() => composer() !== null && hasButton(S.chat.send), 40);
}

describe("the first message of a new chat", () => {
  it("is not sent twice from New chat opened again, whose box is empty once it has gone", async () => {
    const world = draftWorld();
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    world.hold("task");
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);

    await leaveAndReturn(router);
    expect(composer().value).toBe(SENT);
    expect(canSend()).toBe(false);
    await enter();
    world.release();
    await waitFor(() => composer().value === "", 40);
    expect(world.creates()).toHaveLength(1);
    expect(world.tasks()).toHaveLength(1);

    await leaveAndReturn(router);
    expect(composer().value).toBe("");
  });

  it("stays in New chat opened again when it is refused, and can be sent", async () => {
    const world = draftWorld();
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    world.hold("task");
    world.refuseNext("task", { status: 500, code: "internal" });
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);
    await leaveAndReturn(router);
    world.release();
    await waitFor(canSend, 40);
    expect(composer().value).toBe(SENT);
    await enter();
    await waitFor(() => world.tasks().length === 2, 40);
    await waitFor(() => router.state.location.pathname !== "/chat/new", 40);
  });

  it("does not hold up another one written meanwhile", async () => {
    const world = draftWorld();
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    world.hold("task");
    await enter();
    await waitFor(() => world.tasks().length === 1, 40);
    await leaveAndReturn(router);
    await type(composer(), "Something else");
    expect(canSend()).toBe(true);
    world.release();
    await waitFor(() => world.sessionsOn(null).length === 1, 40);
    expect(composer().value).toBe("Something else");
  });

  it("waits for the models once it has waited for the Project's defaults", async () => {
    const known = Promise.withResolvers<ChatDefaultsDto>();
    const world = draftWorld({ chatDefaults: () => known.promise, modelsLate: true });
    await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await enter();
    known.resolve({});
    await waitFor(() => !canSend(), 40);
    expect(composer().value).toBe(SENT);
    expect(world.creates()).toHaveLength(0);
    await run(() => world.modelsRead());
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.creates()).toHaveLength(1);
    expect(toasts()).toEqual([]);
  });

  it("waits for the models when Enter comes before they are read", async () => {
    const world = draftWorld({ modelsLate: true });
    await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    expect(world.creates()).toHaveLength(0);
    await run(() => world.modelsRead());
    await waitFor(() => world.tasks().length === 1, 40);
    expect(world.creates()[0]!.body).toMatchObject({ provider: "custom", modelId: "m-1" });
  });

  it("is a draft, and says so, when the page is left while it waits", async () => {
    const world = draftWorld({ modelsLate: true });
    const router = await newChat(SENT);
    await waitFor(canSend, 40);
    await enter();
    await waitFor(() => !canSend(), 40);
    await leaveAndReturn(router);
    expect(toasts()).toEqual([S.chat.notSentIsDraft]);
    await run(() => world.modelsRead());
    await waitFor(canSend, 40);
    expect(composer().value).toBe(SENT);
    expect(world.creates()).toHaveLength(0);
  });
});

describe("a message in a conversation opened again", () => {
  /** The composer of conversation "a", with its stored draft `initialText`. */
  const conversation = (props: object) =>
    h(ChatInput, {
      status: "idle",
      onSend: async () => true,
      onStop: async () => undefined,
      modelRef: null,
      contextNow: 0,
      vision: true,
      approvalMode: "always-ask",
      approvalModes: ["always-ask"],
      sandbox: { mode: "danger-full-access", network: "open" },
      onChangePermission: () => undefined,
      modeSaving: false,
      agents: [],
      machineId: null,
      skills: [],
      sentFrom: "a",
      initialText: SENT,
      ...props,
    } as Parameters<typeof ChatInput>[0]);

  it("is waited for, and leaves the box with what was typed after it kept", async () => {
    draftWorld();
    const gone = Promise.withResolvers<boolean>();
    const first = vi.fn(() => gone.promise);
    await mountInWorld(conversation({ onSend: first }));
    await waitFor(() => composer() !== null && canSend(), 40);
    await enter();
    expect(first).toHaveBeenCalledTimes(1);
    await unmountAll();

    const second = vi.fn(async () => true);
    const kept = vi.fn();
    await mountInWorld(conversation({ onSend: second, onTextChange: kept }));
    await waitFor(() => composer() !== null && hasButton(S.chat.send), 40);
    expect(canSend()).toBe(false);
    await enter();
    await type(composer(), `${SENT} and test it`);
    await run(() => gone.resolve(true));
    await waitFor(canSend, 40);
    expect(composer().value).toBe("and test it");
    expect(kept).toHaveBeenLastCalledWith("and test it");
    expect(second).not.toHaveBeenCalled();
  });
});

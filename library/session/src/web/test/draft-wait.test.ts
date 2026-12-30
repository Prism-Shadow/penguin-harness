// @vitest-environment jsdom
/**
 * A first message that cannot go yet, and what is written meanwhile (chat/body/draft-view.tsx,
 * chat/use-send-wait.ts, chat/sent-draft.ts).
 *
 * - Given text written after a message was sent and before it was accepted, only the message leaves:
 *   the rest is in the new Session's composer.
 * - Given the page left while a message is on its way, the message leaves the draft it was written
 *   in, or the draft that one was parked as, and what was written after it stays there.
 * - Given the box emptied meanwhile and written in anew, or another text pasted over the message in
 *   one step, that text stays whole, also when it begins with the words that were sent.
 * - Given New chat opened again while its message is on its way, other words written there can be
 *   sent at once, and stay when that message has gone.
 * - Given models still on their way, or a read of them that failed, a message is taken, asks for
 *   them again and goes out with the default model; a Project without a default model says so.
 * - Given models that arrive, Send stays on until the default one is chosen: an Enter in that
 *   moment is not dropped.
 * - Given an Agent the last visit named, a message waits until this Project's list confirms it.
 * - Given an Agent list that failed, a message that starts to wait asks for it again.
 * - Given a waiting message, Send says it is waiting, to a screen reader too, and takes no second
 *   press.
 * - Given an answer that was lost, a notice says that this is being found out; it closes by itself
 *   once it is known, and only then another says that the message did not arrive.
 * - Given a file the server has lost, the message goes to the Session once it is uploaded again.
 * - Given the page left while a message waits, nothing is created, and one notice says it was not
 *   sent and where the text is; a prompt an AI surface composed is kept too, once it was sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { toast } from "@prismshadow/penguin-kit";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import type { ChatDefaultsDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import { S } from "@prismshadow/penguin-web/internal";
import {
  draftKey,
  loadDraft,
  saveDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  draftSessionsKey,
  getDraftSession,
  parkActiveDraft,
  removeDraftSession,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { whereIs } from "@prismshadow/penguin-web/test-helpers/agent-app";
import {
  button,
  click,
  hasButton,
  pasteOver,
  pickFile,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { json, apiError, routeXhrToFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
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

const USER = ADMIN_ME.user.userId;
const DRAFT_KEY = draftKey(USER, PROJECT_ID);
const MESSAGE = "Look at the build";

const composer = () => document.querySelector("textarea")!;
let heard: ReturnType<typeof hearToasts>;
const toasts = () => heard.map(([, text]) => text);
/** The text each first task carried. */
const sentTexts = (world: DraftWorld) =>
  world.tasks().map((r) => (r.body as { input: { text?: string }[] }).input[0]?.text);
const agentReads = (world: DraftWorld) =>
  world.fetch.requests.filter((r) => r.method === "GET" && r.path.endsWith("/agents")).length;

/** The draft page with the message typed and its Send live. */
async function typed(draft: Parameters<typeof saveDraft>[1] = {}) {
  saveDraft(DRAFT_KEY, draft);
  const router = await mountDraft();
  await waitFor(() => composer() !== null);
  await type(composer(), MESSAGE);
  await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
  return router;
}

/** Defaults the test gives when it says so: until then a sent message waits. */
function lateDefaults() {
  let answer: (defaults: ChatDefaultsDto) => void = () => {};
  const late = new Promise<ChatDefaultsDto>((resolve) => {
    answer = resolve;
  });
  return { chatDefaults: () => late, arrive: () => run(() => answer({})) };
}

beforeEach(() => (heard = hearToasts()));
afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  for (const { id } of JSON.parse(
    localStorage.getItem(draftSessionsKey(USER, PROJECT_ID)) ?? "[]",
  ) as { id: string }[]) {
    removeDraftSession(USER, PROJECT_ID, id);
  }
  localStorage.clear();
  sessionStorage.clear();
});

describe("what is written while a message is on its way", () => {
  it("goes to the new Session's composer, and only the message is sent", async () => {
    const world = draftWorld();
    const router = await typed();
    world.hold("create");
    await click(button(S.chat.send));
    await type(composer(), `${MESSAGE} and then the tests`);
    world.release();
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);

    expect(sentTexts(world)).toEqual([MESSAGE]);
    expect(loadDraft(sessionDraftKey(USER, "session-1")).text).toBe("and then the tests");
    expect(loadDraft(DRAFT_KEY).text).toBeUndefined();
  });

  it.each([
    ["typed", "stays"],
    ["typed", "leaves"],
    ["pasted", "stays"],
    ["pasted", "leaves"],
  ])("keeps words that begin the same whole, %s over it, when one %s", async (how, does) => {
    const next = `${MESSAGE} logs instead`;
    const world = draftWorld();
    const router = await typed();
    world.hold("task");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 1, 40);
    if (how === "typed") {
      await type(composer(), "");
      await type(composer(), next);
    } else await pasteOver(composer(), next);
    if (does === "leaves") await act(() => router.navigate("/chat/another"));

    await run(() => world.release());
    const kept = does === "stays" ? sessionDraftKey(USER, "session-1") : DRAFT_KEY;
    await waitFor(() => loadDraft(kept).text !== undefined && !loadDraft(DRAFT_KEY).sending, 40);
    expect(loadDraft(kept).text).toBe(next);
    expect(sentTexts(world)).toEqual([MESSAGE]);
  });

  it.each([
    ["nothing", MESSAGE, undefined],
    ["more text", `${MESSAGE} and then the tests`, "and then the tests"],
  ])("leaves %s in the draft when the page is left meanwhile", async (_, text, left) => {
    const world = draftWorld();
    const router = await typed();
    world.hold("task");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 1, 40);
    if (text !== MESSAGE) await type(composer(), text);
    await act(() => router.navigate("/chat/another"));
    expect(loadDraft(DRAFT_KEY).text).toBe(text);

    await run(() => world.release());
    await waitFor(() => loadDraft(DRAFT_KEY).text === left, 40);
    expect(whereIs(router)).toBe("/chat/another");
  });

  it("holds up no other words in New chat opened again", async () => {
    const world = draftWorld();
    const router = await typed();
    world.hold("task");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 1, 40);
    await act(() => router.navigate("/chat/another"));
    await act(() => router.navigate("/chat/new"));
    await waitFor(() => hasButton(S.chat.sendWaiting), 40);
    expect(composer().value).toBe(MESSAGE);
    await type(composer(), "Something else");
    expect(button(S.chat.send).disabled).toBe(false);

    await run(() => world.release());
    await settle();
    expect(whereIs(router)).toBe("/chat/new");
    expect(composer().value).toBe("Something else");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 2, 40);
    expect(sentTexts(world)).toEqual([MESSAGE, "Something else"]);
  });

  it("takes the message out of the draft New chat parked it as", async () => {
    const world = draftWorld();
    const router = await typed();
    world.hold("task");
    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length === 1, 40);
    const parked = parkActiveDraft(USER, PROJECT_ID)!;
    await act(() => router.navigate("/chat/another"));
    saveDraft(DRAFT_KEY, { text: "Something else" });

    await run(() => world.release());
    await waitFor(() => getDraftSession(USER, PROJECT_ID, parked) === null, 40);
    expect(loadDraft(DRAFT_KEY).text).toBe("Something else");
  });
});

describe("a message sent before the page knows all it needs", () => {
  it("waits for the models, asks for them again, and goes out with the default one", async () => {
    const world = draftWorld({ models: null });
    const router = await typed();
    await click(button(S.chat.send));
    await settle();
    expect(world.creates()).toEqual([]);
    expect(world.modelAsks()).toBe(1);

    await run(() => world.giveModels(MODELS));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(
      world.creates().map((r) => (r.body as { provider?: string; modelId?: string }).modelId),
    ).toEqual(["m-1"]);
  });

  it("goes out by itself when the models come after a read that failed", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
      shouldAdvanceTime: true,
    });
    let down = true;
    let failAll = () => {};
    const broken = new Promise<void>((resolve) => (failAll = resolve));
    const world = draftWorld({
      readModels: async () => {
        if (!down) return undefined;
        await broken;
        throw new Error("offline");
      },
    });
    const router = await typed();
    await click(button(S.chat.send));
    await run(() => failAll());
    await settle();
    expect(world.creates()).toEqual([]);
    expect(hasButton(S.chat.sendWaiting)).toBe(true);
    expect(composer().value).toBe(MESSAGE);

    // The page asks again by itself, a second later.
    down = false;
    await run(() => vi.advanceTimersByTimeAsync(1_100));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(world.creates()).toHaveLength(1);
  });

  it("is not refused in the moment between the models and the choice of the default one", async () => {
    const world = draftWorld({ models: null });
    await typed();
    const turnedOff: string[] = [];
    const watch = new MutationObserver((records) =>
      turnedOff.push(...records.map(({ attributeName }) => attributeName!)),
    );
    watch.observe(button(S.chat.send), { attributeFilter: ["disabled", "aria-disabled"] });
    await run(() => world.giveModels(MODELS));
    await settle();
    watch.disconnect();
    expect(turnedOff).toEqual([]);
    expect(button(S.chat.send).disabled).toBe(false);
  });

  it("says at once that the Project has no default model when they arrive without one", async () => {
    const world = draftWorld({ models: null });
    await typed();
    await click(button(S.chat.send));
    await settle();
    await run(() => world.giveModels({ ...MODELS, defaultModel: undefined } as ModelsResponse));
    await waitFor(() => toasts().length > 0, 40);
    expect(toasts()).toEqual([S.defaultModels.composerNone]);
    expect(world.creates()).toEqual([]);
    expect(composer().value).toBe(MESSAGE);
  });

  it("waits for the Agent list, though the last visit named the Agent", async () => {
    let answer: () => void = () => {};
    let held = true;
    const late = new Promise<undefined>((resolve) => {
      answer = () => resolve(undefined);
    });
    const world = draftWorld({
      agents: () => (held ? (late as unknown as Promise<Response>) : undefined),
    });
    const router = await typed({ agentId: AGENT_ID });
    await click(button(S.chat.send));
    await settle();
    expect(world.creates()).toEqual([]);

    held = false;
    await run(() => answer());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(world.creates()).toHaveLength(1);
  });

  it("asks for an Agent list that failed again", async () => {
    let down = true;
    const world = draftWorld({
      agents: () => (down ? apiError(503, "server_unavailable") : undefined),
    });
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
      shouldAdvanceTime: true,
    });
    const router = await typed();
    // Read by itself at 1 s and 3 s, and then said to have failed: the next read is 4 s away.
    await run(() => vi.advanceTimersByTimeAsync(3_100));
    const before = agentReads(world);
    down = false;
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(agentReads(world)).toBeGreaterThan(before);
  });

  it("shows on Send that it waits, says so aloud, and takes no second press", async () => {
    const defaults = lateDefaults();
    const world = draftWorld({ chatDefaults: defaults.chatDefaults });
    const router = await typed({ agentId: AGENT_ID });
    await click(button(S.chat.send));
    await waitFor(() => hasButton(S.chat.sendWaiting));
    const waiting = button(S.chat.sendWaiting);
    expect(waiting.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector('[role="status"][data-slot="send-wait"]')?.textContent).toBe(
      S.chat.sendWaiting,
    );

    await click(waiting);
    await defaults.arrive();
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(world.creates()).toHaveLength(1);
  });
});

describe("a message whose answer was lost", () => {
  it("is being found out, and that notice closes once it is known", async () => {
    let answer = (): void => {};
    const known = new Promise<void>((resolve) => (answer = resolve));
    const world = draftWorld({
      extra: (r) =>
        r.path.includes("/sent/") ? known.then(() => json({ keptMs: 3_600_000 })) : undefined,
    });
    const close = vi.spyOn(toast, "close");
    await typed();
    world.refuseNext("task", { status: 502, code: "not_the_server" });
    await click(button(S.chat.send));
    await waitFor(() => heard.length > 0, 40);
    expect(heard).toEqual([["warning", S.chat.answerLost]]);
    const notice = vi.mocked(toast.warning).mock.results[0]!.value;

    vi.useFakeTimers({ shouldAdvanceTime: true });
    await run(async () => {
      answer();
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(close.mock.calls).toEqual([[notice]]);
    expect(heard.slice(1)).toEqual([["error", S.chat.notArrived]]);
    expect(composer().value).toBe(MESSAGE);
  });
});

describe("the page left while a message waits", () => {
  it.each([
    ["typed", {}],
    ["composed by an AI surface", { aiPrefill: true as const, text: MESSAGE }],
  ])("says a message %s was not sent and that New chat holds it", async (_, draft) => {
    const world = draftWorld({ chatDefaults: lateDefaults().chatDefaults });
    saveDraft(DRAFT_KEY, { agentId: AGENT_ID, text: MESSAGE, ...draft });
    const router = await mountDraft();
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    await click(button(S.chat.send));
    await act(() => router.navigate("/chat/another"));
    await settle();

    expect(world.creates()).toEqual([]);
    expect(toasts()).toEqual([S.chat.notSentInNewChat]);
    expect(loadDraft(DRAFT_KEY).text).toBe(MESSAGE);
  });

  it("points to the drafts in the sidebar once New chat parked it", async () => {
    draftWorld({ chatDefaults: lateDefaults().chatDefaults });
    const router = await typed({ agentId: AGENT_ID });
    await click(button(S.chat.send));
    parkActiveDraft(USER, PROJECT_ID);
    await act(() => router.navigate("/chat/another"));
    await settle();
    expect(toasts()).toEqual([S.chat.notSentInDrafts]);
  });
});

it("sends a first message whose file the server has lost, once it is uploaded again", async () => {
  let staged = 0;
  const world = draftWorld({
    extra: ({ path }) =>
      path === "/api/me/uploads" ? json({ uploadId: `up-${++staged}` }, 201) : undefined,
  });
  routeXhrToFetch();
  const router = await typed();
  await pickFile(
    document.querySelector<HTMLInputElement>('input[type="file"]:not([accept])')!,
    new File(["notes"], "notes.txt", { type: "text/plain" }),
  );
  await waitFor(() => staged === 1);
  world.refuseNext("task", { status: 400, code: "upload_missing" });
  await click(button(S.chat.send));
  await waitFor(() => whereIs(router) === "/chat/session-1", 40);
  const named = world
    .tasks()
    .map((r) => (r.body as { input: { uploadId?: string }[] }).input.at(-1)?.uploadId);
  expect(named).toEqual(["up-1", "up-2"]);
  expect(world.creates()).toHaveLength(1);
  expect(toasts()).toEqual([]);
});

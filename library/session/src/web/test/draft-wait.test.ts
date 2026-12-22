// @vitest-environment jsdom
/**
 * What is written while a first message is on its way (chat/body/draft-view.tsx, chat/sent-draft.ts).
 *
 * - Given text written after a message was sent and before it was accepted, only the message leaves:
 *   the rest is in the new Session's composer.
 * - Given the page left while a message is on its way, the message leaves the draft it was written
 *   in, or the draft that one was parked as, and what was written after it stays there.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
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
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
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
/** The text each first task carried. */
const sentTexts = (world: DraftWorld) =>
  world.tasks().map((r) => (r.body as { input: { text?: string }[] }).input[0]?.text);

/** The draft page with the message typed and its Send live. */
async function typed() {
  const router = await mountDraft();
  await waitFor(() => composer() !== null);
  await type(composer(), MESSAGE);
  await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
  return router;
}

afterEach(async () => {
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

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
 * - Given a Project that asks, the create names its approval mode, whether the message was sent
 *   before the defaults arrived or after.
 * - Given such a waiting message, editing it or opening the folder picker takes the send back:
 *   nothing goes out by itself.
 * - Given a first read that fails, they are read again and the waiting message goes out with them.
 * - Given every read failing, nothing is created, the text stays, and the page says so with a way
 *   to try again; the message sent after that starts in the Project's Workspace.
 * - Given the page left before they arrived, the next visit still starts in the Project's
 *   Workspace.
 * - Given defaults still on their way, the Agent's Skills are not read for the Workspace that is
 *   about to be replaced, only for the Project's; given defaults that cannot be read, the Agent's
 *   Skills are offered all the same.
 * - Given a Skill selected and another Workspace picked, the Skills are read again for it, and the
 *   selected one, which is there too, goes out with the message.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { toastStore } from "@prismshadow/penguin-ui";
import type { ChatDefaultsDto } from "@prismshadow/penguin-server/api";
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

/** Each read of the Agent's Skills so far: the Workspace it named. */
const skillReads = (world: DraftWorld) =>
  world.fetch.requests
    .filter((r) => r.path.endsWith(`/agents/${AGENT_ID}/skills`))
    .map((r) => r.query.get("workspace"));

/** Defaults that arrive when the test says so. */
function late() {
  let arrive: () => void = () => {};
  const defaults = new Promise<ChatDefaultsDto>((resolve) => {
    arrive = () => resolve(DEFAULTS);
  });
  return { defaults, arrive };
}

/** The draft page as a returning person finds it: its Agent known at once, its text in the box. */
async function draftReady(more: { workspace?: string; skills?: string[] } = {}) {
  saveDraft(DRAFT_KEY, { agentId: AGENT_ID, text: TEXT, ...more });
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
    "asks for the Project's approval mode when sent %s they arrive",
    async (sent) => {
      const { defaults, arrive } = late();
      const world = draftWorld({ chatDefaults: () => defaults });
      const router = await draftReady();
      if (sent === "after") await run(arrive);
      await click(button(S.chat.send));
      if (sent === "before") await run(arrive);
      await waitFor(() => whereIs(router) === "/chat/session-1", 40);
      expect(world.creates().map((r) => r.body)).toEqual([
        expect.objectContaining({ approvalMode: "always-ask" }),
      ]);
    },
  );

  it("sends nothing by itself once the folder picker was opened", async () => {
    const { defaults, arrive } = late();
    const world = draftWorld({ chatDefaults: () => defaults });
    await draftReady();
    await click(button(S.chat.send));
    await click(button(S.chat.workspace));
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

  it("reads the Agent's Skills for the Project's Workspace, never for the one it replaces", async () => {
    const { defaults, arrive } = late();
    const world = draftWorld({ chatDefaults: () => defaults });
    await draftReady();
    await settle();
    expect(skillReads(world)).toEqual([]);

    await run(arrive);
    await waitFor(() => skillReads(world).length > 0, 40);
    await settle();
    expect(skillReads(world)).toEqual(["/srv/default"]);
  });

  it("offers the Agent's Skills while the defaults cannot be read", async () => {
    const world = draftWorld({ chatDefaults: () => apiError(503, "server_unavailable") });
    fakeClock();
    await draftReady();
    await pass(12_000);
    expect(skillReads(world)).toHaveLength(1);
  });

  it("keeps a selected Skill when another Workspace is picked that has it too", async () => {
    const world = draftWorld({ skills: ["pdf"] });
    const router = await draftReady({ workspace: "/srv/a", skills: ["pdf"] });
    await settle();
    await run(() => void router.navigate("/chat/new", { state: { workspace: "/srv/b" } }));
    await settle();
    expect(new Set(skillReads(world))).toEqual(new Set(["/srv/a", "/srv/b"]));

    await click(button(S.chat.send));
    await waitFor(() => world.tasks().length > 0, 40);
    expect(JSON.stringify(world.tasks()[0]!.body)).toContain("skills: pdf");
  });
});

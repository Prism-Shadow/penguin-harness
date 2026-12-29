// @vitest-environment jsdom
/**
 * A new conversation waits for its Project's new-chat defaults (chat/body/draft-view.tsx,
 * chat/draft-permission.ts): the approval mode and the Workspace a message starts with are read
 * from them, so a message sent before they are known, or after a read that failed, never goes out
 * as if there were none.
 *
 * - Given a draft that knows its Agent and defaults still on their way, a message sent creates
 *   nothing; when they arrive, one Session is created in the Project's Workspace, its approval mode
 *   left to the server, which starts it in the Project's.
 * - Given such a waiting message, editing it or opening the picker of the folder or the Agent takes
 *   the send back: nothing goes out by itself.
 * - Given a first read that fails, they are read again and the waiting message goes out with them.
 * - Given every read failing, nothing is created, the text stays, and the page says so with a way
 *   to try again. Trying again takes the notice back and puts the keyboard in the text box, and
 *   the message sent after that goes out.
 * - Given defaults on their way, the permission button says its level is not known yet and cannot be
 *   opened.
 * - Given the page left before they arrived, the next visit still starts in the Project's
 *   Workspace.
 * - Given defaults that arrived once, the next visit's chips name the same Agent and Workspace from
 *   the first frame, before they are read again; nothing is sent until they are.
 * - Given a machine whose copy of the Project holds an older approval mode, the create names the
 *   Project's own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { toast } from "@prismshadow/penguin-kit";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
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
  MACHINE,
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
/** What the Project's owner set for new conversations. */
const DEFAULTS: ChatDefaultsDto = {
  approvalMode: "always-ask",
  workspace: "/srv/default",
  sandbox: { mode: "danger-full-access", network: "open", defaultApprovalMode: "allow-all" },
};

const composer = () => document.querySelector("textarea")!;
const permission = () =>
  document.querySelector<HTMLButtonElement>(`button[aria-label^="${S.chat.permission.label}:"]`)!;
let toasts: ReturnType<typeof hearToasts>;
const errorToasts = () => toasts.filter(([kind]) => kind === "error");
/** Each create so far: the server it reached, the approval mode and the Workspace it named. */
const creates = (world: DraftWorld) =>
  world.creates().map((r) => {
    const body = r.body as { approvalMode?: string; workspace?: string };
    return [r.machine, body.approvalMode, body.workspace];
  });
const defaultsReads = (world: DraftWorld) =>
  world.fetch.requests.filter((r) => r.path.endsWith("/chat-defaults")).length;

/** The draft page as a returning person finds it, its Agent known at once, with text typed. */
async function draftReady(draft: Parameters<typeof saveDraft>[1] = {}) {
  saveDraft(DRAFT_KEY, { agentId: AGENT_ID, ...draft });
  const router = await mountDraft();
  await waitFor(() => composer() !== null);
  await type(composer(), "Look at the build");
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

beforeEach(() => (toasts = hearToasts()));
afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a new conversation and its Project's defaults", () => {
  it("holds the message until they are known, then starts with them", async () => {
    let answer: (defaults: ChatDefaultsDto) => void = () => {};
    const late = new Promise<ChatDefaultsDto>((resolve) => {
      answer = resolve;
    });
    const world = draftWorld({ chatDefaults: () => late });
    const router = await draftReady();

    await click(button(S.chat.send));
    await settle();
    expect(creates(world)).toEqual([]);
    expect(whereIs(router)).toBe("/chat/new");

    await run(() => answer(DEFAULTS));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([[null, undefined, "/srv/default"]]);
  });

  it.each<[string, () => Promise<unknown>, string]>([
    [
      "the folder picker was opened",
      () =>
        click(document.querySelector<HTMLElement>(`button[aria-label$=", ${S.chat.workspace}"]`)!),
      "Look at the build",
    ],
    [
      "the Agent picker was opened",
      () =>
        click(
          [...document.querySelectorAll<HTMLElement>('button[aria-haspopup="dialog"]')].find(
            (b) => b.getAttribute("aria-label") === S.chat.agentPillName("Helper"),
          )!,
        ),
      "Look at the build",
    ],
    ["it was edited", () => type(composer(), "Look at the build, then"), "Look at the build, then"],
  ])("sends nothing by itself once %s", async (_, change, text) => {
    let answer: (defaults: ChatDefaultsDto) => void = () => {};
    const late = new Promise<ChatDefaultsDto>((resolve) => {
      answer = resolve;
    });
    const world = draftWorld({ chatDefaults: () => late });
    await draftReady();
    await click(button(S.chat.send));
    await waitFor(() => hasButton(S.chat.sendWaiting));
    await change();
    await waitFor(() => !hasButton(S.chat.sendWaiting));

    await run(() => answer(DEFAULTS));
    await settle();
    expect(creates(world)).toEqual([]);
    expect(composer().value).toBe(text);
    expect(errorToasts()).toEqual([]);
  });

  it("reads them again when the read fails, and the message goes out with them", async () => {
    let failures = 1;
    const world = draftWorld({
      chatDefaults: () => (failures-- > 0 ? apiError(503, "server_unavailable") : DEFAULTS),
    });
    fakeClock();
    saveDraft(DRAFT_KEY, { agentId: AGENT_ID, text: "Look at the build" });
    const router = await mountDraft();
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    await click(button(S.chat.send));
    await pass(1);
    expect(creates(world)).toEqual([]);

    await pass(2_000);
    expect(whereIs(router)).toBe("/chat/session-1");
    expect(creates(world)).toEqual([[null, undefined, "/srv/default"]]);
    expect(errorToasts()).toEqual([]);
  });

  it("creates nothing while they cannot be read, says so, and reads them again when asked", async () => {
    let down = true;
    const world = draftWorld({
      chatDefaults: () => (down ? apiError(503, "server_unavailable") : DEFAULTS),
    });
    fakeClock();
    saveDraft(DRAFT_KEY, { agentId: AGENT_ID, text: "Look at the build" });
    const router = await mountDraft();
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    await click(button(S.chat.send));
    await pass(12_000);
    expect(creates(world)).toEqual([]);
    expect(whereIs(router)).toBe("/chat/new");
    expect(composer().value).toBe("Look at the build");
    expect(errorToasts().map(([, text]) => text)).toEqual([S.chat.sendDefaultsNotRead]);
    expect(document.body.textContent).toContain(S.chat.start.defaultsNotRead);

    down = false;
    const close = vi.spyOn(toast, "close");
    const before = defaultsReads(world);
    await click(button(S.common.retry));
    expect(document.activeElement).toBe(composer());
    expect(close.mock.calls).toEqual([[vi.mocked(toast.error).mock.results[0]!.value]]);
    await pass(1);
    expect(defaultsReads(world)).toBe(before + 1);
    expect(document.body.textContent).not.toContain(S.chat.start.defaultsNotRead);
    await click(button(S.chat.send));
    await pass(1_000);
    expect(whereIs(router)).toBe("/chat/session-1");
    expect(creates(world)).toEqual([[null, undefined, "/srv/default"]]);
  });

  it("shows the permission as not known yet, never as a level, until they arrive", async () => {
    let answer: (defaults: ChatDefaultsDto) => void = () => {};
    const late = new Promise<ChatDefaultsDto>((resolve) => {
      answer = resolve;
    });
    draftWorld({ chatDefaults: () => late });
    await draftReady();
    expect(permission().getAttribute("aria-label")).toBe(
      `${S.chat.permission.label}: ${S.chat.permission.reading}`,
    );
    expect(permission().getAttribute("aria-busy")).toBe("true");
    await click(permission());
    expect(document.querySelector('[role="menu"]')).toBeNull();

    await run(() => answer(DEFAULTS));
    await waitFor(() => permission().getAttribute("aria-busy") === null);
    expect(permission().getAttribute("aria-description")).toContain(
      S.chat.approvalModeNames["always-ask"],
    );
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
    await waitFor(() => composer() !== null);
    await type(composer(), "Look at the build");
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([[null, undefined, "/srv/default"]]);
  });

  it("draws the next visit's chips from the last ones, and still sends nothing before its own", async () => {
    let answers = true;
    const world = draftWorld({
      chatDefaults: () => (answers ? DEFAULTS : new Promise<ChatDefaultsDto>(() => {})),
    });
    /** The Agent's, the Workspace's and the machine's words, not the permission's behind them. */
    const chips = () =>
      Array.from(
        document.querySelectorAll("[data-leave], [data-shorten]"),
        (chip) => chip.textContent,
      ).slice(0, 4);
    await mountDraft();
    await waitFor(() => chips().some((chip) => chip === "default"));
    const known = chips();
    await unmountAll();
    localStorage.clear();

    answers = false;
    await mountDraft();
    await waitFor(() => composer() !== null);
    expect(chips()).toEqual(known);
    await type(composer(), "Look at the build");
    await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
    await click(button(S.chat.send));
    await settle();
    expect(creates(world)).toEqual([]);
  });

  it("names the Project's own mode over an older one in a machine's copy", async () => {
    const world = draftWorld({
      chatDefaults: (machine) =>
        machine === null ? DEFAULTS : { ...DEFAULTS, approvalMode: "allow-all" },
    });
    const router = await draftReady({ workspace: "/srv/app", machineId: MACHINE });
    await waitFor(() => permission().getAttribute("aria-disabled") !== "true");
    await click(button(S.chat.send));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([[MACHINE, "always-ask", "/srv/app"]]);
  });
});

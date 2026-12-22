// @vitest-environment jsdom
/**
 * A new Session is never looser than the permission button was when its message was sent, unless
 * the person picked that level on the page (features/chat/draft-permission.ts). A home page can
 * stay open for hours while someone else changes the Project's approval mode or the server's
 * Sandbox defaults.
 *
 * - Given an approval mode nobody picked, the create on this server names none and says which one
 *   the button showed: the server starts the Session no looser (session-approval-pin.test.ts).
 * - On a machine, whose copy of the Project's mode may be older, the create names the Project's as
 *   it is now, or the one the button showed when that is stricter.
 * - Given a level the person picked, the create names it and holds only the other half to what was
 *   shown.
 * - Given the create on its way, the permission can no longer be picked: it would be lost.
 * - Given a message that waited, what the button showed when it was sent counts, not what it shows
 *   by the time it goes.
 * - Given the person back on the page, the button shows the Project's mode as it is now.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStore } from "@prismshadow/penguin-ui";
import type {
  ChatDefaultsDto,
  SessionCreateRequest,
  SessionSandbox,
} from "@prismshadow/penguin-server/api";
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
import {
  AGENT_ID,
  MACHINE,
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

type Mode = "allow-all" | "read-only" | "always-ask" | "deny-all";

const DRAFT_KEY = draftKey(ADMIN_ME.user.userId, PROJECT_ID);
const OPEN: SessionSandbox = { mode: "danger-full-access", network: "open" };
const pinned = (mode: Mode, sandbox = OPEN): ChatDefaultsDto => ({ approvalMode: mode, sandbox });

const send = () => button(S.chat.send);
const composer = () => document.querySelector("textarea")!;
const permission = () =>
  document.querySelector<HTMLButtonElement>(`button[aria-label^="${S.chat.permission.label}:"]`)!;
/** Whether the permission button names `mode` as what the Session would start with. */
const shows = (mode: Mode) =>
  (permission()?.getAttribute("aria-description") ?? "").includes(S.chat.approvalModeNames[mode]!);
/** Each create so far: the server it reached, and the permission it named. */
const creates = (world: DraftWorld) =>
  world.creates().map((r) => {
    const { approvalMode, sandbox, noLooserThan } = r.body as SessionCreateRequest;
    return { machine: r.machine, approvalMode, sandbox, noLooserThan };
  });
/** What a create says the button showed. */
const shown = (approvalMode?: Mode, sandbox: Partial<SessionSandbox> = OPEN) => ({
  ...(approvalMode === undefined ? {} : { approvalMode }),
  sandbox,
});

/** The draft page with a message typed, once its button shows `mode`. */
async function draftShowing(mode: Mode, machine: string | null, draft = {}) {
  saveDraft(DRAFT_KEY, {
    agentId: AGENT_ID,
    ...(machine === null ? {} : { workspace: "/srv/app", machineId: machine }),
    ...draft,
  });
  const router = await mountDraft();
  await waitFor(() => composer() !== null);
  await type(composer(), "Look at the build");
  await waitFor(() => shows(mode) && hasButton(S.chat.send) && !send().disabled, 40);
  return router;
}

/**
 * The person comes back to the page. It asks again a quarter of a second later, one time for a
 * burst of returns (state/machines-return.ts): the test's clock passes over that.
 */
async function comeBack() {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1_000);
  });
}

beforeEach(() => {
  toastStore.setState({ items: [] });
  // It also keeps going by itself, for the helpers that settle on it.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe("a new Session's permission, on a page left open", () => {
  it.each<[string, string | null, Mode, Mode, Mode | undefined]>([
    [
      "names none for this server when it is stricter by now",
      null,
      "allow-all",
      "always-ask",
      undefined,
    ],
    [
      "names none for this server when it is looser by now",
      null,
      "always-ask",
      "allow-all",
      undefined,
    ],
    ["names a stricter one for a machine", MACHINE, "allow-all", "always-ask", "always-ask"],
    ["holds a machine to the stricter one shown", MACHINE, "read-only", "allow-all", "read-only"],
  ])("%s, and says what the button showed", async (_, machine, before, after, named) => {
    let mode = before;
    const world = draftWorld({
      // The machine keeps the copy it got before the change.
      chatDefaults: (asked) => pinned(asked === null ? mode : before),
    });
    const router = await draftShowing(before, machine);
    mode = after;
    await click(send());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([
      { machine, approvalMode: named, sandbox: undefined, noLooserThan: shown(before) },
    ]);
  });

  it("names the level the person picked, and holds the rest to what was shown", async () => {
    const world = draftWorld({ chatDefaults: () => pinned("always-ask") });
    const router = await draftShowing("allow-all", null, {
      approvalMode: "allow-all",
      sandbox: { network: "none" },
    });
    await click(send());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([
      {
        machine: null,
        approvalMode: "allow-all",
        sandbox: { network: "none" },
        noLooserThan: { sandbox: { mode: "danger-full-access" } },
      },
    ]);
  });

  it("takes no pick while the create is on its way", async () => {
    const world = draftWorld({ chatDefaults: () => pinned("allow-all") });
    const router = await draftShowing("allow-all", null);
    const closed = () => permission().getAttribute("aria-disabled") === "true";
    expect(closed()).toBe(false);
    world.hold("create");
    await click(send());
    await waitFor(closed, 40);
    await run(() => world.release());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
  });

  it("holds a message that waited to what the button showed when it was sent", async () => {
    let mode: Mode = "always-ask";
    const world = draftWorld({ models: null, chatDefaults: () => pinned(mode) });
    const router = await draftShowing("always-ask", null);
    await click(send());
    mode = "allow-all";
    await comeBack();
    await waitFor(() => shows("allow-all"), 40);
    await run(() => world.giveModels(MODELS));
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world).map((c) => c.noLooserThan)).toEqual([shown("always-ask")]);
  });

  it("is shown as it is now once the person is back on the page", async () => {
    let mode: Mode = "allow-all";
    draftWorld({ chatDefaults: () => pinned(mode) });
    await draftShowing("allow-all", null);
    mode = "always-ask";
    await settle();
    expect(shows("allow-all")).toBe(true);
    await comeBack();
    await waitFor(() => shows("always-ask"), 40);
  });
});

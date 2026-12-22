// @vitest-environment jsdom
/**
 * A new Session is never looser than the permission button was when its message was sent, unless
 * the person picked that level on the page (features/chat/draft-permission.ts). A home page can
 * stay open for hours while someone else changes the Project's approval mode or the server's
 * Sandbox defaults.
 *
 * - Given an approval mode made stricter since the page read it, the create on this server names
 *   none, so the server applies the Project's; on a machine, whose copy may be older, it names it.
 * - Given one made looser since, the create names the one the button showed, here and on a machine.
 * - Given a Sandbox default made looser since, the create names the level the button showed.
 * - Given a level the person picked, the create names it, whatever the Project's is by now.
 * - Given a message that waited, what the button showed when it was sent counts, not what it shows
 *   by the time it goes.
 * - Given the person back on the page, the button shows the Project's mode as it is now.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStore } from "@prismshadow/penguin-ui";
import type { ChatDefaultsDto, SessionSandbox } from "@prismshadow/penguin-server/api";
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
    const { approvalMode, sandbox } = r.body as { approvalMode?: Mode; sandbox?: unknown };
    return [r.machine, approvalMode, sandbox];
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
    ["leaves a stricter mode to this server", null, "allow-all", "always-ask", undefined],
    ["names a stricter mode for a machine", MACHINE, "allow-all", "always-ask", "always-ask"],
    ["holds this server to the stricter mode shown", null, "always-ask", "allow-all", "always-ask"],
    ["holds a machine to the stricter mode shown", MACHINE, "read-only", "allow-all", "read-only"],
  ])("%s", async (_, machine, before, after, named) => {
    let mode = before;
    const world = draftWorld({
      // The machine keeps the copy it got before the change.
      chatDefaults: (asked) => pinned(asked === null ? mode : before),
    });
    const router = await draftShowing(before, machine);
    mode = after;
    await click(send());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([[machine, named, undefined]]);
  });

  it("names the Sandbox level shown when the default is looser by now", async () => {
    let sandbox: SessionSandbox = { mode: "workspace-write", network: "none" };
    const world = draftWorld({ chatDefaults: () => pinned("always-ask", sandbox) });
    const router = await draftShowing("always-ask", null);
    sandbox = { mode: "read-only", network: "open" };
    await click(send());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([[null, undefined, { network: "none" }]]);
  });

  it("names the level the person picked, though the Project asks for more", async () => {
    let mode: Mode = "allow-all";
    const world = draftWorld({ chatDefaults: () => pinned(mode) });
    const router = await draftShowing("allow-all", null, { approvalMode: "allow-all" });
    mode = "always-ask";
    await click(send());
    await waitFor(() => whereIs(router) === "/chat/session-1", 40);
    expect(creates(world)).toEqual([[null, "allow-all", undefined]]);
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
    expect(creates(world)).toEqual([[null, "always-ask", undefined]]);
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

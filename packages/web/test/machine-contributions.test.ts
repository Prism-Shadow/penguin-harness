// @vitest-environment jsdom
/**
 * The chat page's conversation views, as the modules contribute them (conversation-views.ts, fed
 * by ChatModule.setup from the composerNotices, sessionCovers and offlineHistory slots):
 *
 * - With no machines module in the app, nothing is contributed and the page renders clean: the
 *   conversation's reads are not held, no cover stands over the composer, nothing says a
 *   machine's standing, no offline view stands in for the transcript, and no notice stands above
 *   the composer.
 * - With the machines module's contributions held (as the module tree holds them once it boots),
 *   the surfaces read the machines: a conversation on a machine the account reads as away holds,
 *   its composer carries the machine's state on a cover, the standing names the machine with its
 *   own retry row — and the restart notice stands above the composer while the machine needs
 *   one, saying nothing for a conversation on this server.
 */
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MachineInfo, MachinesResponse } from "@prismshadow/penguin-server/api";
import { machineConversationViews } from "@prismshadow/penguin-library-machine/web";
import { useListedAwayCover } from "@prismshadow/penguin-library-machine/web/machine-cover";
import { MachineRestartNotice } from "@prismshadow/penguin-library-machine/web/machine-restart-notice";
import {
  composerNotices,
  conversationViews,
  setComposerNotices,
  setConversationViews,
  setSessionCovers,
  useSessionCover,
} from "@prismshadow/penguin-library-session/web/chat/conversation-views";
import type { ChatOfflineRead } from "@prismshadow/penguin-web-plugin";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { publishFleet, clearFleet } from "./helpers/machines";
import { S } from "../src/lib/strings";
import { mount, settle, unmountAll } from "./helpers/dom";

const MACHINE = "m1";
const since = "2026-10-19T23:16:00.000Z";
/** One stable empty transcript across renders: the offline view's copy identity, not a new `[]`. */
const NO_ITEMS: readonly ChatItem[] = [];

/** The Project's machine list: `box`, out of reach unless the test says otherwise. */
function machineList(state: "away" | "connected" | "restart"): MachinesResponse {
  const machine = {
    id: "ssh:box",
    alias: "box",
    machineId: MACHINE,
    installed: { version: "0.2.16", at: "2026-10-15T00:00:00.000Z" },
    member: true,
    local: false,
    connection: state === "away" ? null : { pid: 1 },
    ...(state === "away"
      ? {
          reconnect: {
            since,
            attempts: 1,
            maxAttempts: 5,
            nextAt: null,
            lastError: null,
            diagnosis: null,
          },
        }
      : {}),
    ...(state === "restart" ? { socket: { state: "unanswered", since } } : {}),
    keepConnected: true,
    api: null,
    root: "~/.penguin/data",
    status: null,
  } as unknown as MachineInfo;
  return {
    machines: [machine],
    imageVersion: "0.2.16",
    job: null,
    jobs: [],
  } as unknown as MachinesResponse;
}

/** The account as the machines module would publish it: the list in the state the test sets. */
function setAccount(state: "away" | "connected" | "restart" | "none"): void {
  publishFleet(state === "none" ? null : machineList(state), state !== "none");
}

/**
 * The conversation's surfaces, wired as the chat page wires them (conversation-views.ts): every
 * contributed hook called unconditionally, the cover read beside them.
 */
function Probe({ sessionId, machineId }: { sessionId: string; machineId: string | null }) {
  const views = conversationViews();
  // The machine a deep link was routed to, before the sidebar knows the Session: what makes the
  // hold (and the views under it) stand for a conversation the machines list alone cannot place.
  const hold = views.useHold("p", "u", sessionId, machineId);
  const standing = views.useStanding("p", machineId);
  // The read as the page reports it while it waits for its machine (its copy is the page's).
  const read: ChatOfflineRead = {
    sessionId,
    machineId,
    held: hold,
    loading: false,
    failed: false,
    failureCause: null,
    waitingReason: null,
    retry: () => {},
    reconnect: () => {},
  };
  const offline = views.useOfflineView("p", "u", sessionId, read, NO_ITEMS, null);
  const cover = useSessionCover("p", machineId);
  return h(
    MemoryRouter,
    null,
    h("p", { "data-testid": "hold" }, hold ? "held" : "live"),
    h("p", { "data-testid": "offline" }, offline === null ? "—" : offline.alias),
    h("p", { "data-testid": "standing" }, standing === null ? "—" : standing.headline),
    h("div", { "data-testid": "retry" }, standing?.retry ?? null),
    h("div", { "data-testid": "cover" }, cover?.(false) ?? null),
  );
}

const slot = (container: HTMLElement, name: string) =>
  container.querySelector(`[data-testid="${name}"]`)!.textContent;

/** The restart notice above a conversation's composer, as main-chat-body mounts it. */
const notice = (machineId: string | null) =>
  h(
    MemoryRouter,
    null,
    h("div", { "data-testid": "notice" }, h(MachineRestartNotice, { machineId, projectId: "p" })),
  );

afterEach(async () => {
  await unmountAll();
  clearFleet();
});

describe("with no machine module's contributions held", () => {
  beforeEach(() => {
    setComposerNotices([]);
    setSessionCovers([]);
    setConversationViews(null);
    setAccount("none");
  });

  it("the page renders clean: no hold, no offline view, no standing, no cover, no notices", async () => {
    const { container } = await mount(h(Probe, { sessionId: "remote", machineId: MACHINE }));
    await settle();
    expect(slot(container, "hold")).toBe("live");
    expect(slot(container, "offline")).toBe("—");
    expect(slot(container, "standing")).toBe("—");
    expect(slot(container, "retry")).toBe("");
    expect(slot(container, "cover")).toBe("");
    expect(composerNotices()).toEqual([]);
  });
});

describe("with the machines module's contributions held", () => {
  beforeEach(() => {
    setConversationViews(machineConversationViews);
    setComposerNotices([
      { id: "machines-restart", from: "machines", Notice: MachineRestartNotice },
    ]);
    setSessionCovers([{ from: "machines", cover: useListedAwayCover }]);
  });
  afterEach(() => {
    setComposerNotices([]);
    setSessionCovers([]);
    setConversationViews(null);
  });

  it("a conversation on a machine the account reads as away holds, its composer carries the machine's state, and the standing says it", async () => {
    setAccount("away");
    const { container } = await mount(h(Probe, { sessionId: "remote", machineId: MACHINE }));
    await settle();
    expect(slot(container, "hold")).toBe("held");
    expect(slot(container, "offline")).toBe("box");
    expect(slot(container, "cover")).toContain(S.chat.machineCover.reconnecting("box"));
    expect(slot(container, "standing")).toBe(S.chat.machineAway.reconnecting("box"));
    expect(slot(container, "retry")).not.toBe("");
  });

  it("a conversation on a machine the account reads as connected stays uncovered", async () => {
    setAccount("connected");
    const { container } = await mount(h(Probe, { sessionId: "remote", machineId: MACHINE }));
    await settle();
    expect(slot(container, "hold")).toBe("live");
    expect(slot(container, "offline")).toBe("—");
    expect(slot(container, "standing")).toBe("—");
    expect(slot(container, "cover")).toBe("");
  });

  it("the restart notice stands above the composer while the machine needs one, and says nothing on this server", async () => {
    setAccount("restart");
    const words = S.chat.machineRestartNeeded;
    const { container, rerender } = await mount(notice(MACHINE));
    await settle();
    expect(container.querySelector('[data-testid="notice"]')!.textContent).toContain(
      words.body("box"),
    );
    expect(container.querySelector('[data-testid="notice"]')!.textContent).toContain(words.open);

    await rerender(notice(null));
    expect(container.querySelector('[data-testid="notice"]')!.textContent).toBe("");
  });
});

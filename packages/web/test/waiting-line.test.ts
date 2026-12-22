/** @vitest-environment jsdom */
/**
 * A conversation that waits for the person's approval: the line at the sidebar's foot, the folded
 * sidebar's hourglass, what a screen reader hears and the system notification, over the one fake
 * server.
 *
 * - Given others than the open one wait, the line names the one that waited longest and how many
 *   wait; the folded sidebar says the same in the name of its hourglass. A click opens that one, and
 *   the line goes on to the next, round to the first; with one left it says no number; with none it
 *   is gone.
 * - One the person archived while it worked counts like any other. Given only the open conversation
 *   waits, or a subagent's or one a program opened and nobody kept, there is no line.
 * - A screen reader hears of a conversation once, as it starts to wait: not again as others come and
 *   go, and not as the reader leaves the one that was open.
 * - Given the window is not in front and notifications are on, a conversation that starts to wait
 *   notifies once, without a sound; what waited when the window opened does not, nor anything
 *   while the window is in front or the switch is off.
 */
import { createElement as h } from "react";
import { act } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { ChatDrafts } from "@prismshadow/penguin-library-session/web/chat";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import { writeNotificationsEnabled } from "../src/lib/notification-pref";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { useSessions } from "../src/state/sessions";
import { ThemeProvider } from "../src/state/theme";
import { useCompletionNotifications } from "../src/state/use-completion-notifications";
import { sidebarDeps, type SidebarDeps } from "../src/web-app/sidebar/deps";
import { CollapsedRail } from "../src/web-app/sidebar/rail";
import { Sidebar } from "../src/web-app/sidebar/sidebar";
import { WaitingStatus } from "../src/web-app/sidebar/waiting-line";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp, whereIs } from "./helpers/agent-app";
import { click, unmountAll, waitFor } from "./helpers/dom";

const drafts: ChatDrafts = {
  newChatId: "new",
  useParked: () => [],
  removeParked: () => undefined,
  forgetSession: () => undefined,
  prepareNewChat: () => undefined,
  useNewChat: () => () => undefined,
};
const deps: SidebarDeps = {
  sections: [],
  modes: [],
  badges: [],
  useModes: () => [],
  useNotes: () => new Map(),
  drafts,
};
const Column = sidebarDeps.provide(deps, Sidebar);
const Rail = sidebarDeps.provide(deps, CollapsedRail);

/** `minute`: when it was last active, and so since when it waits. */
const session = (sessionId: string, minute: number, over: Partial<SessionInfo> = {}) =>
  ({
    sessionId,
    projectId: PROJECT_ID,
    agentId: AGENT_ID,
    title: `Chat ${sessionId}`,
    provider: "anthropic",
    modelId: "claude-sonnet-4",
    workspace: "/w",
    approvalMode: "always-ask",
    sandbox: { mode: "danger-full-access", network: "open" },
    createdAt: "2026-08-19T09:00:00.000Z",
    lastActiveAt: `2026-08-19T10:${String(minute).padStart(2, "0")}:00.000Z`,
    status: "running",
    pendingApprovalCount: 1,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    ...over,
  }) as SessionInfo;

const listed: SessionInfo[] = [];
let reload: () => Promise<unknown> | void = () => undefined;
function Shell() {
  reload = useSessions().reload;
  useCompletionNotifications();
  return null;
}

/** The server's list becomes `rows`, and the page hears of it. */
async function now(...rows: SessionInfo[]) {
  listed.splice(0, listed.length, ...rows);
  await act(async () => void (await reload()));
}

async function open(at: string, ...rows: SessionInfo[]) {
  listed.splice(0, listed.length, ...rows);
  agentServer(undefined, { sessions: listed });
  const page = h(
    ThemeProvider,
    null,
    h(
      CompanyProvider,
      null,
      h(Shell),
      h(WaitingStatus),
      h(SidebarProvider, null, h("aside", { "aria-label": "Sidebar" }, h(Column))),
      h(SidebarProvider, null, h("aside", { "aria-label": "Rail" }, h(Rail))),
    ),
  );
  return mountAgentApp(page, { route: "/chat/:sessionId", at: `/chat/${at}` });
}

const lines = () =>
  ["Sidebar", "Rail"].map((name) =>
    document.querySelector<HTMLElement>(`aside[aria-label="${name}"] [data-slot="waiting-line"]`),
  );
const words = () => lines().map((line) => line?.getAttribute("aria-label") ?? null);
const waiting = (id: string, count: number) => en.nav.waiting(`Chat ${id}`, count);
const said = () => document.querySelector('span[role="status"].sr-only')!.textContent;

const shown: Array<{ title: string; options: NotificationOptions }> = [];
class FakeNotification {
  static permission = "granted";
  constructor(title: string, options: NotificationOptions) {
    shown.push({ title, options });
  }
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
beforeEach(() => {
  shown.length = 0;
  vi.stubGlobal("Notification", FakeNotification);
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  writeNotificationsEnabled(true);
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("names the conversation that waited longest, opens it, and goes on to the next", async () => {
  const router = await open("c", session("a", 5), session("b", 1), session("c", 0));
  await waitFor(() => lines()[0] !== null);
  expect(words()).toEqual([waiting("b", 2), waiting("b", 2)]);
  expect(lines()[0]!.textContent).toContain("Chat b");

  await click(lines()[0]!);
  expect(whereIs(router)).toBe("/chat/b");
  // Nobody has answered yet: the next one, though the one just left has waited longer.
  expect(words()).toEqual([waiting("a", 2), waiting("a", 2)]);
  await click(lines()[1]!);
  expect(whereIs(router)).toBe("/chat/a");
  expect(words()).toEqual([waiting("c", 2), waiting("c", 2)]);

  await click(lines()[1]!);
  expect(whereIs(router)).toBe("/chat/c");
  await now(session("a", 5), session("b", 9, { pendingApprovalCount: 0 }), session("c", 0));
  expect(words()).toEqual([waiting("a", 1), waiting("a", 1)]);
  expect(lines()[0]!.textContent).not.toMatch(/\d/);

  await now(session("a", 9, { pendingApprovalCount: 0 }), session("c", 0));
  expect(lines()).toEqual([null, null]);
});

it("leaves out the open conversation, a subagent's and a program's", async () => {
  await open("a", session("a", 1));
  await now(
    session("a", 1),
    session("b", 2, { archived: true, source: "schedule" }),
    session("c", 3, { source: "subagent" }),
  );
  expect(lines()).toEqual([null, null]);
  expect(said()).toBe("");
});

it("counts one the person archived while it worked", async () => {
  await open("a", session("a", 1));
  await now(session("a", 1), session("b", 2, { archived: true, source: "user" }));
  expect(words()).toEqual([waiting("b", 1), waiting("b", 1)]);
  expect(said()).toBe(waiting("b", 1));
});

it("tells a screen reader once of each conversation that starts to wait", async () => {
  await open("a", session("a", 1), session("b", 2, { pendingApprovalCount: 0 }));
  const heard: Array<string | null> = [];
  const region = document.querySelector('span[role="status"].sr-only')!;
  const watch = new MutationObserver(() => heard.push(region.textContent));
  watch.observe(region, { childList: true, characterData: true, subtree: true });

  await now(session("a", 1), session("b", 2));
  await now(session("a", 1), session("b", 2, { pendingApprovalCount: 3 }));
  await now(session("a", 1), session("b", 2), session("d", 4, { pendingApprovalCount: 0 }));
  expect(heard).toEqual([waiting("b", 1)]);

  // Leaving the open one, which waits as well, says nothing new.
  await click(lines()[0]!);
  expect(words()[0]).toBe(waiting("a", 1));
  expect(heard).toEqual([waiting("b", 1)]);
  watch.disconnect();
});

it("notifies once, silently, when one starts to wait behind another window", async () => {
  await open("a", session("a", 1), session("b", 2, { pendingApprovalCount: 0 }));
  await waitFor(() => lines().length > 0);
  expect(shown).toEqual([]);

  await now(session("a", 1), session("b", 2));
  await now(session("a", 1), session("b", 2, { pendingApprovalCount: 2 }));
  expect(shown.map((n) => [n.title, n.options.silent])).toEqual([
    [en.notify.waiting("Chat b"), true],
  ]);
});

it("stays quiet in the window in front, and with the switch off", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  await open("a", session("b", 2, { pendingApprovalCount: 0 }));
  await now(session("b", 2));
  focus.mockReturnValue(false);
  writeNotificationsEnabled(false);
  await now(session("b", 2), session("d", 3));
  // What happened in either is over: turning the switch on brings none of it back.
  await act(async () => writeNotificationsEnabled(true));
  expect(shown).toEqual([]);
});

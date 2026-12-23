/** @vitest-environment jsdom */
/**
 * The tabs a conversation's side panel kept, when the window loads again (page-workspace.tsx,
 * dock-scope.tsx): the store holds them and the conversation is on screen, with no page open yet.
 *
 * - Given an app's tab in front, the app starts beside the conversation without a step in the
 *   history, and the other tabs stay behind it; an app behind another tab does not start until
 *   its tab is chosen.
 * - Given the App Center's tab in front, it opens there and the address stays the conversation's.
 * - Given a page in front of each panel, both come back where they were: two apps one after the
 *   other, or an app and the App Center.
 * - Given another conversation is gone to and left again, both panels' pages are back with their own
 *   conversation, and at no moment beside the other one. The same between two pages of one
 *   conversation, each with panels of its own.
 * - Given a dock the person had put away, nothing opens until they open it.
 * - Given an app the App Center no longer lists, its tab stays, under its name, and says so.
 * - Given tabs of another Project, nothing opens.
 * - Given the conversation is deleted, here or anywhere else, what its panel showed is forgotten.
 * - Given the page in the panel has the focus, the panel is the conversation's all the same: its
 *   terminals and its folder are known before anyone clicks into the conversation.
 */
import { createElement as h } from "react";
import { Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ServerEvent, SessionInfo, WorkbenchInfo } from "@prismshadow/penguin-server/api";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import * as dock from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { DockScope } from "@prismshadow/penguin-library-session/web/dock/dock-scope";
import {
  dockSessionId,
  dockWorkspace,
  setDockConversation,
} from "@prismshadow/penguin-library-session/web/dock/dock-terminal";
import { useMainChatInputs } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-inputs";
import { useMainChatRouting } from "@prismshadow/penguin-library-session/web/chat/session/main-chat-routing";
import { WorkspaceWindows } from "./helpers/workspace-windows";
import { usePageWorkspace, type Workspace } from "../src/lib/page-workspace-context";
import { publishUserEvent } from "../src/lib/amsp/user-events";
import { PageSlot } from "../src/lib/page-slot";
import { dockPageKey, sessionAppPair } from "../src/lib/session-app-dock";
import { scopedChatId, type OpenPage } from "../src/lib/page-layout";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { useSessions } from "../src/state/sessions";
import { ThemeProvider } from "../src/state/theme";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";
import { AGENT_ID, PROJECT_ID, agentServer, mountAgentApp } from "./helpers/agent-app";
import { run, unmountAll } from "./helpers/dom";

const workbench = (id: string, title: string): WorkbenchInfo => ({
  id,
  name: id,
  version: "1.0.0",
  revision: "abcdef012345",
  uiRev: "0123456789ab",
  loadedAt: "2026-11-04T00:00:00Z",
  error: null,
  hints: [],
  tabs: [
    {
      id: `${id}.main`,
      key: "main",
      title,
      renderer: {
        iframe: {
          src: `/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/workbenches/${id}/ui/main.html`,
        },
      },
    },
  ],
  appCenter: { show: true },
});
const appPage = (id: string, title: string): OpenPage => ({
  id: `app:${AGENT_ID}/${id}`,
  kind: "window",
  title,
  path: `/apps?app=${AGENT_ID}/${id}`,
  catalogDock: true,
});
const board = workbench("board", "Board");
const boardPage = appPage("board", "Board");
const notes = workbench("notes", "Notes");
const notesPage = appPage("notes", "Notes");
const catalog: OpenPage = {
  id: "catalog",
  kind: "catalog",
  title: "App Center",
  path: "/apps",
  catalogDock: true,
};

let workspace: Workspace;
let sessions: ReturnType<typeof useSessions>;
/** Each page that was drawn beside a conversation, by the conversation's page. */
let pairs: Set<string>;
function Probe() {
  workspace = usePageWorkspace()!;
  const pair = sessionAppPair(workspace.layout);
  if (pair) pairs.add(`${pair.session.id} ${pair.app.id}`);
  sessions = useSessions();
  return null;
}
/** The App Center's page at its address, inside the workspace as the shell has it. */
const AppCenterRoute = () => (useLocation().pathname === "/apps" ? h(AppCenterPage) : null);
const beside = () => sessionAppPair(workspace.layout)?.app.id ?? null;
const running = (title = "Board") => document.querySelector(`iframe[title="${title}"]`) !== null;
const tabs = (position: "right" | "bottom" = "right") => dock.dockTabs(position).map(dock.tabKey);
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !ready(); i++)
    await run(() => new Promise((resolve) => setTimeout(resolve, 10)));
  expect(ready()).toBe(true);
}

/** The conversation's panel as it was left, its last page in front. */
let conversation = "";
function leftWith(pages: OpenPage[], projectId = PROJECT_ID) {
  for (const page of pages) {
    dock.openDockPage(dockPageKey(page.id), null);
    dock.keepDockPage(page, projectId);
  }
}
/** The conversation's page, as far as what it tells the docks. */
function Conversation() {
  useMainChatRouting(useMainChatInputs());
  return null;
}
/** Its pane, which keeps the page at its own address while another page has the window's. */
const ConversationPane = () =>
  h(PageSlot, {
    id: `chat:${conversation}`,
    children: h(
      Routes,
      { location: `/chat/${conversation}` },
      h(Route, { path: "/chat/:sessionId", element: h(CompanyProvider, null, h(Conversation)) }),
    ),
  });
async function load(workbenches = [board]) {
  setActiveStrings(en);
  agentServer(undefined, { workbenches, admin: true });
  return mountAgentApp(h("p"), {
    route: "/apps",
    at: `/chat/${conversation}`,
    pages: SYSTEM_APP_PAGES,
    layers: [
      h(
        ThemeProvider,
        null,
        h(WorkspaceWindows, null, h(DockScope), h(Probe), h(AppCenterRoute), h(ConversationPane)),
      ),
    ],
  });
}

let seq = 0;
beforeEach(() => {
  conversation = `kept-${seq++}`;
  pairs = new Set();
  dock.setDockScope(conversation);
  setDockConversation({ sessionId: null, workspace: null, machineId: null });
});
afterEach(unmountAll);

describe("a window that loads again on a conversation with tabs in its panel", () => {
  it("starts the app in front beside it, without a step in the history", async () => {
    leftWith([catalog, boardPage]);
    const router = await load();
    await until(running);
    expect(beside()).toBe(boardPage.id);
    expect(tabs()).toEqual([catalog, boardPage].map((page) => dockPageKey(page.id)));
    expect(new URLSearchParams(router.state.location.search).get("beside")).toBe(conversation);
    await run(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/chat");
  });

  it("opens the App Center in front, and an app behind it once its tab is chosen", async () => {
    leftWith([boardPage, catalog]);
    const router = await load();
    await until(() => beside() === catalog.id);
    expect(router.state.location.pathname).toBe(`/chat/${conversation}`);
    expect(running()).toBe(false);
    await run(() => {
      workspace.openBesideSession(conversation, boardPage);
    });
    await until(running);
    expect(beside()).toBe(boardPage.id);
    expect(workspace.layout.visible[0]).toBe(`chat:${conversation}`);
  });

  it.each([
    ["two apps", [boardPage, notesPage], ["Board", "Notes"]],
    ["an app and the App Center", [boardPage, catalog], ["Board"]],
    ["the App Center and an app", [catalog, notesPage], ["Notes"]],
  ])("brings back the page in front of each panel: %s", async (_, pages, titles) => {
    leftWith(pages);
    dock.moveTab(dockPageKey(pages[1]!.id), "bottom");
    const router = await load([board, notes]);
    const open = () => workspace.layout.pages.map((page) => page.id);
    await until(
      () => titles.every((title) => running(title)) && pages.every(({ id }) => open().includes(id)),
    );
    expect([tabs("right"), tabs("bottom")]).toEqual(pages.map(({ id }) => [dockPageKey(id)]));
    expect(pages.map(({ id }) => dock.isTabShown(dockPageKey(id)))).toEqual([true, true]);
    await run(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/chat");
  });

  it("has the pages of both panels back after another conversation, which gets none", async () => {
    leftWith([boardPage, catalog]);
    dock.moveTab(dockPageKey(catalog.id), "bottom");
    const router = await load();
    const here = () => [tabs("right"), tabs("bottom")];
    const both = [boardPage, catalog].map(({ id }) => [dockPageKey(id)]);
    await until(() => running() && workspace.layout.pages.some(({ id }) => id === catalog.id));
    expect(here()).toEqual(both);

    await run(() => router.navigate("/chat/other"));
    await until(() => workspace.layout.visible[0] === "chat:other");
    expect(here()).toEqual([[], []]);
    await run(() => router.navigate(`/chat/${conversation}`));
    await until(() => beside() !== null);
    expect(here()).toEqual(both);
    expect([...pairs].filter((pair) => pair.startsWith("chat:other"))).toEqual([]);
  });

  it("waits for its own page of the conversation, where that has two", async () => {
    const own = scopedChatId(PROJECT_ID, null, conversation);
    dock.setDockScope(conversation, own);
    leftWith([catalog]);
    dock.setDockScope(conversation);
    const router = await load();
    expect(beside()).toBe(null);
    await run(() => router.navigate(`/chat/${conversation}?project=${PROJECT_ID}&machine=`));
    await until(() => beside() === catalog.id);
    expect([...pairs]).toEqual([`${own} ${catalog.id}`]);
  });

  it("opens nothing while the dock is put away", async () => {
    leftWith([boardPage]);
    dock.toggleDock("right");
    await load();
    await run(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect([beside(), running()]).toEqual([null, false]);
    await run(() => dock.toggleDock("right"));
    await until(running);
  });

  it("says that an app is not there, in its tab", async () => {
    leftWith([notesPage]);
    await load();
    await until(() => document.body.textContent!.includes(en.appCenter.appGone));
    expect(workspace.layout.pages.find((page) => page.id === notesPage.id)?.title).toBe("Notes");
    expect(tabs()).toEqual([dockPageKey(notesPage.id)]);
  });

  it("opens nothing of another Project", async () => {
    leftWith([boardPage], "another-project");
    await load();
    await run(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect([beside(), running()]).toEqual([null, false]);
  });

  it("is forgotten with a deleted conversation", async () => {
    leftWith([boardPage]);
    const kept = () => localStorage.getItem("penguin.dock.layout")!.includes(conversation);
    await load();
    expect(kept()).toBe(true);
    await run(() =>
      publishUserEvent({
        type: "session_deleted",
        sessionId: conversation,
        projectId: PROJECT_ID,
      } as ServerEvent),
    );
    expect(kept()).toBe(false);
  });

  it("is the conversation's while the page in it has the focus", async () => {
    leftWith([boardPage]);
    await load();
    await until(running);
    expect(workspace.layout.focus).toBe(boardPage.id);
    // The list names the conversation once the page is in front already, as after a slow start.
    await run(() =>
      sessions.add({
        sessionId: conversation,
        projectId: PROJECT_ID,
        agentId: AGENT_ID,
        title: "Kept",
        workspace: "/work",
        status: "idle",
        lastActiveAt: "2026-11-04T00:00:00Z",
      } as SessionInfo),
    );
    expect(dockSessionId()).toBe(conversation);
    expect(dockWorkspace()).toEqual({ path: "/work", machineId: null });
  });
});

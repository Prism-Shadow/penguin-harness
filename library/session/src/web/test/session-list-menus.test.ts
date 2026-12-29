/**
 * The menus of what the sidebar lists (session-list/menus.tsx).
 *
 * - No menu gives two entries the same key, and every entry has one.
 * - A conversation offers only what the caller can do; Fork says why it is off.
 * - The merged temporary folder is no one directory: a new chat and a pin alone.
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S, menuGroups, type RowActionItem } from "@prismshadow/penguin-web/internal";
import { describe, expect, it } from "vitest";
import {
  agentMenu,
  conversationMenu,
  folderMenu,
} from "@prismshadow/penguin-library-session/web/session-list/menus";

const noop = () => undefined;
const session = (over: Partial<SessionInfo> = {}) =>
  ({ sessionId: "s1", status: "idle", hasTrace: true, ...over }) as SessionInfo;

type Run = Parameters<typeof conversationMenu>[1]["run"];
const everything: Run = {
  separate: noop,
  pin: noop,
  rename: noop,
  messaging: noop,
  fork: noop,
  copy: noop,
  archive: noop,
  delete: noop,
};
const conversation = (over: Partial<SessionInfo> = {}, more = {}) =>
  conversationMenu(session(over), { pinned: false, run: everything, onEntry: noop, ...more });

const folder = (over: Partial<Parameters<typeof folderMenu>[0]> = {}) =>
  folderMenu({
    pinned: false,
    target: { path: "/w", machineId: null },
    host: { newChat: noop },
    entries: [
      { id: "browse-files", label: () => "Browse", icon: "folderOpen", hotkey: "b", run: noop },
    ],
    onNewChat: noop,
    onTogglePin: noop,
    onRename: noop,
    onCopyPath: noop,
    onDelete: noop,
    ...over,
  });
const agent = () =>
  agentMenu({ pinned: false, onNewChat: noop, onTogglePin: noop, onSettings: noop });

const order = (items: RowActionItem[]) => menuGroups(items).map((group) => group.map((i) => i.id));
const find = (items: RowActionItem[], id: string) => items.find((item) => item.id === id)!;

describe("every menu", () => {
  it.each([
    ["conversation", conversation],
    ["folder", folder],
    ["Agent", agent],
  ])("gives each entry of the %s a key of its own", (_kind, menu) => {
    const keys = menu().map((item) => item.hotkey);
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("conversationMenu", () => {
  it("offers only what the caller can do", () => {
    const { separate: _none, ...run } = everything;
    expect(order(conversation({}, { run }))[0]).toEqual(["pin", "rename", "messaging"]);
  });

  it("forks a conversation at rest that has a reply, and says why it can't any other", () => {
    const why = (over: Partial<SessionInfo>) => find(conversation(over), "fork").disabled;
    expect(why({})).toBeUndefined();
    expect(why({ hasTrace: false })).toBe(S.chat.forkNoReply);
    expect(why({ status: "running" })).toBe(S.chat.statusRunning);
    expect(why({ status: "compacting" })).toBe(S.chat.statusCompacting);
  });
});

describe("folderMenu", () => {
  it("offers the merged temporary folder a new chat and a pin alone", () => {
    expect(order(folder({ target: null }))).toEqual([["new-chat"], ["pin"]]);
  });
});

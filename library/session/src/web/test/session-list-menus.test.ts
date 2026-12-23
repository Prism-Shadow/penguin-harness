/**
 * The menus of what the sidebar lists (session-list/menus.tsx): a conversation, a folder, an Agent.
 *
 * - One entry, one key: no menu gives two entries the same key, and every entry has one.
 * - A verb has the same key in every menu: new chat, pin, rename, copy, delete.
 * - A conversation offers only what the caller can do; a contributed entry takes the place of the
 *   built-in it stands for, or joins the ones that change the conversation.
 * - Fork is off, and says why, while the conversation runs and before it has a reply.
 * - The merged temporary folder is no one directory: a new chat and a pin alone.
 * - A parked draft can be discarded, with the key that deletes everywhere.
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { S, menuGroups, type RowActionItem } from "@prismshadow/penguin-web/internal";
import { describe, expect, it, vi } from "vitest";
import {
  agentMenu,
  conversationMenu,
  draftMenu,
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

  it("keeps a verb's key from one menu to the next", () => {
    expect(find(folder(), "pin").hotkey).toBe(find(conversation(), "pin").hotkey);
    expect(find(agent(), "pin").hotkey).toBe(find(conversation(), "pin").hotkey);
    expect(find(folder(), "rename").hotkey).toBe(find(conversation(), "rename").hotkey);
    expect(find(folder(), "delete").hotkey).toBe(find(conversation(), "delete").hotkey);
    expect(find(folder(), "copy-path").hotkey).toBe(find(conversation(), "copy").hotkey);
    expect(find(agent(), "new-chat").hotkey).toBe(find(folder(), "new-chat").hotkey);
  });
});

describe("conversationMenu", () => {
  it("offers only what the caller can do", () => {
    const { separate: _none, ...run } = everything;
    expect(order(conversation({}, { run }))[0]).toEqual(["pin", "rename", "messaging"]);
  });

  it("puts a contributed entry in the place of its built-in, and a new one with the changes", () => {
    const onEntry = vi.fn();
    const entries = ["messaging", "label"].map((id) => ({
      id,
      label: () => `contributed ${id}`,
      icon: "",
      Dialog: () => null,
    }));
    const items = conversation({}, { entries, onEntry });
    expect(order(items)[1]).toEqual(["pin", "rename", "messaging", "label"]);
    expect(find(items, "messaging").label).toBe("contributed messaging");
    find(items, "messaging").onSelect();
    expect(onEntry).toHaveBeenCalledWith("messaging");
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
  it("opens, changes, copies, and ends with the delete", () => {
    expect(order(folder())).toEqual([
      ["new-chat", "browse-files"],
      ["pin", "rename"],
      ["copy-path"],
      ["delete"],
    ]);
  });

  it("offers the merged temporary folder a new chat and a pin alone", () => {
    expect(order(folder({ target: null }))).toEqual([["new-chat"], ["pin"]]);
  });
});

describe("draftMenu", () => {
  it("discards the draft", () => {
    const onDelete = vi.fn();
    const [entry, ...rest] = draftMenu({ onDelete });
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ hotkey: find(folder(), "delete").hotkey, danger: true });
    entry!.onSelect();
    expect(onDelete).toHaveBeenCalledOnce();
  });
});

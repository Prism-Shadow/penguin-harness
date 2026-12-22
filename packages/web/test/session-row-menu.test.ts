/**
 * The entries of a menu on a thing (components/ui/session-row-menu.tsx, lib/menu-keys.ts), as a
 * Session's menu gives them.
 *
 * - Every action has a label, a glyph and a key of its own, and only delete is destructive.
 * - Pin flips its label and its icon (pin, pin-off) on a pinned row, and keeps its key.
 * - An action that can't be done now says why.
 * - The menu's groups come in one order whatever order the entries were given in, and what ends
 *   the thing is last.
 * - In English no action falls back to a Chinese label.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  CONTEXT_MENU_ACTIONS,
  sessionRowActions,
  sessionRowMenuItem,
  type RowActionItem,
} from "../src/components/ui/session-row-menu";
import { menuGroups } from "../src/lib/menu-keys";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

/** Every test that switches locale puts the default (zh) back. */
afterEach(() => setActiveStrings(zh));

const RESTING = { pinned: false };
const items = CONTEXT_MENU_ACTIONS.map((action) => sessionRowMenuItem(action, RESTING));

describe("sessionRowMenuItem", () => {
  it("gives every action a label, a glyph, a key, and only delete the destructive treatment", () => {
    for (const action of CONTEXT_MENU_ACTIONS) {
      const item = sessionRowMenuItem(action, RESTING);
      expect(item.label).toBeTruthy();
      expect(item.icon).toBeTruthy();
      expect(item.hotkey).toBeTruthy();
      expect(item.danger).toBe(action === "delete");
    }
  });

  it.each(["label", "icon", "hotkey"] as const)("gives no two actions the same %s", (field) => {
    expect(new Set(items.map((item) => item[field])).size).toBe(CONTEXT_MENU_ACTIONS.length);
  });

  it("flips pin's label and icon on a pinned row, and keeps its key", () => {
    const pin = sessionRowMenuItem("pin", RESTING);
    const unpin = sessionRowMenuItem("pin", { pinned: true });
    expect(unpin.label).not.toBe(pin.label);
    expect(unpin.icon).not.toBe(pin.icon);
    expect(unpin.hotkey).toBe(pin.hotkey);
  });

  it("turns fork off with its reason, and nothing else", () => {
    const off = CONTEXT_MENU_ACTIONS.filter(
      (action) =>
        sessionRowMenuItem(action, { pinned: false, forkBlocked: "Running" }).disabled !==
        undefined,
    );
    expect(off).toEqual(["fork"]);
    expect(sessionRowMenuItem("fork", RESTING).disabled).toBeUndefined();
  });

  it("names every action in English once the locale is English", () => {
    const chinese = new Set(items.map((item) => item.label));
    setActiveStrings(en);
    for (const action of CONTEXT_MENU_ACTIONS) {
      expect(chinese.has(sessionRowMenuItem(action, RESTING).label)).toBe(false);
    }
  });
});

describe("menuGroups", () => {
  const ids = (entries: readonly RowActionItem[]) =>
    menuGroups(entries).map((group) => group.map((item) => item.id));

  it("cuts a Session's menu into opening, changing, copying and ending", () => {
    expect(ids(sessionRowActions(CONTEXT_MENU_ACTIONS, RESTING, () => undefined))).toEqual([
      ["separate"],
      ["pin", "rename", "messaging"],
      ["fork", "copy"],
      ["archive", "delete"],
    ]);
  });

  it("keeps the order of the groups whatever order the entries come in", () => {
    const actions = [...CONTEXT_MENU_ACTIONS].reverse();
    expect(ids(sessionRowActions(actions, RESTING, () => undefined))).toEqual([
      ["separate"],
      ["messaging", "rename", "pin"],
      ["copy", "fork"],
      ["delete", "archive"],
    ]);
  });
});

/**
 * A Session row's menu (components/ui/session-row-menu.tsx), opened from the row's "more"
 * button or as its context menu, and how each action labels itself.
 *
 * - Every action has a label and a glyph of its own, and only delete is destructive.
 * - Pin flips its label and its icon (pin, pin-off) on a pinned row.
 * - In English no action falls back to a Chinese label.
 */
import { afterEach, describe, expect, it } from "vitest";
import { sessionRowMenuItem, type SessionRowAction } from "../src/components/ui/session-row-menu";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

/** Every test that switches locale puts the default (zh) back. */
afterEach(() => setActiveStrings(zh));

const RESTING = { pinned: false };
const ALL: SessionRowAction[] = ["pin", "rename", "messaging", "archive", "copy", "delete"];

describe("sessionRowMenuItem", () => {
  it("gives every action a label, a glyph, and only delete the destructive treatment", () => {
    for (const action of ALL) {
      const item = sessionRowMenuItem(action, RESTING);
      expect(item.label).toBeTruthy();
      expect(item.icon).toBeTruthy();
      expect(item.danger).toBe(action === "delete");
    }
  });

  it("gives the actions distinct labels and glyphs, so a row is not read by its label alone", () => {
    const items = ALL.map((action) => sessionRowMenuItem(action, RESTING));
    expect(new Set(items.map((item) => item.icon)).size).toBe(ALL.length);
    expect(new Set(items.map((item) => item.label)).size).toBe(ALL.length);
  });

  it("flips pin's label and icon on a pinned row", () => {
    const pin = sessionRowMenuItem("pin", RESTING);
    const unpin = sessionRowMenuItem("pin", { pinned: true });
    expect(unpin.label).not.toBe(pin.label);
    expect(unpin.icon).not.toBe(pin.icon);
  });

  it("names every action in English once the locale is English", () => {
    setActiveStrings(en);
    const zhLabels = new Set([...Object.values(zh.chat), ...Object.values(zh.messaging)]);
    for (const action of ALL) {
      expect(zhLabels.has(sessionRowMenuItem(action, RESTING).label)).toBe(false);
    }
  });
});

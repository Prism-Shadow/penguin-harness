// @vitest-environment jsdom
/**
 * A contributed row of a link's menu (chat/link-actions.ts) follows its contributor.
 *
 * - Given a row that keeps its label and takes another icon, the menu shows the new icon; the same
 *   for an older plugin's row, which brings its icon as a path.
 * - Given a change that alters nothing a reader sees, the rows stay the same objects.
 */
import { act, createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import type { LinkRow } from "@prismshadow/penguin-web-plugin";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { setLinkActions, useLinkActionRows } from "../chat/link-actions";

afterEach(async () => {
  setLinkActions([]);
  await unmountAll();
});

it.each([
  ["icon", { icon: "pin" }, { icon: "check" }],
  ["path", { glyph: "M0 0h4" }, { glyph: "M0 0v4" }],
])("a row's new %s reaches the menu", async (_kind, before, after) => {
  const row = (look: object) => ({ label: "Pin", onSelect: () => {}, ...look }) as LinkRow;
  let now = row(before);
  const listeners = new Set<() => void>();
  const say = (next: LinkRow) =>
    act(async () => {
      now = next;
      for (const listener of listeners) listener();
    });
  setLinkActions([
    {
      from: "Board",
      action: {
        row: () => now,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    },
  ]);
  const seen: (readonly LinkRow[])[] = [];
  function Menu() {
    seen.push(useLinkActionRows("https://example.com/"));
    return null;
  }
  await mount(h(Menu));
  const first = seen.at(-1);
  await say(row(before));
  expect(seen.at(-1)).toBe(first);
  await say(row(after));
  expect(seen.at(-1)?.[0]).toMatchObject(after);
});

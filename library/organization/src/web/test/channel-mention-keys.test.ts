// @vitest-environment jsdom
/**
 * The keys of the list a channel's message box opens after an `@`:
 * - The arrows walk the list and Escape closes it; the text stays.
 * - While an input method is composing the name, the arrows and Escape are the input method's.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChannelComposer } from "../company/channel-composer";
import { mount, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const person = (id: string) => ({
  principal: `user:${id}`,
  label: id,
  id,
  kind: "member" as const,
});
const box = () => document.querySelector("textarea")!;
const rows = () => [...document.querySelectorAll('[role="option"]')];
const lit = () => rows().findIndex((row) => row.hasAttribute("data-highlighted"));

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  await mount(
    h(ChannelComposer, {
      channel: "dev",
      candidates: [person("lin"), person("liu")],
      names: new Map(),
      initialText: "@li",
      onSend: async () => true,
    }),
  );
  await settle();
});
afterEach(unmountAll);

/** One key in the box; answers whether the box left it to the browser. */
async function key(name: string, isComposing = false): Promise<boolean> {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    isComposing,
  });
  await act(async () => void box().dispatchEvent(event));
  await settle();
  return !event.defaultPrevented;
}

it("walks the names with the arrows, and Escape closes the list and keeps the text", async () => {
  expect(rows()).toHaveLength(2);
  expect(lit()).toBe(0);
  expect(await key("ArrowDown")).toBe(false);
  expect(lit()).toBe(1);
  expect(await key("Escape")).toBe(false);
  expect(rows()).toHaveLength(0);
  expect(box().value).toBe("@li");
});

it("leaves the arrows and Escape to an input method that is composing", async () => {
  expect(await key("ArrowDown", true)).toBe(true);
  expect(lit()).toBe(0);
  expect(await key("Escape", true)).toBe(true);
  expect(rows()).toHaveLength(2);
});

// @vitest-environment jsdom
/**
 * Who hears of the find bar's places in the headers.
 *
 * - Given a closed bar, when a conversation's header comes, goes or moves to the front, the bar is
 *   not drawn again.
 * - Given an open one, it is drawn again for each of them. Opened later, it knows what came before.
 */
import { createElement as h, Profiler } from "react";
import { afterEach, expect, it } from "vitest";
import { FindBar } from "../src/components/find/find-bar";
import { FindSlot, useFindSlots } from "../src/components/find/find-slot";
import { PaneFocus } from "../src/lib/page-focus";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const header = (focused: boolean) => h(PaneFocus.Provider, { value: focused }, h(FindSlot));

it("a closed bar is not drawn again for a header", async () => {
  let drawn = 0;
  await mount(h(Profiler, { id: "bar", onRender: () => (drawn += 1) }, h(FindBar)));
  drawn = 0;
  const page = await mount(header(true));
  await page.rerender(header(false));
  await page.unmount();
  expect(drawn).toBe(0);
});

it("an open bar follows each header", async () => {
  const told: number[] = [];
  function Bar({ open }: { open: boolean }) {
    told.push(useFindSlots(open));
    return null;
  }
  const bar = await mount(h(Bar, { open: true }));
  const drawnFor = async (change: () => Promise<unknown>) => {
    const before = told.at(-1);
    await change();
    return told.at(-1) !== before;
  };
  const page = await mount(h("i"));
  expect(await drawnFor(() => page.rerender(header(true)))).toBe(true);
  expect(await drawnFor(() => page.rerender(header(false)))).toBe(true);
  await bar.rerender(h(Bar, { open: false }));
  expect(await drawnFor(() => page.rerender(h("i")))).toBe(false);
  expect(await drawnFor(() => bar.rerender(h(Bar, { open: true })))).toBe(true);
});

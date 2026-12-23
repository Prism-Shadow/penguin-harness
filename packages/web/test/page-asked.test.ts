/** @vitest-environment jsdom */
/**
 * What the pages hear of the one that is on its way (lib/page-asked.ts).
 *
 * - The page on screen is left from the moment another is asked for.
 * - Once that one is there, no page is rendered for it: the frame that brings it is the dearest of a
 *   switch as it is. A page that was left is out of sight and may send what it still has to send.
 * - A page asked for again is no left one.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import {
  askForPages,
  isSessionLeft,
  pagesArrived,
  pagesAsked,
  useIsPageLeft,
  usePageLeft,
} from "../src/lib/page-asked";
import { PageIdentity } from "../src/lib/page-focus";
import { emptyLayout, type OpenPage } from "../src/lib/page-layout";
import { mount, run, unmountAll } from "./helpers/dom";

const page = (id: string): OpenPage => ({ id, kind: "session", title: id, path: `/chat/${id}` });
const [a, b] = [page("a"), page("b")];
const layout = (id: string) => ({ ...emptyLayout, pages: [a, b], visible: [id], focus: id });

let renders = 0;
let left = false;
let mayNotSend: () => boolean;

function Page() {
  renders += 1;
  left = usePageLeft(a);
  mayNotSend = useIsPageLeft();
  return null;
}

afterEach(async () => {
  await run(() => askForPages(null));
  await unmountAll();
});

it("tells the page it is left, and nobody that the next one has come", async () => {
  await mount(h(PageIdentity, { value: a }, h(Page)));
  const next = layout("b");
  await run(() => askForPages(next));
  expect([left, mayNotSend(), pagesAsked()]).toEqual([true, true, next]);
  expect(["a", "b"].map(isSessionLeft)).toEqual([true, false]);

  renders = 0;
  await run(() => pagesArrived(next));
  expect([renders, mayNotSend(), pagesAsked()]).toEqual([0, false, null]);
  expect(isSessionLeft("a")).toBe(false);

  await run(() => askForPages(layout("a")));
  expect([left, mayNotSend()]).toEqual([false, false]);
});

it("says so at once when something else has come than what was asked for", async () => {
  await mount(h(PageIdentity, { value: a }, h(Page)));
  await run(() => askForPages(layout("b")));
  await run(() => pagesArrived(layout("a")));
  expect([left, mayNotSend(), pagesAsked()]).toEqual([false, false, null]);
});

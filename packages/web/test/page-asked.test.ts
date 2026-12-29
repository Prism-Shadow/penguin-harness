/** @vitest-environment jsdom */
/**
 * What the pages hear of the one that is on its way (lib/page-asked.ts): the page on screen is left
 * from the moment another is asked for, and once that one is there it is not rendered again.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import {
  askForPages,
  isSessionLeft,
  pagesArrived,
  pagesAsked,
  pagesSettled,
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

function Page({ shown = true }: { shown?: boolean }) {
  renders += 1;
  left = usePageLeft(a, shown, null);
  mayNotSend = useIsPageLeft();
  return null;
}

afterEach(async () => {
  await run(() => askForPages(null));
  await unmountAll();
});

const at = (shown: boolean) => h(PageIdentity, { value: a }, h(Page, { shown }));

it("tells the page it is left, and not that the next one has come", async () => {
  const { rerender } = await mount(at(true));
  const next = layout("b");
  await run(() => askForPages(next));
  expect([left, mayNotSend(), pagesAsked()]).toEqual([true, true, next]);
  expect(["a", "b"].map(isSessionLeft)).toEqual([true, false]);

  await rerender(at(false));
  renders = 0;
  await run(() => pagesArrived(next));
  expect([renders, mayNotSend(), pagesAsked()]).toEqual([0, false, null]);
  expect(isSessionLeft("a")).toBe(false);
  await run(pagesSettled);
  expect(renders).toBe(0);

  await run(() => askForPages(layout("a")));
  await rerender(at(true));
  expect([left, mayNotSend()]).toEqual([false, false]);
});

it("hears nothing of an arrival when another page was asked for right after it", async () => {
  await mount(at(true));
  const next = layout("b");
  await run(() => askForPages(next));
  await run(() => {
    pagesArrived(next);
    askForPages(next);
    pagesSettled();
  });
  expect([left, pagesAsked()]).toEqual([true, next]);
});

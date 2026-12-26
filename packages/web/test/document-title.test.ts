/** @vitest-environment jsdom */
/**
 * Every shell page names the tab (p4-r1-a11y-015): the router gives it the page table's name
 * (`useRouteTitle`), and a page's own title (`useDocumentTitle`) wins over it while set, whichever
 * effect runs first.
 */
import { act, createElement as h, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { useDocumentTitle, useRouteTitle } from "../src/lib/use-document-title";
import { S } from "../src/lib/strings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function Route({ title, children }: { title: string; children?: React.ReactNode }) {
  useRouteTitle(title);
  return h(Fragment, null, children);
}
function Page({ title }: { title: string | null }) {
  useDocumentTitle(title);
  return null;
}

const render = (node: React.ReactNode) => {
  root ??= createRoot(document.createElement("div"));
  act(() => root!.render(node));
};

it("a page without a title of its own reads the route's name", () => {
  render(h(Route, { title: "App Center" }));
  expect(document.title).toBe(`App Center · ${S.appName}`);
});

it("a page's own title wins over the route's, and the route's returns when it clears", () => {
  render(h(Route, { title: "Agents" }, h(Page, { title: "Docs expert" })));
  expect(document.title).toBe(`Docs expert · ${S.appName}`);
  render(h(Route, { title: "Agents" }, h(Page, { title: null })));
  expect(document.title).toBe(`Agents · ${S.appName}`);
});

it("leaving every page leaves the app's name", () => {
  render(h(Route, { title: "Task Manager" }));
  act(() => root!.unmount());
  root = null;
  expect(document.title).toBe(S.appName);
});

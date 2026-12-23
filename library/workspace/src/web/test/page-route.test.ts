// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import type { Location } from "react-router";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { PageRoute } from "../page-workspace/page-area";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => document.body.replaceChildren());

const at = (pathname: string): Location => ({
  pathname,
  search: "",
  hash: "",
  state: null,
  key: pathname,
  unstable_mask: undefined,
});

it("renders a page again only when the address of that page changes", async () => {
  const drawn = vi.fn((location: string | Location) =>
    typeof location === "string" ? location : location.pathname,
  );
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const area = (shown: string, location: Location) =>
    act(async () =>
      root.render(
        ["/chat/a", "/chat/b"].map((path) =>
          h(PageRoute, {
            key: path,
            path,
            location: path === shown ? location : null,
            renderRoute: drawn,
          }),
        ),
      ),
    );
  const a = at("/chat/a");
  await area("/chat/a", a);
  expect(drawn).toHaveBeenCalledTimes(2);
  // The page area renders for something else: a page left is let go, a drag over the pages.
  await area("/chat/a", a);
  expect(drawn).toHaveBeenCalledTimes(2);
  // Another place in the page on screen: the page behind it is left alone.
  await area("/chat/a", { ...a, hash: "#answer" });
  expect(drawn).toHaveBeenCalledTimes(3);
  await area("/chat/b", at("/chat/b"));
  expect(document.body.textContent).toBe("/chat/a/chat/b");
  await act(async () => root.unmount());
});

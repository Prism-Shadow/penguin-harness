// @vitest-environment jsdom
/** A visit as the page sees it: hidden and shown again, come back to mid-fade, built anew. */
import { Activity, StrictMode, act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageArrival } from "@prismshadow/penguin-web/internal";
import { useListedVisit } from "../chat/session/listed-visit";

const list = vi.fn();
let root: Root;
const draw = (node: ReactNode) => act(async () => root.render(node));

function Page({ session, loaded }: { session: string; loaded: boolean }) {
  useListedVisit(session, loaded ? session : null, list);
  return null;
}
const page = (session: string, { loaded = true, shown = true, arrival = 0, key = "1" } = {}) =>
  h(
    PageArrival.Provider,
    { value: arrival },
    h(Activity, {
      mode: shown ? "visible" : "hidden",
      children: h(Page, { key, session, loaded }),
    }),
  );

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
  list.mockClear();
  window.history.replaceState(null, "", "/chat/s1");
});
afterEach(() => act(async () => root.unmount()));

it("lists it once it has loaded, and not again while the reader stays", async () => {
  await draw(page("s1", { loaded: false }));
  expect(list).toHaveBeenCalledTimes(0);
  await draw(page("s1"));
  await draw(page("s1", { loaded: false }));
  await draw(page("s1"));
  expect(list).toHaveBeenCalledTimes(1);
});

it("lists it again once its page was hidden, or come back to while it faded", async () => {
  await draw(page("s1"));
  await draw(page("s1", { shown: false }));
  await draw(page("s1", { arrival: 1 }));
  expect(list).toHaveBeenCalledTimes(2);
  await draw(page("s1", { arrival: 2 }));
  expect(list).toHaveBeenCalledTimes(3);
});

it("lists one whose panel's page has the address before it has loaded, as after a reload", async () => {
  await draw(page("s1", { loaded: false }));
  window.history.replaceState(null, "", "/apps?app=default_agent%2Fboard&beside=s1");
  await draw(page("s1"));
  expect(list).toHaveBeenCalledTimes(1);
});

it("does not list one that is only shown on the way to another conversation", async () => {
  await draw(page("s1"));
  await draw(page("s1", { shown: false }));
  window.history.replaceState(null, "", "/chat/s2");
  await draw(page("s1", { arrival: 1 }));
  await draw(page("s1", { shown: false }));
  expect(list).toHaveBeenCalledTimes(1);
  window.history.replaceState(null, "", "/chat/s1");
  await draw(page("s1", { arrival: 2 }));
  expect(list).toHaveBeenCalledTimes(2);
});

it("does not list it again where its page is built anew, or run twice in development", async () => {
  await draw(h(StrictMode, null, page("s1")));
  await draw(h(StrictMode, null, page("s1", { key: "2" })));
  expect(list).toHaveBeenCalledTimes(1);
});

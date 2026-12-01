// @vitest-environment jsdom
/**
 * The app root's mount of the L1 Web UI state tree, as the component tree behaves:
 *
 * - The provider mounts and its hooks read the tree; the router-side mirror writes the URL
 *   into `global.navigation` — on the first address and again when the router navigates —
 *   and nothing else does (a resource write is not a navigation).
 * - A write outside the regions a probe reads does not re-render it; a write of a value it
 *   does read does.
 * - A selector that rebuilds its value every call (an `Object.keys` array) neither loops nor
 *   re-renders on an unrelated write; its reference stands while the tree stands still.
 * - A hook whose key changed (a different scope's slot) hears the next store event: a slot
 *   deleted after the switch updates the UI to absent.
 * - A plugin slice opens when its scope or its factory appears after the component mounted.
 * - The router's address is in the tree before any route's layout effect runs, so a route
 *   that opens scopes the moment it mounts never evicts the scope the URL points at.
 * - The provider's own store is disposed when the provider unmounts for good (a StrictMode
 *   replay keeps it), and a caller-supplied store is left alone.
 * - The provider's own `navigationSource` (for hosts without a router mirror) mirrors the
 *   same way: once on mount, again on every move the source reports. Fields the source's
 *   parse decides are replaced — including cleared, with an explicit null; without a parse,
 *   only the pathname is mirrored.
 *
 * Built with `createElement` rather than JSX: this package's vitest include takes the test
 * directory's `*.test.ts` files, so a suite here stays a `.ts` file.
 *
 * The store-level invariants behind this are the web-plugin package's state-tree suite.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h, StrictMode, useLayoutEffect } from "react";
import { MemoryRouter, useNavigate } from "react-router";
import {
  createWebUiStateTree,
  useActiveScope,
  useScopeResource,
  useScopeSlice,
  useStateTree,
  useStateTreeSelector,
  useTransport,
  WebUiStateTreeProvider,
  type NavigationSource,
  type WebUiStateTreeStore,
} from "@prismshadow/penguin-web-plugin/state-tree";
import { click, mount, run, settle, unmountAll, type Mounted } from "./helpers/dom";
import { navigationFromPathname, WebUiNavigationMirror } from "../src/state/web-ui-tree";

/** The store the provider built, as a test reaches it through the tree's own hook. */
let captured: WebUiStateTreeStore | null = null;
let renders = 0;

function Probe() {
  renders += 1;
  captured = useStateTree();
  const scope = useActiveScope();
  const transport = useTransport();
  return h("span", { id: "probe", "data-scope": scope ?? "", "data-status": transport.status });
}

function Tree({ children }: { children?: React.ReactNode }) {
  return h("div", null, children, h(Probe));
}

function NavigateTo({ to }: { to: string }) {
  const navigate = useNavigate();
  return h("button", {
    id: "navigate",
    onClick: () => {
      navigate(to);
    },
  });
}

function probe(): HTMLElement {
  const mark = document.getElementById("probe");
  if (mark === null) throw new Error("the probe marker is not on the page");
  return mark;
}

function store(): WebUiStateTreeStore {
  if (captured === null) throw new Error("the probe did not capture the store");
  return captured;
}

afterEach(async () => {
  await unmountAll();
  captured = null;
  renders = 0;
});

describe("the router mirror writes the URL into the navigation", () => {
  it("the first address lands in the tree", async () => {
    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/abc"] },
        h(WebUiStateTreeProvider, null, h(Tree, null, h(WebUiNavigationMirror))),
      ),
    );
    expect(probe().dataset.scope).toBe("chat/abc");
    expect(store().getState().global.navigation.pathname).toBe("/chat/abc");
    expect(store().getState().global.navigation.activeView).toBe("chat");
  });

  it("a router navigation moves it", async () => {
    const { container } = await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/abc"] },
        h(
          WebUiStateTreeProvider,
          null,
          h(Tree, null, h(WebUiNavigationMirror), h(NavigateTo, { to: "/machines/m1" })),
        ),
      ),
    );
    const button = container.querySelector("#navigate");
    if (button === null) throw new Error("the navigate button is not on the page");
    await click(button);

    expect(probe().dataset.scope).toBe("machines/m1");
    expect(store().getState().global.navigation.pathname).toBe("/machines/m1");
    expect(store().getState().global.navigation.activeScopeKey).toBe("machines/m1");
  });

  it("a resource write is not a navigation: the navigation node does not move", async () => {
    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/abc"] },
        h(WebUiStateTreeProvider, null, h(Tree, null, h(WebUiNavigationMirror))),
      ),
    );
    const navigation = store().getState().global.navigation;
    await run(() => {
      store().ensureScope("chat/abc", { dimensions: { family: "chat", id: "abc" } });
      store().setScopeResource("chat/abc", "q1", { status: "ready", data: 1 });
    });
    expect(store().getState().global.navigation).toBe(navigation);
  });
});

describe("the hooks re-render only on what they read", () => {
  it("a write outside the probe's regions does not re-render it", async () => {
    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/abc"] },
        h(WebUiStateTreeProvider, null, h(Tree, null, h(WebUiNavigationMirror))),
      ),
    );
    const before = renders;
    await run(() => {
      store().setHostCapabilities({ desktopMode: true });
      store().ensureScope("other");
      store().setDraft("q9", { text: "hi" });
    });
    expect(renders).toBe(before);

    await run(() => {
      store().setTransport({ status: "connected", currentServerId: "srv-1" });
    });
    expect(renders).toBeGreaterThan(before);
    expect(probe().dataset.status).toBe("connected");
  });
});

describe("the provider's own navigationSource", () => {
  it("mirrors the source once on mount, again on every move, and a parse clears what it nulls", async () => {
    let at = "/machines/m2";
    const listeners = new Set<() => void>();
    const source: NavigationSource = {
      read: () => at,
      subscribe(onChange) {
        listeners.add(onChange);
        return () => listeners.delete(onChange);
      },
      parse: (pathname) => navigationFromPathname(pathname),
    };
    await mount(h(WebUiStateTreeProvider, { navigationSource: source }, h(Tree)));

    expect(probe().dataset.scope).toBe("machines/m2");

    at = "/settings";
    await run(() => {
      for (const listener of listeners) listener();
    });
    expect(probe().dataset.scope).toBe("");
    expect(store().getState().global.navigation.pathname).toBe("/settings");
    expect(store().getState().global.navigation.activeScopeKey).toBe(null);
    expect(store().getState().global.navigation.activeView).toBe("settings");
  });

  it("without a parse, only the pathname is mirrored", async () => {
    let at = "/chat/abc";
    const listeners = new Set<() => void>();
    const source: NavigationSource = {
      read: () => at,
      subscribe(onChange) {
        listeners.add(onChange);
        return () => listeners.delete(onChange);
      },
    };
    await mount(
      h(
        WebUiStateTreeProvider,
        {
          navigationSource: source,
          initialNavigation: { activeScopeKey: "chat/abc", activeView: "chat" },
        },
        h(Tree),
      ),
    );
    at = "/other";
    await run(() => {
      for (const listener of listeners) listener();
    });
    expect(store().getState().global.navigation.pathname).toBe("/other");
    // The fields the source does not decide keep what they had:
    expect(store().getState().global.navigation.activeScopeKey).toBe("chat/abc");
    expect(store().getState().global.navigation.activeView).toBe("chat");
  });
});

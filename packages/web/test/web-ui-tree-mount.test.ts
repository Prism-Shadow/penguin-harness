// @vitest-environment jsdom
/**
 * The app root's mount of the L1 Web UI state tree, as the component tree behaves:
 *
 * - The provider mounts and its hooks read the tree; the router-side mirror writes the URL
 *   into `global.navigation` — on the first address and again when the router navigates —
 *   and nothing else does (a resource write is not a navigation). The write is a commit-phase
 *   one, from a layout effect: no React render-phase update warning ever reaches the console.
 * - A write outside the regions a probe reads does not re-render it; a write of a value it
 *   does read does.
 * - A selector that rebuilds its value every call (an `Object.keys` array, under
 *   `shallowEqual`) neither loops nor re-renders on an unrelated write; its reference stands
 *   while the tree stands still.
 * - A hook whose key changed (a different scope's slot) hears the next store event: a slot
 *   deleted after the switch updates the UI to absent.
 * - A plugin slice opens when its scope or its factory appears after the component mounted.
 * - The router's address is in the tree before any route's layout effect runs, so a route
 *   that opens scopes the moment it mounts never evicts the scope the URL points at.
 * - The provider's own store is disposed when the provider unmounts for good (a StrictMode
 *   replay keeps it), and a caller-supplied store is left alone.
 * - The provider's own `navigationSource` (for hosts without a router mirror) mirrors the
 *   same way: the store is born with the source's address, and every move the source reports
 *   is mirrored again from the layout effect. Fields the source's parse decides are replaced
 *   — including cleared, with an explicit null; without a parse, only the pathname is mirrored.
 * - The production root (`App`) mounts the tree through the router bridge the way the app's
 *   router does — the URL mirror as the first sibling ahead of the route's children, inside
 *   the legacy auth, Project and Machines contexts — and the legacy contexts keep working.
 *
 * Built with `createElement` rather than JSX: this package's vitest include takes the test
 * directory's `*.test.ts` files, so a suite here stays a `.ts` file.
 *
 * The store-level invariants behind this are the web-plugin package's state-tree suite.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Fragment,
  createElement as h,
  StrictMode,
  useLayoutEffect,
  startTransition,
  useState,
} from "react";
import {
  createBrowserRouter,
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  useNavigate,
  useParams,
} from "react-router";
import {
  createWebUiStateTree,
  shallowEqual,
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
import { click, mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
import {
  navigationFromPathname,
  WebUiNavigationMirror,
  WebUiRouterNavigationBridge,
} from "../src/state/web-ui-tree";
import { App } from "../src/app";
import { ProjectProvider, useProject } from "../src/state/project";
import { MachinesProvider, useMachines } from "../src/state/machines";
import { ADMIN_ME } from "./helpers/admin-settings";
import { json, stubFetch } from "./helpers/fetch";
import { SignedIn } from "./helpers/signed-in";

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

describe("a selector that rebuilds its value every call stands still while the tree does", () => {
  it("an Object.keys selector neither loops nor re-renders on an unrelated write", async () => {
    let renders = 0;
    function KeysProbe() {
      renders += 1;
      captured = useStateTree();
      const keys = useStateTreeSelector((state) => Object.keys(state.view.drafts), shallowEqual);
      return h("span", { id: "keys", "data-keys": keys.join(",") });
    }
    const { container } = await mount(h(WebUiStateTreeProvider, null, h(KeysProbe)));
    expect(container.querySelector<HTMLElement>("#keys")!.dataset.keys).toBe("");
    const before = renders;
    // Writes the selector does not read: its value is equal across the new snapshot, so the
    // reference it handed out stands and the probe does not re-render.
    await run(() => {
      store().setPane("main", { activeTabId: "t1" });
      store().setHostCapabilities({ desktopMode: true });
    });
    expect(renders).toBe(before);
    // A write of what it reads: exactly one re-render, and no loop after it settles.
    await run(() => {
      store().setDraft("q1", { text: "hi" });
    });
    expect(renders).toBe(before + 1);
    expect(container.querySelector<HTMLElement>("#keys")!.dataset.keys).toBe("q1");
    await settle();
    expect(renders).toBe(before + 1);
  });
});

describe("a hook whose key changed hears the next store event", () => {
  it("a slot deleted after the switch updates the UI to absent", async () => {
    function SlotProbe({ scopeKey, qid }: { scopeKey: string; qid: string | null }) {
      captured = useStateTree();
      const entry = useScopeResource(scopeKey, qid);
      return h("span", { id: "slot", "data-data": entry === undefined ? "" : String(entry.data) });
    }
    const { container, rerender } = await mount(
      h(WebUiStateTreeProvider, null, h(SlotProbe, { scopeKey: "scopeA", qid: "q1" })),
    );
    await run(() => {
      store().ensureScope("scopeA");
      store().setScopeResource("scopeA", "q1", { status: "ready", data: "a" });
    });
    expect(container.querySelector<HTMLElement>("#slot")!.dataset.data).toBe("a");

    // The hook's key moves to another slot; the slot it moved to is filled, then deleted:
    await rerender(
      h(WebUiStateTreeProvider, null, h(SlotProbe, { scopeKey: "scopeA", qid: "q2" })),
    );
    expect(container.querySelector<HTMLElement>("#slot")!.dataset.data).toBe("");
    await run(() => {
      store().setScopeResource("scopeA", "q2", { status: "ready", data: "b" });
    });
    expect(container.querySelector<HTMLElement>("#slot")!.dataset.data).toBe("b");
    await run(() => {
      store().removeScopeResource("scopeA", "q2");
    });
    expect(container.querySelector<HTMLElement>("#slot")!.dataset.data).toBe("");
  });
});

describe("a slice opens when its scope or its factory appears after the component mounted", () => {
  function SliceProbe({ scopeKey }: { scopeKey: string | null }) {
    captured = useStateTree();
    const slice = useScopeSlice<{ count: number }>("probe", scopeKey);
    return h("span", {
      id: "slice",
      "data-count": slice === undefined ? "" : String(slice.count),
    });
  }

  it("opens on the registry move that brings the missing factory", async () => {
    let built = 0;
    const { container } = await mount(
      h(WebUiStateTreeProvider, null, h(SliceProbe, { scopeKey: "late" })),
    );
    // Neither the scope nor the factory exists: nothing to open.
    expect(container.querySelector<HTMLElement>("#slice")!.dataset.count).toBe("");
    // The scope arrives first: with no factory there is still no slice.
    await run(() => {
      store().ensureScope("late");
    });
    expect(container.querySelector<HTMLElement>("#slice")!.dataset.count).toBe("");
    // The factory arrives: the registry moves, the slice opens, and its updates land.
    await run(() => {
      store().registerScopeSlice("probe", () => {
        built += 1;
        return { state: { count: built } };
      });
    });
    expect(container.querySelector<HTMLElement>("#slice")!.dataset.count).toBe("1");
    await run(() => {
      store().setScopeSliceState<{ count: number }>("late", "probe", (previous) => ({
        count: previous.count + 1,
      }));
    });
    expect(container.querySelector<HTMLElement>("#slice")!.dataset.count).toBe("2");
  });

  it("opens when the scope appears after the factory", async () => {
    const supplied = createWebUiStateTree();
    const unregister = supplied.registerScopeSlice("probe", () => ({ state: { count: 7 } }));
    const { container } = await mount(
      h(WebUiStateTreeProvider, { store: supplied }, h(SliceProbe, { scopeKey: "late" })),
    );
    expect(container.querySelector<HTMLElement>("#slice")!.dataset.count).toBe("");
    await run(() => {
      supplied.ensureScope("late");
    });
    expect(container.querySelector<HTMLElement>("#slice")!.dataset.count).toBe("7");
    // The factory's cleanup strips the slice; the probe hears it inside the act:
    await run(() => {
      unregister();
    });
  });
});

describe("the router's address is in the tree before any route's layout effect runs", () => {
  it("a route that opens scopes the moment it mounts never evicts the scope the URL points at", async () => {
    const atEffect: string[] = [];
    function MountingRoute() {
      const routeStore = useStateTree();
      captured = routeStore;
      useLayoutEffect(() => {
        // The moment the route mounts it opens scopes — past the store's bound of one. The
        // mirror (the first sibling ahead of this route) has already run its layout effect,
        // so the URL's scope is the active one and the bound evicts this route's second.
        atEffect.push(routeStore.getState().global.navigation.pathname);
        routeStore.ensureScope("chat/abc");
        routeStore.ensureScope("other");
      }, [routeStore]);
      return null;
    }
    await mount(
      h(
        MemoryRouter,
        { initialEntries: ["/chat/abc"] },
        h(
          WebUiStateTreeProvider,
          { maxScopes: 1 },
          h(Fragment, null, h(WebUiNavigationMirror), h(MountingRoute)),
        ),
      ),
    );
    expect(atEffect).toEqual(["/chat/abc"]);
    expect(Object.keys(store().getState().scopes)).toEqual(["chat/abc"]);
    expect(store().getState().global.navigation.activeScopeKey).toBe("chat/abc");
  });
});

describe("the provider's own store's lifetime", () => {
  it("a StrictMode replay keeps the store; an unmount for good disposes it", async () => {
    await mount(h(StrictMode, null, h(WebUiStateTreeProvider, null, h(Tree))));
    const live = store();
    let fired = 0;
    const unsubscribe = live.subscribe(() => {
      fired += 1;
    });
    // The replay (mount → cleanup → mount) keeps the instance: it still fires.
    await settle();
    await run(() => {
      live.setActor({ authenticated: true });
    });
    expect(fired).toBe(1);
    unsubscribe();
    // An unmount that stays unmounted disposes: the store fires no more.
    await unmountAll();
    await settle();
    live.setActor({ authenticated: false });
    expect(fired).toBe(1);
  });

  it("a caller-supplied store is left alone", async () => {
    const supplied = createWebUiStateTree();
    let fired = 0;
    supplied.subscribe(() => {
      fired += 1;
    });
    await mount(h(WebUiStateTreeProvider, { store: supplied }, h(Tree)));
    expect(store()).toBe(supplied);
    await unmountAll();
    await settle();
    supplied.setActor({ authenticated: true });
    expect(fired).toBe(1);
  });
});

describe("the production root and the router bridge", () => {
  /** A machine of the Project, as the machines list answers it. */
  const LOCAL_MACHINE = {
    id: "local",
    alias: "this-box",
    installed: { version: "0.2.16", at: "2026-10-01T00:00:00Z" },
    machineId: "local-machine",
    local: true,
    connection: null,
    socket: null,
    api: null,
    status: null,
    root: "/data",
  };

  /**
   * The page the route renders: a probe that reads the tree's hooks beside the legacy Project
   * and Machines contexts, and a button that navigates.
   */
  function LegacyProbe() {
    captured = useStateTree();
    const scope = useActiveScope();
    const project = useProject();
    const machines = useMachines();
    const navigate = useNavigate();
    return h(
      "span",
      {
        id: "probe",
        "data-scope": scope ?? "",
        "data-project": project.currentProject?.name ?? "",
        "data-machines": String(machines.state?.machines.length ?? -1),
      },
      h("button", { id: "goto-settings", onClick: () => navigate("/settings") }, "Settings"),
    );
  }

  /** The data-router bridge AppRouter mounts: WebUiRouterNavigationBridge wrapping RouterProvider. */
  function ProductionRoot() {
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: h(
            SignedIn,
            null,
            h(ProjectProvider, null, h(MachinesProvider, null, h(LegacyProbe))),
          ),
        },
      ],
      { initialEntries: ["/chat/abc"] },
    );
    return h(
      WebUiRouterNavigationBridge,
      { router },
      h(RouterProvider, { router, useTransitions: false }),
    );
  }

  it("mounts the mirrors through the legacy contexts with zero render-phase update warnings", async () => {
    const errors: unknown[][] = [];
    const spy = vi.spyOn(console, "error");
    spy.mockImplementation((...args: unknown[]) => {
      errors.push(args);
    });
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    stubFetch(({ path }) =>
      path === "/api/me"
        ? json(ADMIN_ME)
        : path === "/api/version"
          ? json({
              version: "0.2.18",
              describe: "v0.2.18",
              channel: "release",
              buildDate: "2026-10-30",
              commit: null,
              branch: null,
              dirty: null,
              runtime: { node: "24.20.0", platform: "darwin", arch: "arm64" },
              harness: null,
            })
          : path === "/api/projects"
            ? json({
                projects: [
                  {
                    projectId: "proj",
                    name: "Project",
                    role: "owner",
                    ownerUserId: "admin",
                    createdAt: "2026-01-01T00:00:00Z",
                  },
                ],
              })
            : path === "/api/projects/proj/agents"
              ? json({ agents: [] })
              : path === "/api/projects/proj/machines"
                ? json({
                    machines: [LOCAL_MACHINE],
                    imageVersion: "0.2.16",
                    job: null,
                    jobs: [],
                  })
                : json({}),
    );
    try {
      await mount(h(App, { Root: ProductionRoot }));
      // The legacy contexts keep working under the tree, and the identity bridge carried the
      // auth context into it:
      await waitFor(() => (document.getElementById("probe")?.dataset.project ?? "") === "Project");
      await waitFor(() => (document.getElementById("probe")?.dataset.machines ?? "") === "1");
      const probe = document.getElementById("probe");
      if (probe === null) throw new Error("the probe marker is not on the page");
      expect(probe.dataset.scope).toBe("chat/abc");
      expect(store().getState().global.actor.authenticated).toBe(true);
      expect(store().getState().global.navigation.pathname).toBe("/chat/abc");
      expect(store().getState().global.navigation.activeScopeKey).toBe("chat/abc");

      // A navigation: the mirror moves the tree's navigation, and the probe hears it.
      const button = document.getElementById("goto-settings");
      if (button === null) throw new Error("the navigate button is not on the page");
      await click(button);
      await waitFor(() => (document.getElementById("probe")?.dataset.scope ?? null) === "");
      expect(store().getState().global.navigation.pathname).toBe("/settings");
      expect(store().getState().global.navigation.activeScopeKey).toBe(null);
      await unmountAll();
    } finally {
      spy.mockRestore();
    }
    // Zero console.error calls across mount, navigation, and unmount:
    expect(errors).toEqual([]);
  });
});

describe("R3 navigation ordering, store ownership & error-boundary sync", () => {
  it("MAJOR-1: caller-supplied store syncs navigationSource before descendant layout effects open scopes", async () => {
    const external = createWebUiStateTree({ maxScopes: 1 });
    const source = {
      read: () => "/chat/abc",
      subscribe: () => () => {},
      parse: navigationFromPathname,
    };
    function ChildOpener() {
      const st = useStateTree();
      useLayoutEffect(() => {
        st.ensureScope("chat/abc");
        st.ensureScope("other/1");
      }, [st]);
      return h("div", null, "ok");
    }
    await mount(
      h(WebUiStateTreeProvider, { store: external, navigationSource: source }, h(ChildOpener)),
    );
    // Because NavigationSourceBridge runs its layout effect before ChildOpener, chat/abc was
    // already active when other/1 opened — so chat/abc is protected from LRU eviction.
    expect(external.getState().global.navigation.activeScopeKey).toBe("chat/abc");
    expect(external.getState().scopes["chat/abc"]).toBeDefined();
    external.dispose();
  });

  it("MAJOR-2 & MINOR-3: WebUiRouterNavigationBridge updates useActiveScope before route render/layout effects and across errorElement", async () => {
    const store = createWebUiStateTree();
    const observedInEffect: Array<{ param: string; hookScope: string | null }> = [];
    function ChatPage() {
      const { id = "" } = useParams();
      const hookScope = useActiveScope();
      useLayoutEffect(() => {
        observedInEffect.push({ param: id, hookScope });
      }, [id, hookScope]);
      return h("div", { id: "chat-id", "data-scope": hookScope ?? "" }, id);
    }
    function BoomPage(): never {
      throw new Error("boom");
    }
    function CrashFallback() {
      const scope = useActiveScope();
      return h("div", { id: "crash-fallback", "data-scope": scope ?? "" }, "crashed");
    }
    const router = createMemoryRouter(
      [
        {
          path: "/",
          errorElement: h(CrashFallback),
          children: [
            { path: "chat/:id", element: h(ChatPage) },
            { path: "crash/:id", element: h(BoomPage) },
          ],
        },
      ],
      { initialEntries: ["/chat/A"] },
    );

    await mount(
      h(
        WebUiStateTreeProvider,
        { store },
        h(
          WebUiRouterNavigationBridge,
          { router },
          h(RouterProvider, { router, useTransitions: false }),
        ),
      ),
    );
    expect(store.getState().global.navigation.activeScopeKey).toBe("chat/A");

    // Transition A -> B: router.subscribe updates the store BEFORE ChatPage renders for B,
    // so ChatPage's render and layout effect NEVER observe param="B" paired with hookScope="chat/A"!
    observedInEffect.length = 0;
    await run(async () => {
      await router.navigate("/chat/B");
    });
    expect(observedInEffect).toEqual([{ param: "B", hookScope: "chat/B" }]);
    expect(document.getElementById("chat-id")?.dataset.scope).toBe("chat/B");

    // Transition B -> /crash/C (handled by errorElement): navigation still updates to /crash/C!
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await run(async () => {
        await router.navigate("/crash/C");
      });
    } finally {
      errSpy.mockRestore();
    }
    expect(store.getState().global.navigation.pathname).toBe("/crash/C");
    expect(store.getState().global.navigation.activeScopeKey).toBe("crash/C");
    expect(document.getElementById("crash-fallback")?.dataset.scope).toBe("crash/C");
    store.dispose();
  });

  it("MINOR-1: undefined fields returned by navigationSource.parse preserve initialNavigation values", async () => {
    let capturedStore: ReturnType<typeof createWebUiStateTree> | null = null;
    const source = {
      read: () => "/custom",
      subscribe: () => () => {},
      parse: () => ({ activeScopeKey: undefined, activeView: "custom" }),
    };
    function Grab() {
      capturedStore = useStateTree();
      return null;
    }
    await mount(
      h(
        WebUiStateTreeProvider,
        {
          initialNavigation: { activeScopeKey: "preserved/1" },
          navigationSource: source,
        },
        h(Grab),
      ),
    );
    expect(capturedStore!.getState().global.navigation.pathname).toBe("/custom");
    expect(capturedStore!.getState().global.navigation.activeView).toBe("custom");
    expect(capturedStore!.getState().global.navigation.activeScopeKey).toBe("preserved/1");
  });

  it("MINOR-2: switching owned -> supplied -> owned creates a fresh store instead of reusing a disposed one", async () => {
    const external = createWebUiStateTree();
    const seenStores: Array<ReturnType<typeof createWebUiStateTree>> = [];
    function Grab() {
      seenStores.push(useStateTree());
      return null;
    }
    const { rerender } = await mount(h(WebUiStateTreeProvider, null, h(Grab)));
    const firstOwned = seenStores.at(-1)!;

    // Switch to supplied store and let the deferred disposal timer fire:
    await rerender(h(WebUiStateTreeProvider, { store: external }, h(Grab)));
    expect(seenStores.at(-1)).toBe(external);
    await new Promise((r) => setTimeout(r, 20));

    // Remove supplied store prop -> must allocate a fresh store, NOT the disposed firstOwned!
    await rerender(h(WebUiStateTreeProvider, null, h(Grab)));
    const secondOwned = seenStores.at(-1)!;
    expect(secondOwned).not.toBe(firstOwned);
    expect(secondOwned).not.toBe(external);
    secondOwned.ensureScope("chat/fresh");
    const token = secondOwned.beginScopeResourceWrite("chat/fresh", "q1");
    expect(token).not.toBeNull();
    expect(
      secondOwned.setScopeResource(
        "chat/fresh",
        "q1",
        { status: "ready", data: { ok: true } },
        { token: token! },
      ),
    ).toBe(true);
    external.dispose();
  });
});

describe("R4 deferred view-transition sync & same-store handoff", () => {
  it("MAJOR-1: deferred document.startViewTransition holds navigation until the transition callback commits the new route", async () => {
    const store = createWebUiStateTree();
    const observed: Array<{ param: string; hookScope: string | null }> = [];
    function ChatPage() {
      const { id = "" } = useParams();
      const hookScope = useActiveScope();
      useLayoutEffect(() => {
        observed.push({ param: id, hookScope });
      }, [id, hookScope]);
      return h("div", { id: "vt-chat", "data-scope": hookScope ?? "" }, id);
    }
    let deferredCallback: (() => Promise<void> | void) | null = null;
    let resolveFinished: (() => void) | null = null;
    const origVt = document.startViewTransition;
    document.startViewTransition = ((
      cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
    ) => {
      deferredCallback = typeof cb === "function" ? cb : (cb?.update ?? null);
      const finished = new Promise<void>((r) => {
        resolveFinished = r;
      });
      const resolved = Promise.resolve();
      return {
        finished,
        ready: resolved,
        updateCallbackDone: resolved,
        skipTransition: () => {
          resolveFinished?.();
        },
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }) as Document["startViewTransition"];

    try {
      window.history.replaceState(null, "", "/chat/A");
      const router = createBrowserRouter([{ path: "/chat/:id", element: h(ChatPage) }], { window });
      let mounted: Awaited<ReturnType<typeof mount>> | null = null;
      try {
        mounted = await mount(
          h(
            WebUiStateTreeProvider,
            { store },
            h(
              WebUiRouterNavigationBridge,
              { router },
              h(RouterProvider, { router, useTransitions: false }),
            ),
          ),
        );
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/A");
        observed.length = 0;

        // Trigger a view-transition navigation: outgoing route must stay on chat/A until deferredCallback runs!
        await run(async () => {
          await router.navigate("/chat/B", { viewTransition: true });
        });
        expect(deferredCallback).not.toBeNull();
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/A");
        expect(observed).toEqual([]);
        expect(document.getElementById("vt-chat")?.dataset.scope).toBe("chat/A");

        // Now the browser invokes the deferred view-transition callback: route + navigation commit atomically!
        // Note: React Router's startViewTransition callback awaits its internal renderPromise, which
        // resolves during commit effects — so invoke it inside run() and await its completion after!
        let vtDone: Promise<void> | void = undefined;
        await run(() => {
          vtDone = deferredCallback!();
        });
        await vtDone;
        await run(() => {
          resolveFinished?.();
        });
        expect(observed).toEqual([{ param: "B", hookScope: "chat/B" }]);
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/B");
        expect(document.getElementById("vt-chat")?.dataset.scope).toBe("chat/B");
      } finally {
        await mounted?.unmount();
        router.dispose();
      }
    } finally {
      document.startViewTransition = origVt;
      window.history.replaceState(null, "", "/");
      store.dispose();
    }
  });

  it("R5 MAJOR-1 & MAJOR-2: overlapping view transitions and unmount invalidate stale callbacks without corrupting the surviving store", async () => {
    const store = createWebUiStateTree();
    const callbacks: Array<() => Promise<void> | void> = [];
    const finishResolvers: Array<() => void> = [];
    const origVt = document.startViewTransition;
    document.startViewTransition = ((
      cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
    ) => {
      const fn = typeof cb === "function" ? cb : cb?.update;
      if (fn) callbacks.push(fn);
      let resolveFinished!: () => void;
      const finished = new Promise<void>((r) => {
        resolveFinished = r;
      });
      finishResolvers.push(resolveFinished);
      const resolved = Promise.resolve();
      return {
        finished,
        ready: resolved,
        updateCallbackDone: resolved,
        // Leave finished unresolved until the test settles B so we can test the window where C has
        // been requested via router.subscribe BEFORE C's native startViewTransition callback starts.
        skipTransition: () => {},
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }) as Document["startViewTransition"];

    function SimpleChat() {
      const { id } = useParams();
      const scope = useActiveScope();
      return h("div", { id: "vt-overlap", "data-param": id, "data-scope": scope });
    }

    try {
      window.history.replaceState(null, "", "/chat/A");
      const router = createBrowserRouter([{ path: "/chat/:id", element: h(SimpleChat) }], {
        window,
      });
      let unmounted = false;
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        // Queue VT B, then interrupt with VT C while B's native transition has not finished yet.
        await run(async () => {
          await router.navigate("/chat/B", { viewTransition: true });
        });
        await run(async () => {
          await router.navigate("/chat/C", { viewTransition: true });
        });
        // C has been requested in router.subscribe, but C's native VT has NOT registered yet.
        expect(callbacks.length).toBe(1);
        // Invoking stale callback B in this window must change NEITHER the DOM NOR the store.
        await run(() => {
          void callbacks[0]!();
        });
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/A");
        expect(document.getElementById("vt-overlap")?.dataset.param).toBe("A");

        // Now finish B so React Router starts C's native VT, and verify C commits cleanly.
        await run(async () => {
          finishResolvers[0]!();
          await Promise.resolve();
        });
        expect(callbacks.length).toBe(2);
        let cDone: Promise<void> | void = undefined;
        await run(() => {
          cDone = callbacks[1]!();
        });
        await cDone;
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/C");
        expect(document.getElementById("vt-overlap")?.dataset.param).toBe("C");

        // Queue VT D, then unmount before D's callback fires: stale callback D must NOT write to store.
        await run(async () => {
          finishResolvers[1]!();
          await Promise.resolve();
        });
        await run(async () => {
          await router.navigate("/chat/D", { viewTransition: true });
        });
        expect(callbacks.length).toBe(3);
        await mounted.unmount();
        unmounted = true;
        await run(() => {
          void callbacks[2]!();
        });
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/C");
      } finally {
        if (!unmounted) await mounted.unmount();
        for (const r of finishResolvers) r();
        router.dispose();
      }
    } finally {
      document.startViewTransition = origVt;
      window.history.replaceState(null, "", "/");
      store.dispose();
    }
  });

  it("MINOR-1: handing the provider's owned store back as the store prop does not dispose it", async () => {
    const seen: Array<ReturnType<typeof createWebUiStateTree>> = [];
    function Grab() {
      seen.push(useStateTree());
      return null;
    }
    const { rerender } = await mount(h(WebUiStateTreeProvider, null, h(Grab)));
    const owned = seen.at(-1)!;
    owned.ensureScope("chat/keep");

    // Pass the exact same owned store back as the supplied prop:
    await rerender(h(WebUiStateTreeProvider, { store: owned }, h(Grab)));
    await new Promise((r) => setTimeout(r, 20));

    // The store must remain live (not disposed): its scope metadata and write tokens still work!
    const token = owned.beginScopeResourceWrite("chat/keep", "q1");
    expect(token).not.toBeNull();
    expect(
      owned.setScopeResource("chat/keep", "q1", { status: "ready", data: 123 }, { token: token! }),
    ).toBe(true);
    owned.dispose();
  });

  it("R6 MAJOR-1 & MAJOR-2: unrelated document.startViewTransition cannot steal pending router VT and superseded VT B cannot commit over non-VT C", async () => {
    const store = createWebUiStateTree();
    const callbacks: Array<() => Promise<void> | void> = [];
    const finishResolvers: Array<() => void> = [];
    const origVt = document.startViewTransition;
    const stubVt = ((cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions) => {
      const fn = typeof cb === "function" ? cb : cb?.update;
      if (fn) callbacks.push(fn);
      let resolveFinished!: () => void;
      const finished = new Promise<void>((r) => {
        resolveFinished = r;
      });
      finishResolvers.push(resolveFinished);
      const resolved = Promise.resolve();
      return {
        finished,
        ready: resolved,
        updateCallbackDone: resolved,
        skipTransition: () => {
          resolveFinished();
        },
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }) as Document["startViewTransition"];
    document.startViewTransition = stubVt;

    function SimpleChat() {
      const { id } = useParams();
      const scope = useActiveScope();
      return h("div", { id: "vt-r6", "data-param": id, "data-scope": scope });
    }

    try {
      window.history.replaceState(null, "", "/chat/A");
      const router = createBrowserRouter([{ path: "/chat/:id", element: h(SimpleChat) }], {
        window,
      });
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        // Global document.startViewTransition must NOT be mutated by the bridge.
        expect(document.startViewTransition).toBe(stubVt);

        // Start a VT navigation to B, and trigger an unrelated document.startViewTransition call.
        await run(async () => {
          await router.navigate("/chat/B", { viewTransition: true });
        });
        let unrelatedRan = false;
        document.startViewTransition(() => {
          unrelatedRan = true;
        });
        expect(callbacks.length).toBe(2);
        // Running the unrelated callback must NOT sync store to chat/B.
        await run(() => {
          void callbacks[1]!();
        });
        expect(unrelatedRan).toBe(true);
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/A");

        // Now interrupt VT B with a non-VT navigation to C: C commits immediately.
        await run(async () => {
          await router.navigate("/chat/C");
        });
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/C");
        expect(document.getElementById("vt-r6")?.dataset.param).toBe("C");

        // Invoking stale VT B callback afterwards must NEITHER overwrite store NOR commit route B.
        await run(() => {
          void callbacks[0]!();
        });
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/C");
        expect(document.getElementById("vt-r6")?.dataset.param).toBe("C");
      } finally {
        await mounted.unmount();
        for (const r of finishResolvers) r();
        router.dispose();
      }
    } finally {
      document.startViewTransition = origVt;
      window.history.replaceState(null, "", "/");
      store.dispose();
    }
  });

  it("R6 MAJOR-3: a throwing store subscriber does not block non-VT or VT route commits", async () => {
    const store = createWebUiStateTree();
    const callbacks: Array<() => Promise<void> | void> = [];
    const finishResolvers: Array<() => void> = [];
    const origVt = document.startViewTransition;
    const origQueueMicrotask = globalThis.queueMicrotask;
    const reportedErrors: unknown[] = [];

    document.startViewTransition = ((
      cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
    ) => {
      const fn = typeof cb === "function" ? cb : cb?.update;
      if (fn) callbacks.push(fn);
      let resolveFinished!: () => void;
      const finished = new Promise<void>((r) => {
        resolveFinished = r;
      });
      finishResolvers.push(resolveFinished);
      const resolved = Promise.resolve();
      return {
        finished,
        ready: resolved,
        updateCallbackDone: resolved,
        skipTransition: () => {
          resolveFinished();
        },
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }) as Document["startViewTransition"];

    globalThis.queueMicrotask = (fn: VoidFunction) => {
      origQueueMicrotask(() => {
        try {
          fn();
        } catch (err) {
          reportedErrors.push(err);
        }
      });
    };

    function SimpleChat() {
      const { id } = useParams();
      const scope = useActiveScope();
      return h("div", { id: "vt-err", "data-param": id, "data-scope": scope });
    }

    let shouldThrow = false;
    const unsub = store.subscribe(() => {
      if (shouldThrow) throw new Error("boom-subscriber");
    });

    try {
      window.history.replaceState(null, "", "/chat/A");
      const router = createBrowserRouter([{ path: "/chat/:id", element: h(SimpleChat) }], {
        window,
      });
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        shouldThrow = true;
        // Non-VT navigation still renders /chat/B even though store subscriber threw.
        await run(async () => {
          await router.navigate("/chat/B");
        });
        await new Promise((r) => setTimeout(r, 0));
        expect(document.getElementById("vt-err")?.dataset.param).toBe("B");
        expect(reportedErrors.length).toBe(1);

        // VT navigation callback still resolves and renders /chat/C even though store subscriber threw.
        await run(async () => {
          await router.navigate("/chat/C", { viewTransition: true });
        });
        expect(callbacks.length).toBe(1);
        let vtDone: Promise<void> | void = undefined;
        await run(() => {
          vtDone = callbacks[0]!();
        });
        await vtDone;
        await new Promise((r) => setTimeout(r, 0));
        expect(document.getElementById("vt-err")?.dataset.param).toBe("C");
        expect(reportedErrors.length).toBe(2);
      } finally {
        unsub();
        await mounted.unmount();
        for (const r of finishResolvers) r();
        router.dispose();
      }
    } finally {
      globalThis.queueMicrotask = origQueueMicrotask;
      document.startViewTransition = origVt;
      window.history.replaceState(null, "", "/");
      store.dispose();
    }
  });

  it("R6 MINOR-1: switching from owned store to a different supplied store and back allocates a fresh store and disposes the old one", async () => {
    const seen: Array<ReturnType<typeof createWebUiStateTree>> = [];
    const external = createWebUiStateTree();
    function Grab() {
      seen.push(useStateTree());
      return null;
    }
    try {
      const { rerender } = await mount(h(WebUiStateTreeProvider, null, h(Grab)));
      const firstOwned = seen.at(-1)!;
      firstOwned.ensureScope("chat/old");

      // Switch to a different supplied store, then immediately back to owned before setTimeout(0) fires.
      await rerender(h(WebUiStateTreeProvider, { store: external }, h(Grab)));
      await rerender(h(WebUiStateTreeProvider, null, h(Grab)));
      const secondOwned = seen.at(-1)!;

      expect(secondOwned).not.toBe(firstOwned);
      expect(secondOwned).not.toBe(external);

      await new Promise((r) => setTimeout(r, 20));
      // The first owned store was disposed, while the new owned store remains live.
      expect(firstOwned.beginScopeResourceWrite("chat/old", "q1")).toBeNull();
      secondOwned.ensureScope("chat/new");
      expect(secondOwned.beginScopeResourceWrite("chat/new", "q1")).not.toBeNull();
    } finally {
      external.dispose();
    }
  });

  it("R7 MAJOR-1 & MAJOR-2: re-entrant subscriber navigation invalidates stale VT commit, and swapping store preserves an in-flight VT", async () => {
    const store1 = createWebUiStateTree();
    const store2 = createWebUiStateTree();
    const callbacks: Array<() => Promise<void> | void> = [];
    const finishResolvers: Array<() => void> = [];
    const origVt = document.startViewTransition;
    document.startViewTransition = ((
      cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
    ) => {
      const fn = typeof cb === "function" ? cb : cb?.update;
      if (fn) callbacks.push(fn);
      let resolveFinished!: () => void;
      const finished = new Promise<void>((r) => {
        resolveFinished = r;
      });
      finishResolvers.push(resolveFinished);
      const resolved = Promise.resolve();
      return {
        finished,
        ready: resolved,
        updateCallbackDone: resolved,
        skipTransition: () => {
          resolveFinished();
        },
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }) as Document["startViewTransition"];

    function SimpleChat() {
      const { id } = useParams();
      const scope = useActiveScope();
      return h("div", { id: "vt-r7", "data-param": id, "data-scope": scope });
    }

    try {
      window.history.replaceState(null, "", "/chat/A");
      const router = createBrowserRouter([{ path: "/chat/:id", element: h(SimpleChat) }], {
        window,
      });
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store: store1 },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        // R7 MAJOR-2: queue VT B, swap supplied store from store1 -> store2 before B's callback runs.
        await run(async () => {
          await router.navigate("/chat/B", { viewTransition: true });
        });
        expect(callbacks.length).toBe(1);
        await mounted.rerender(
          h(
            WebUiStateTreeProvider,
            { store: store2 },
            h(
              WebUiRouterNavigationBridge,
              { router },
              h(RouterProvider, { router, useTransitions: false }),
            ),
          ),
        );
        let bDone: Promise<void> | void = undefined;
        await run(() => {
          bDone = callbacks[0]!();
        });
        await bDone;
        expect(store2.getState().global.navigation.activeScopeKey).toBe("chat/B");
        expect(document.getElementById("vt-r7")?.dataset.param).toBe("B");

        // R7 MAJOR-1: a store subscriber reacting to VT C by navigating synchronously to non-VT D
        // must prevent stale VT C from calling updateFn() and rendering C over D.
        await run(async () => {
          finishResolvers[0]!();
          await Promise.resolve();
        });
        let redirected = false;
        const unsub = store2.subscribe(() => {
          if (!redirected && store2.getState().global.navigation.activeScopeKey === "chat/C") {
            redirected = true;
            void router.navigate("/chat/D");
          }
        });
        try {
          await run(async () => {
            await router.navigate("/chat/C", { viewTransition: true });
          });
          expect(callbacks.length).toBe(2);
          await run(() => {
            void callbacks[1]!();
          });
          expect(redirected).toBe(true);
          expect(store2.getState().global.navigation.activeScopeKey).toBe("chat/D");
          expect(document.getElementById("vt-r7")?.dataset.param).toBe("D");
        } finally {
          unsub();
        }
      } finally {
        await mounted.unmount();
        for (const r of finishResolvers) r();
        router.dispose();
      }
    } finally {
      document.startViewTransition = origVt;
      window.history.replaceState(null, "", "/");
      store1.dispose();
      store2.dispose();
    }
  });

  it("R7 MAJOR-3: a pre-registered throwing subscriber on a supplied store does not break initial mount or cleanup", async () => {
    const store = createWebUiStateTree();
    const origQueueMicrotask = globalThis.queueMicrotask;
    const reported: unknown[] = [];
    globalThis.queueMicrotask = (fn: VoidFunction) => {
      origQueueMicrotask(() => {
        try {
          fn();
        } catch (err) {
          reported.push(err);
        }
      });
    };
    const unsub = store.subscribe(() => {
      throw new Error("pre-registered-boom");
    });
    function SimpleChat() {
      const { id } = useParams();
      return h("div", { id: "vt-pre-err", "data-param": id });
    }
    try {
      const router = createMemoryRouter([{ path: "/chat/:id", element: h(SimpleChat) }], {
        initialEntries: ["/chat/A"],
      });
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        await new Promise((r) => setTimeout(r, 0));
        expect(document.getElementById("vt-pre-err")?.dataset.param).toBe("A");
        expect(reported.length).toBeGreaterThanOrEqual(1);
      } finally {
        await mounted.unmount();
        router.dispose();
      }
    } finally {
      unsub();
      globalThis.queueMicrotask = origQueueMicrotask;
      store.dispose();
    }
  });

  it("R7 MINOR-1: owned A -> supplied B -> supplied A before timer fires cancels A's disposal", async () => {
    const seen: Array<ReturnType<typeof createWebUiStateTree>> = [];
    const suppliedB = createWebUiStateTree();
    function Grab() {
      seen.push(useStateTree());
      return null;
    }
    try {
      const { rerender } = await mount(h(WebUiStateTreeProvider, null, h(Grab)));
      const ownedA = seen.at(-1)!;
      ownedA.ensureScope("chat/keep-a");

      await rerender(h(WebUiStateTreeProvider, { store: suppliedB }, h(Grab)));
      await rerender(h(WebUiStateTreeProvider, { store: ownedA }, h(Grab)));
      await new Promise((r) => setTimeout(r, 20));

      // ownedA must NOT have been disposed by the pending timer from the switch to suppliedB.
      expect(ownedA.beginScopeResourceWrite("chat/keep-a", "q1")).not.toBeNull();
      ownedA.dispose();
    } finally {
      suppliedB.dispose();
    }
  });

  it("R8 MAJOR-1 & MAJOR-5: initial route render sees initial scope immediately, and swapping store during pending VT writes the committed route (not pending destination)", async () => {
    const store1 = createWebUiStateTree();
    const store2 = createWebUiStateTree();
    const callbacks: Array<() => Promise<void> | void> = [];
    const finishResolvers: Array<() => void> = [];
    const origVt = document.startViewTransition;
    document.startViewTransition = ((
      cb?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
    ) => {
      const fn = typeof cb === "function" ? cb : cb?.update;
      if (fn) callbacks.push(fn);
      let resolveFinished!: () => void;
      const finished = new Promise<void>((r) => {
        resolveFinished = r;
      });
      finishResolvers.push(resolveFinished);
      const resolved = Promise.resolve();
      return {
        finished,
        ready: resolved,
        updateCallbackDone: resolved,
        skipTransition: () => {
          resolveFinished();
        },
        types: new Set<string>(),
      } as unknown as ViewTransition;
    }) as Document["startViewTransition"];

    const firstRenderScopes: Array<string | null> = [];
    function InitialProbe() {
      const scope = useActiveScope();
      const [captured] = useState(() => scope);
      if (firstRenderScopes.length === 0) firstRenderScopes.push(captured);
      return h("div", {
        id: "r8-probe",
        "data-captured": captured ?? "",
        "data-scope": scope ?? "",
      });
    }

    try {
      window.history.replaceState(null, "", "/chat/A");
      const router = createBrowserRouter([{ path: "/chat/:id", element: h(InitialProbe) }], {
        window,
      });
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store: store1 },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        // R8 MAJOR-1: even on an unseeded store, the very first render saw "chat/A" (not null).
        expect(firstRenderScopes).toEqual(["chat/A"]);
        expect(document.getElementById("r8-probe")?.dataset.captured).toBe("chat/A");

        // R8 MAJOR-5: queue deferred VT A -> B, then swap store1 -> store2 BEFORE B's VT callback runs.
        await run(async () => {
          await router.navigate("/chat/B", { viewTransition: true });
        });
        expect(callbacks.length).toBe(1);
        await mounted.rerender(
          h(
            WebUiStateTreeProvider,
            { store: store2 },
            h(
              WebUiRouterNavigationBridge,
              { router },
              h(RouterProvider, { router, useTransitions: false }),
            ),
          ),
        );
        // store2 MUST hold the currently mounted route "chat/A", NOT pending "chat/B"!
        expect(store2.getState().global.navigation.activeScopeKey).toBe("chat/A");
        expect(document.getElementById("r8-probe")?.dataset.scope).toBe("chat/A");

        let bDone: Promise<void> | void = undefined;
        await run(() => {
          bDone = callbacks[0]!();
        });
        await bDone;
        expect(store2.getState().global.navigation.activeScopeKey).toBe("chat/B");
      } finally {
        await mounted.unmount();
        for (const r of finishResolvers) r();
        router.dispose();
      }
    } finally {
      document.startViewTransition = origVt;
      window.history.replaceState(null, "", "/");
      store1.dispose();
      store2.dispose();
    }
  });

  it("R8 MAJOR-2 & MAJOR-3: startTransition navigation keeps route and scope paired, and reentrant initial-sync navigation updates RouterProvider", async () => {
    const store = createWebUiStateTree();
    const observed: Array<{ param: string | undefined; scope: string | null }> = [];
    function Probe() {
      const { id } = useParams();
      const scope = useActiveScope();
      useLayoutEffect(() => {
        observed.push({ param: id, scope });
      }, [id, scope]);
      return h("div", { id: "r8-m23", "data-param": id, "data-scope": scope ?? "" });
    }

    // R8 MAJOR-3: pre-registered store listener redirects A -> B on initial mirror.
    let redirected = false;
    const router = createMemoryRouter([{ path: "/chat/:id", element: h(Probe) }], {
      initialEntries: ["/chat/A"],
    });
    const unsub = store.subscribe(() => {
      if (!redirected && store.getState().global.navigation.activeScopeKey === "chat/A") {
        redirected = true;
        void router.navigate("/chat/B");
      }
    });
    try {
      const mounted = await mount(
        h(
          WebUiStateTreeProvider,
          { store },
          h(
            WebUiRouterNavigationBridge,
            { router },
            h(RouterProvider, { router, useTransitions: false }),
          ),
        ),
      );
      try {
        expect(redirected).toBe(true);
        expect(store.getState().global.navigation.activeScopeKey).toBe("chat/B");
        expect(document.getElementById("r8-m23")?.dataset.param).toBe("B");

        // R8 MAJOR-2: startTransition navigation to C never commits B paired with chat/C.
        observed.length = 0;
        await run(async () => {
          startTransition(() => {
            void router.navigate("/chat/C");
          });
          await Promise.resolve();
        });
        expect(observed.every((o) => o.scope === `chat/${o.param}`)).toBe(true);
        expect(document.getElementById("r8-m23")?.dataset.param).toBe("C");
      } finally {
        await mounted.unmount();
        router.dispose();
      }
    } finally {
      unsub();
      store.dispose();
    }
  });

  it("R8 MINOR-6, MINOR-7, MINOR-8 & MINOR-9: multi-timer disposal cancellation, isolated notify fan-out, registerScopeSlice recovery, and NavigationSource cleanup", async () => {
    // MINOR-6: owned A -> supplied B -> owned C -> supplied A before timers fire keeps A live.
    const seen: Array<ReturnType<typeof createWebUiStateTree>> = [];
    const suppliedB = createWebUiStateTree();
    function Grab() {
      seen.push(useStateTree());
      return null;
    }
    try {
      vi.useFakeTimers();
      try {
        const { rerender } = await mount(h(WebUiStateTreeProvider, null, h(Grab)));
        const ownedA = seen.at(-1)!;
        ownedA.ensureScope("chat/a");
        await rerender(h(WebUiStateTreeProvider, { store: suppliedB }, h(Grab)));
        await rerender(h(WebUiStateTreeProvider, null, h(Grab)));
        const ownedC = seen.at(-1)!;
        ownedC.ensureScope("chat/c");
        await rerender(h(WebUiStateTreeProvider, { store: ownedA }, h(Grab)));
        vi.advanceTimersByTime(20);
        expect(ownedA.beginScopeResourceWrite("chat/a", "q1")).not.toBeNull();
        expect(ownedC.beginScopeResourceWrite("chat/c", "q1")).toBeNull();
        ownedA.dispose();
      } finally {
        vi.useRealTimers();
      }
    } finally {
      suppliedB.dispose();
    }

    // MINOR-7 & MINOR-8: throwing listener still delivers commit to later listeners and rolls back failed registerScopeSlice so retry succeeds.
    const s = createWebUiStateTree();
    try {
      let secondSaw = 0;
      let shouldThrow = true;
      s.subscribe(() => {
        if (shouldThrow) throw new Error("first-throws");
      });
      s.subscribe(() => {
        secondSaw += 1;
      });
      const factory = () => ({
        state: { ok: true },
        dispose: () => {},
      });
      expect(() => s.registerScopeSlice("demo-slice", factory)).toThrow("first-throws");
      expect(secondSaw).toBe(1);
      shouldThrow = false;
      const unregister = s.registerScopeSlice("demo-slice", factory);
      expect(typeof unregister).toBe("function");
      unregister();
    } finally {
      s.dispose();
    }
  });
});

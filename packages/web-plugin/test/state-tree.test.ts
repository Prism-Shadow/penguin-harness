/**
 * The L1 Web UI state tree's store, against the invariants the tree exists to keep:
 *
 * - The URL alone decides the navigation: a scope hydrating, a resource write, a slice update
 *   or a draft edit never touches `global.navigation` — proven by reference, not by value.
 * - A resource write targets its own `(scopeKey, qid)` slot: a slow answer addressed at the
 *   scope the user already left updates that scope cleanly, and the scope the user is on —
 *   its data and its subscribers — does not hear about it.
 * - Scopes stay warm up to `maxScopes`, least recently used first, and the scope the URL
 *   points at is never evicted.
 * - A plugin slice builds its per-scope state on demand, notifies only the selectors reading
 *   it, and disposes when its factory is unregistered or its scope is evicted — once, and even
 *   when a subscriber throws.
 * - A resource request carries a write token: a slow answer whose scope was evicted and
 *   reopened, or whose slot a newer request took, is rejected and never overwrites fresh
 *   data.
 * - The registry epoch tracks the scopes and slice factories, and `subscribe` hears it move.
 * - Keyed records carry no `Object.prototype`, so a key like `"constructor"` is only a key.
 * - The transport models one connection to the current entry server — four statuses, no
 *   per-server map — and keeps the subscription registry's events beside the state.
 * - Unsent view drafts survive switching between scopes.
 *
 * Every suite drives the store the way the app does — writes through the named slots, reads
 * through selectors — with a test clock for the `updatedAt` stamps.
 */
import { describe, expect, it, vi } from "vitest";
import { createWebUiStateTree, shallowEqual } from "../src/state-tree/store";
import type {
  CreateWebUiStateTreeOptions,
  ResourcePatch,
  ScopeSliceContext,
  TransportEvent,
} from "../src/state-tree/types";

/** A store with a clock that ticks once per stamped write, so `updatedAt` is monotonic. */
function treeWithClock(options: CreateWebUiStateTreeOptions = {}) {
  let ticks = 0;
  return { tree: createWebUiStateTree({ now: () => (ticks += 1), ...options }) };
}

describe("navigation stays mirrored from the URL alone", () => {
  it("a scope's hydration, resources, slices and the view never mutate the navigation", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA", { dimensions: { family: "chat" } });
    const navigation = tree.getState().global.navigation;

    tree.setScopeDescriptor("scopeA", { status: "hydrating" });
    tree.setScopeResource("scopeA", "q1", { status: "loading" });
    tree.setScopeResource("scopeA", "q1", {
      status: "ready",
      data: { text: "hi" },
      kind: "session",
    });
    const unregister = tree.registerScopeSlice("probe", () => ({ state: 0 }));
    tree.getScopeSlice("scopeA", "probe");
    tree.setScopeSliceState("scopeA", "probe", (n) => (n as number) + 1);
    tree.setPane("main", { activeTabId: "t1" });
    tree.setDraft("q1", { text: "unsent" });
    tree.setOverlays({ commandPaletteOpen: true });
    tree.touchScope("scopeA");

    expect(tree.getState().global.navigation).toBe(navigation);
    unregister();
    expect(tree.getState().global.navigation).toBe(navigation);
  });

  it("only setNavigation writes the navigation", () => {
    const { tree } = treeWithClock();
    tree.setNavigation({ pathname: "/chat/abc", activeScopeKey: "chat/abc", activeView: "chat" });
    expect(tree.getState().global.navigation).toMatchObject({
      pathname: "/chat/abc",
      activeScopeKey: "chat/abc",
      activeView: "chat",
      activeResourceQid: null,
    });
  });
});

describe("a resource write targets its own slot", () => {
  it("a slow write for the scope the user left lands there and spares the active scope", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.ensureScope("scopeB");
    tree.setScopeResource("scopeA", "q1", { status: "loading", kind: "session" });
    tree.setScopeResource("scopeB", "q2", { status: "loading", kind: "session" });

    const scopeB = tree.getState().scopes["scopeB"]!;
    const scopeBResources = scopeB.resources;
    const scopeBEntry = scopeBResources.get("q2")!;

    // The user has moved to scopeB by now; the answer for (scopeA, q1) arrives.
    tree.setNavigation({ activeScopeKey: "scopeB" });
    const navigation = tree.getState().global.navigation;
    let scopeBNotifications = 0;
    const unsubscribeB = tree.subscribeSelector(
      (state) => state.scopes["scopeB"]?.resources.get("q2"),
      () => {
        scopeBNotifications += 1;
      },
    );
    const applied = tree.setScopeResource("scopeA", "q1", {
      status: "ready",
      data: { rounds: [1, 2] },
    });

    expect(applied).toBe(true);
    expect(tree.getState().scopes["scopeA"]?.resources.get("q1")).toMatchObject({
      status: "ready",
      kind: "session",
      data: { rounds: [1, 2] },
    });
    // The active scope's slot is the same entry, in the same map, under the same scope:
    expect(tree.getState().scopes["scopeB"]?.resources.get("q2")).toBe(scopeBEntry);
    expect(tree.getState().scopes["scopeB"]?.resources).toBe(scopeBResources);
    expect(tree.getState().scopes["scopeB"]).toBe(scopeB);
    // ...and nothing about it reached the navigation or the scopeB subscriber:
    expect(tree.getState().global.navigation).toBe(navigation);
    expect(scopeBNotifications).toBe(0);
    unsubscribeB();
  });

  it("a write for a scope that does not exist is dropped unless asked to create", () => {
    const { tree } = treeWithClock();
    expect(tree.setScopeResource("ghost", "q1", { status: "ready", data: 1 })).toBe(false);
    expect(tree.getState().scopes["ghost"]).toBeUndefined();
    expect(
      tree.setScopeResource("ghost", "q1", { status: "ready", data: 1 }, { create: true }),
    ).toBe(true);
    expect(tree.getState().scopes["ghost"]?.resources.get("q1")).toMatchObject({
      qid: "q1",
      status: "ready",
      data: 1,
    });
  });

  it("a created entry fills its defaults; a merge keeps fields the patch leaves undefined", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.setScopeResource("scopeA", "q1", { kind: "session", status: "loading", etag: "e1" });
    const first = tree.getState().scopes["scopeA"]?.resources.get("q1");
    expect(first).toMatchObject({
      qid: "q1",
      kind: "session",
      status: "loading",
      etag: "e1",
      error: null,
      lastEventId: null,
    });

    tree.setScopeResource("scopeA", "q1", { status: "ready", data: 42, etag: undefined });
    const second = tree.getState().scopes["scopeA"]?.resources.get("q1");
    expect(second).toMatchObject({ kind: "session", etag: "e1", status: "ready", data: 42 });
    expect(second!.updatedAt).toBeGreaterThan(first!.updatedAt);

    tree.removeScopeResource("scopeA", "q1");
    expect(tree.getState().scopes["scopeA"]?.resources.has("q1")).toBe(false);
  });
});

describe("scopes stay warm up to maxScopes", () => {
  it("evicts least recently used first and never the active scope", () => {
    const { tree } = treeWithClock({ maxScopes: 3 });
    tree.ensureScope("s1");
    tree.ensureScope("s2");
    tree.ensureScope("s3");
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["s1", "s2", "s3"]);

    tree.setNavigation({ activeScopeKey: "s3" });
    tree.ensureScope("s4"); // 4 > 3: s1 is the least recently used non-active scope
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["s2", "s3", "s4"]);

    // A write keeps a scope warm: s2 was just touched, so the next eviction takes s4 —
    // s3 is the active scope and is protected.
    tree.setScopeResource("s2", "q", { status: "ready", data: 1 });
    tree.ensureScope("s5");
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["s2", "s3", "s5"]);
    expect(tree.getState().scopes["s2"]?.resources.get("q")).toMatchObject({ data: 1 });

    // touchScope marks use without writing anything:
    tree.touchScope("s2");
    tree.ensureScope("s6");
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["s2", "s3", "s6"]);
  });

  it("the active scope survives evictions even when it is the oldest", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    tree.ensureScope("old");
    tree.setNavigation({ activeScopeKey: "old" });
    tree.ensureScope("mid");
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["mid", "old"]);
    tree.ensureScope("new");
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["new", "old"]);
  });

  it("rejects an unusable bound", () => {
    expect(() => createWebUiStateTree({ maxScopes: 0 })).toThrow(/maxScopes/);
    expect(() => createWebUiStateTree({ maxScopes: 1.5 })).toThrow(/maxScopes/);
  });

  it("ensureScope hands back the descriptor and fills the defaults", () => {
    const { tree } = treeWithClock();
    const descriptor = tree.ensureScope("scopeA", { dimensions: { family: "chat", id: "abc" } });
    expect(descriptor).toMatchObject({
      scopeKey: "scopeA",
      dimensions: { family: "chat", id: "abc" },
      status: "idle",
      capabilities: null,
      varyBy: [],
      error: null,
    });
    expect(tree.ensureScope("scopeA")).toBe(descriptor);
  });
});

describe("plugin slices", () => {
  it("builds per-scope state on demand, once per scope, with the scope's context", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA", { dimensions: { family: "machines" } });
    tree.ensureScope("scopeB");
    const built: string[] = [];
    const contexts: ScopeSliceContext[] = [];
    tree.registerScopeSlice("machines", (context) => {
      built.push(context.scopeKey);
      contexts.push(context);
      return { state: { machines: [] as string[], scope: context.scopeKey } };
    });

    const first = tree.getScopeSlice<{ machines: string[]; scope: string }>("scopeA", "machines");
    expect(first).toMatchObject({ scope: "scopeA" });
    expect(tree.getScopeSlice("scopeA", "machines")).toBe(first);
    expect(built).toEqual(["scopeA"]);
    expect(contexts[0]?.descriptor.dimensions).toMatchObject({ family: "machines" });
    expect(tree.getScopeSlice("scopeB", "machines")).toMatchObject({ scope: "scopeB" });
    expect(built).toEqual(["scopeA", "scopeB"]);
  });

  it("notifies only the selectors reading the slice that changed", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.ensureScope("scopeB");
    tree.registerScopeSlice("probe", () => ({ state: { count: 0 } }));
    // Both slices are opened before subscribing, so the subscriptions read the initial
    // state and only real changes fire:
    tree.getScopeSlice("scopeA", "probe");
    tree.getScopeSlice("scopeB", "probe");
    const updatesA: number[] = [];
    const updatesB: number[] = [];
    const unsubscribeA = tree.subscribeSelector(
      (state) => state.scopes["scopeA"]?.slices["probe"],
      (slice) => updatesA.push((slice as { count: number }).count),
    );
    const unsubscribeB = tree.subscribeSelector(
      (state) => state.scopes["scopeB"]?.slices["probe"],
      (slice) => updatesB.push((slice as { count: number }).count),
    );

    tree.setScopeSliceState<{ count: number }>("scopeA", "probe", (prev) => ({
      count: prev.count + 1,
    }));
    expect(updatesA).toEqual([1]);
    expect(updatesB).toEqual([]);

    tree.setScopeSliceState<{ count: number }>("scopeB", "probe", (prev) => ({
      count: prev.count + 5,
    }));
    expect(updatesA).toEqual([1]);
    expect(updatesB).toEqual([5]);
    unsubscribeA();
    unsubscribeB();
  });

  it("unregisters cleanly: every instance disposed, state stripped, factory gone", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.ensureScope("scopeB");
    const disposed: string[] = [];
    const unregister = tree.registerScopeSlice("probe", (context) => ({
      state: 0,
      dispose: () => disposed.push(context.scopeKey),
    }));
    tree.getScopeSlice("scopeA", "probe");
    tree.getScopeSlice("scopeB", "probe");

    unregister();
    expect(disposed).toEqual(["scopeA", "scopeB"]);
    expect(tree.getState().scopes["scopeA"]?.slices["probe"]).toBeUndefined();
    expect(tree.getScopeSlice("scopeA", "probe")).toBeUndefined();
    // ...and the id is free again:
    expect(() => tree.registerScopeSlice("probe", () => ({ state: 0 }))).not.toThrow();
  });

  it("evicting a scope disposes the slices it carried, and the active one is safe", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    const disposed: string[] = [];
    tree.registerScopeSlice("probe", (context) => ({
      state: 0,
      dispose: () => disposed.push(context.scopeKey),
    }));
    tree.setNavigation({ activeScopeKey: "active" });
    tree.ensureScope("oldest");
    tree.getScopeSlice("oldest", "probe");
    tree.ensureScope("newer");
    tree.getScopeSlice("newer", "probe");
    tree.ensureScope("fresh"); // 3 > 2: "oldest" is the least recently used scope; the active one is not in it
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["fresh", "newer"]);
    expect(disposed).toEqual(["oldest"]);
    expect(tree.getState().scopes["fresh"]?.slices["probe"]).toBeUndefined();
    // "fresh" exists and the factory is still registered, so its slice builds on demand:
    expect(tree.getScopeSlice("fresh", "probe")).toBe(0);
  });

  it("a double registration throws", () => {
    const { tree } = treeWithClock();
    const unregister = tree.registerScopeSlice("probe", () => ({ state: 0 }));
    expect(() => tree.registerScopeSlice("probe", () => ({ state: 0 }))).toThrow(/probe/);
    unregister();
    expect(() => tree.registerScopeSlice("probe", () => ({ state: 0 }))).not.toThrow();
  });
});

describe("the transport is one connection to the current entry server", () => {
  it("walks connecting → connected → reconnecting → offline for one server", () => {
    const { tree } = treeWithClock();
    expect(tree.getState().global.transport).toMatchObject({
      status: "connecting",
      currentServerId: null,
      rttMs: null,
      protocolVersion: null,
      lastError: null,
    });

    tree.setTransport({
      status: "connected",
      currentServerId: "srv-1",
      rttMs: 12,
      protocolVersion: "amsp/1",
    });
    expect(tree.getState().global.transport).toMatchObject({
      status: "connected",
      currentServerId: "srv-1",
      rttMs: 12,
    });

    tree.setTransport({ status: "reconnecting", lastError: "socket closed" });
    expect(tree.getState().global.transport).toMatchObject({
      status: "reconnecting",
      currentServerId: "srv-1",
      lastError: "socket closed",
    });

    tree.setTransport({ status: "offline" });
    expect(tree.getState().global.transport).toMatchObject({
      status: "offline",
      currentServerId: "srv-1",
    });

    // A new server takes over only through the same single slot:
    tree.setTransport({
      status: "connected",
      currentServerId: "srv-2",
      lastError: null,
      protocolVersion: null,
      rttMs: null,
    });
    expect(tree.getState().global.transport).toMatchObject({
      status: "connected",
      currentServerId: "srv-2",
    });
  });

  it("carries no per-server map: the state's own fields are the whole story", () => {
    const { tree } = treeWithClock();
    expect(Object.keys(tree.getState().global.transport).sort()).toEqual([
      "currentServerId",
      "lastError",
      "protocolVersion",
      "rttMs",
      "status",
    ]);
  });

  it("the subscription registry receives published events and stops after unsubscribe", () => {
    const { tree } = treeWithClock();
    const events: TransportEvent[] = [];
    const unsubscribe = tree.onTransportEvent((event) => events.push(event));
    tree.publishTransportEvent("subscribe", { qid: "q1" });
    tree.publishTransportEvent("handover");
    expect(events).toEqual([
      { topic: "subscribe", payload: { qid: "q1" }, at: expect.any(Number) },
      { topic: "handover", payload: undefined, at: expect.any(Number) },
    ]);
    unsubscribe();
    tree.publishTransportEvent("nothing");
    expect(events).toHaveLength(2);
  });
});

describe("view drafts survive scope switches", () => {
  it("an unsent draft stays put while scopes come and go", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.setDraft("q1", { text: "unsent", attachments: [{ id: "a1" }] });
    const draft = tree.getState().view.drafts["q1"];
    expect(draft).toMatchObject({
      text: "unsent",
      attachments: [{ id: "a1" }],
      scrollAnchor: null,
    });

    // The user works in another scope; the draft is the view's, not the scope's:
    tree.ensureScope("scopeB");
    tree.setNavigation({ activeScopeKey: "scopeB" });
    tree.setScopeResource("scopeB", "q2", { status: "ready", data: 1 });
    expect(tree.getState().view.drafts["q1"]).toBe(draft);

    tree.setDraft("q1", { text: "edited" });
    const edited = tree.getState().view.drafts["q1"];
    expect(edited).toMatchObject({ text: "edited", attachments: [{ id: "a1" }] });
    expect(edited!.updatedAt).toBeGreaterThan(draft!.updatedAt);

    tree.removeDraft("q1");
    expect(tree.getState().view.drafts["q1"]).toBeUndefined();
  });
});

describe("subscriptions", () => {
  it("a selector fires only when its value really changed", () => {
    const { tree } = treeWithClock();
    const seen: unknown[] = [];
    const unsubscribe = tree.subscribeSelector(
      (state) => state.global.actor.loading,
      (loading) => seen.push(loading),
    );
    tree.setHostCapabilities({ desktopMode: true }); // a different region of the tree
    expect(seen).toEqual([]);
    tree.setActor({ loading: false });
    expect(seen).toEqual([false]);
    unsubscribe();
    tree.setActor({ loading: true });
    expect(seen).toEqual([false]);
  });

  it("an object-valued selector stands still under a custom equality", () => {
    const { tree } = treeWithClock();
    const calls = vi.fn();
    const unsubscribe = tree.subscribeSelector(
      (state) => ({
        loading: state.global.actor.loading,
        authenticated: state.global.actor.authenticated,
      }),
      calls,
      shallowEqual,
    );
    tree.setHostCapabilities({ desktopMode: true });
    expect(calls).not.toHaveBeenCalled();
    tree.setActor({ authenticated: true }); // the record changed: {loading, !authenticated} → {loading, authenticated}
    expect(calls).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("the global listener fires on every commit, and unsubscribes", () => {
    const { tree } = treeWithClock();
    const listener = vi.fn();
    const unsubscribe = tree.subscribe(listener);
    tree.setActor({ authenticated: true });
    tree.setActor({ authenticated: true }); // a write that changes nothing still commits
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    tree.setActor({ authenticated: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("the tree shares what a write did not touch", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.ensureScope("scopeB");
    tree.setDraft("q1", { text: "hi" });
    const before = tree.getState();
    tree.setScopeResource("scopeA", "q1", { status: "ready", data: 1 });
    const after = tree.getState();
    expect(after).not.toBe(before);
    expect(after.scopes["scopeA"]).not.toBe(before.scopes["scopeA"]);
    expect(after.scopes["scopeB"]).toBe(before.scopes["scopeB"]);
    expect(after.global).toBe(before.global);
    expect(after.view).toBe(before.view);
  });

  it("dispose empties the listeners and the slices", () => {
    const { tree } = treeWithClock();
    const disposed: string[] = [];
    tree.registerScopeSlice("probe", (context) => ({
      state: 0,
      dispose: () => disposed.push(context.scopeKey),
    }));
    tree.ensureScope("scopeA");
    tree.getScopeSlice("scopeA", "probe");
    const listener = vi.fn();
    tree.subscribe(listener);
    const events: TransportEvent[] = [];
    tree.onTransportEvent((event) => events.push(event));

    tree.dispose();
    expect(disposed).toEqual(["scopeA"]);
    tree.setActor({ authenticated: true });
    tree.publishTransportEvent("after");
    expect(listener).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe("write tokens keep a slow answer from clobbering fresh data", () => {
  it("a token-guarded write lands while its request is the newest one on its slot", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    const token = tree.beginScopeResourceWrite("scopeA", "q1");
    expect(token).not.toBeNull();
    expect(tree.setScopeResource("scopeA", "q1", { status: "loading" }, { token: token! })).toBe(
      true,
    );
    expect(tree.getState().scopes["scopeA"]?.resources.get("q1")?.status).toBe("loading");
  });

  it("a newer request for the same slot supersedes the older one's write", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    const first = tree.beginScopeResourceWrite("scopeA", "q1");
    const second = tree.beginScopeResourceWrite("scopeA", "q1");
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(tree.setScopeResource("scopeA", "q1", { data: "old" }, { token: first! })).toBe(false);
    expect(tree.setScopeResource("scopeA", "q1", { data: "new" }, { token: second! })).toBe(true);
    expect(tree.getState().scopes["scopeA"]?.resources.get("q1")?.data).toBe("new");
    // A token minted on another slot never lands here either:
    const other = tree.beginScopeResourceWrite("scopeA", "q2");
    expect(tree.setScopeResource("scopeA", "q1", { data: "cross" }, { token: other! })).toBe(false);
    expect(tree.getState().scopes["scopeA"]?.resources.get("q1")?.data).toBe("new");
  });

  it("a slow answer from an evicted-then-reopened scope never overwrites the reopened one", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    tree.setNavigation({ activeScopeKey: "active" });
    tree.ensureScope("victim");
    const stale = tree.beginScopeResourceWrite("victim", "q1");
    tree.ensureScope("filler");
    tree.ensureScope("third"); // 3 > 2: "victim" is the least recently used non-active scope
    expect(tree.getState().scopes["victim"]).toBeUndefined();
    tree.ensureScope("victim"); // reopened — a scope instance the stale token never minted on
    tree.setScopeResource("victim", "q1", { status: "ready", data: "fresh" });

    expect(tree.setScopeResource("victim", "q1", { data: "stale" }, { token: stale! })).toBe(false);
    expect(tree.getState().scopes["victim"]?.resources.get("q1")?.data).toBe("fresh");

    // A request minted on the reopened instance lands:
    const fresh = tree.beginScopeResourceWrite("victim", "q1");
    expect(tree.setScopeResource("victim", "q1", { data: "fresher" }, { token: fresh! })).toBe(
      true,
    );
    expect(tree.getState().scopes["victim"]?.resources.get("q1")?.data).toBe("fresher");
  });

  it("two slots' first requests never mint the same token", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.ensureScope("scopeB");
    const aQ1 = tree.beginScopeResourceWrite("scopeA", "q1");
    const aQ2 = tree.beginScopeResourceWrite("scopeA", "q2");
    const bQ1 = tree.beginScopeResourceWrite("scopeB", "q1");
    expect(aQ1).not.toBeNull();
    expect(aQ2).not.toBeNull();
    expect(bQ1).not.toBeNull();
    // The ids are the store's own monotonic counters: no two mints are equal, so no token of
    // one slot can ever be the token of another — the equal-counter collision two first
    // requests would mint under a per-slot counter is impossible.
    expect(aQ1).not.toEqual(aQ2);
    expect(aQ1).not.toEqual(bQ1);
    expect(aQ2).not.toEqual(bQ1);

    // scopeA/q1's first-request token on scopeA/q2 — the slot whose first request minted the
    // same-shaped counter under a per-slot scheme — is rejected, and the slot's own lands:
    expect(tree.setScopeResource("scopeA", "q2", { data: "cross" }, { token: aQ1! })).toBe(false);
    expect(tree.getState().scopes["scopeA"]?.resources.has("q2")).toBe(false);
    expect(tree.setScopeResource("scopeA", "q2", { data: "own" }, { token: aQ2! })).toBe(true);
    expect(tree.getState().scopes["scopeA"]?.resources.get("q2")?.data).toBe("own");
    // And the same across scopes:
    expect(tree.setScopeResource("scopeB", "q1", { data: "cross" }, { token: aQ1! })).toBe(false);
    expect(tree.getState().scopes["scopeB"]?.resources.has("q1")).toBe(false);
  });

  it("eviction drops a scope's token metadata; the reopened one mints what nothing minted before", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    tree.setNavigation({ activeScopeKey: "active" });
    tree.ensureScope("victim");
    const stale = tree.beginScopeResourceWrite("victim", "q1");
    tree.ensureScope("filler");
    tree.ensureScope("third"); // 3 > 2: evicts "victim"
    expect(tree.getState().scopes["victim"]).toBeUndefined();
    // With the metadata gone, a vanished scope mints nothing:
    expect(tree.beginScopeResourceWrite("victim", "q1")).toBeNull();
    tree.ensureScope("victim"); // reopened — a new instance, ids the store never handed out
    const fresh = tree.beginScopeResourceWrite("victim", "q1");
    expect(fresh).not.toBeNull();
    // Monotonic across the eviction and the reopen: the fresh token's ids are strictly the
    // store's next ones, never the stale token's, so no delete can make them collide.
    expect(fresh).not.toEqual(stale);
    expect(fresh!.scopeEpoch).toBeGreaterThan(stale!.scopeEpoch);
    expect(fresh!.requestEpoch).toBeGreaterThan(stale!.requestEpoch);
    expect(tree.setScopeResource("victim", "q1", { data: "stale" }, { token: stale! })).toBe(false);
    expect(tree.setScopeResource("victim", "q1", { data: "fresh" }, { token: fresh! })).toBe(true);
    expect(tree.getState().scopes["victim"]?.resources.get("q1")?.data).toBe("fresh");
  });

  it("dispose clears the token metadata: a dead store mints no token", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.dispose();
    // The scope is still in the tree, but the store's bookkeeping is gone — nothing mints:
    expect(tree.beginScopeResourceWrite("scopeA", "q1")).toBeNull();
  });

  it("a vanished scope mints no token, and a stale token never creates one", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    tree.setNavigation({ activeScopeKey: "elsewhere" });
    expect(tree.beginScopeResourceWrite("ghost", "q1")).toBeNull();
    tree.ensureScope("doomed");
    const stale = tree.beginScopeResourceWrite("doomed", "q1");
    tree.ensureScope("a");
    tree.ensureScope("b"); // 3 > 2: evicts "doomed"
    expect(tree.getState().scopes["doomed"]).toBeUndefined();
    expect(
      tree.setScopeResource("doomed", "q1", { data: 1 }, { token: stale!, create: true }),
    ).toBe(false);
    expect(tree.getState().scopes["doomed"]).toBeUndefined();
  });

  it("the addressed qid stays authoritative: a patch never re-addresses the entry", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.setScopeResource("scopeA", "q1", { kind: "session", status: "loading" });
    // A JS caller can smuggle a qid past the type; the slot's address wins:
    tree.setScopeResource("scopeA", "q1", { qid: "hijacked", data: 1 } as ResourcePatch);
    const entry = tree.getState().scopes["scopeA"]?.resources.get("q1");
    expect(entry?.qid).toBe("q1");
    expect(entry?.data).toBe(1);
    expect(tree.getState().scopes["scopeA"]?.resources.has("hijacked")).toBe(false);
  });
});

describe("the registry epoch tracks scopes and slice factories", () => {
  it("moves when a scope or a factory comes or goes, and wakes the store's subscribers", () => {
    const { tree } = treeWithClock();
    const epochAtStart = tree.getRegistryEpoch();
    const wakes: number[] = [];
    tree.subscribe(() => wakes.push(tree.getRegistryEpoch()));

    const unregister = tree.registerScopeSlice("probe", () => ({ state: 0 }));
    expect(tree.getRegistryEpoch()).toBe(epochAtStart + 1);
    tree.ensureScope("scopeA");
    expect(tree.getRegistryEpoch()).toBe(epochAtStart + 2);
    // Opening a slice and writing a resource move neither the registry nor its epoch:
    tree.getScopeSlice("scopeA", "probe");
    tree.setScopeResource("scopeA", "q1", { data: 1 });
    expect(tree.getRegistryEpoch()).toBe(epochAtStart + 2);

    unregister();
    expect(tree.getRegistryEpoch()).toBe(epochAtStart + 3);
    // A factory registration commits no tree, yet the subscriber still hears it:
    expect(wakes).toContain(epochAtStart + 1);
    expect(wakes).toContain(epochAtStart + 3);
  });

  it("moves when a scope is evicted", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    const epochAtStart = tree.getRegistryEpoch();
    tree.ensureScope("s1");
    tree.ensureScope("s2");
    tree.ensureScope("s3"); // evicts s1
    expect(Object.keys(tree.getState().scopes).sort()).toEqual(["s2", "s3"]);
    expect(tree.getRegistryEpoch()).toBe(epochAtStart + 4);
  });
});

describe("unregistering a slice is one snapshot, disposed safely", () => {
  it("strips every scope in one commit and disposes each instance exactly once", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.ensureScope("scopeB");
    const disposed: string[] = [];
    const unregister = tree.registerScopeSlice("probe", (context) => ({
      state: 0,
      dispose: () => disposed.push(context.scopeKey),
    }));
    tree.getScopeSlice("scopeA", "probe");
    tree.getScopeSlice("scopeB", "probe");
    let commits = 0;
    tree.subscribe(() => {
      commits += 1;
    });

    unregister();
    expect(commits).toBe(1);
    expect(disposed).toEqual(["scopeA", "scopeB"]);
    expect(tree.getState().scopes["scopeA"]?.slices["probe"]).toBeUndefined();
    expect(tree.getState().scopes["scopeB"]?.slices["probe"]).toBeUndefined();
    unregister(); // a second call: nothing left to do, nothing disposed twice
    expect(commits).toBe(1);
    expect(disposed).toEqual(["scopeA", "scopeB"]);
  });

  it("disposes the instances even when a subscriber throws", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    const disposed: string[] = [];
    const unregister = tree.registerScopeSlice("probe", (context) => ({
      state: 0,
      dispose: () => disposed.push(context.scopeKey),
    }));
    tree.getScopeSlice("scopeA", "probe");
    tree.subscribe(() => {
      throw new Error("a subscriber threw");
    });

    expect(() => unregister()).toThrow("a subscriber threw");
    expect(disposed).toEqual(["scopeA"]);
    expect(tree.getState().scopes["scopeA"]?.slices["probe"]).toBeUndefined();
  });

  it("an old cleanup never unregisters a newer registration of the same function", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    const factory = () => ({ state: 0 });
    const first = tree.registerScopeSlice("probe", factory);
    first();
    const second = tree.registerScopeSlice("probe", factory);
    first(); // the stale cleanup: the newer registration stays
    expect(tree.getScopeSlice("scopeA", "probe")).toBe(0);
    second();
    expect(tree.getScopeSlice("scopeA", "probe")).toBeUndefined();
  });
});

describe("a slice updater that moves the store underneath is revalidated", () => {
  it("an updater that unregisters its own slice drops its result", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    const unregister = tree.registerScopeSlice("probe", () => ({ state: 0 }));
    tree.getScopeSlice("scopeA", "probe");

    expect(
      tree.setScopeSliceState<number>("scopeA", "probe", () => {
        unregister();
        return 1;
      }),
    ).toBe(true);
    expect(tree.getState().scopes["scopeA"]?.slices["probe"]).toBeUndefined();
    expect(tree.getScopeSlice("scopeA", "probe")).toBeUndefined();
  });

  it("an updater whose scope is evicted and reopened drops its result", () => {
    const tree = createWebUiStateTree({ maxScopes: 2 });
    tree.setNavigation({ activeScopeKey: "active" });
    tree.registerScopeSlice("probe", () => ({ state: 0 }));
    tree.ensureScope("victim");
    tree.getScopeSlice("victim", "probe");

    expect(
      tree.setScopeSliceState<number>("victim", "probe", (previous) => {
        tree.ensureScope("filler");
        tree.ensureScope("third"); // evicts "victim"
        tree.ensureScope("victim"); // reopened — a new generation
        return previous + 1;
      }),
    ).toBe(true);
    // The reopened scope is a new instance: the updater's result is not its state.
    expect(tree.getState().scopes["victim"]?.slices["probe"]).toBeUndefined();
  });
});

describe("keyed records carry no Object.prototype", () => {
  it("a scope, slice, draft or pane keyed like a prototype member is only ever a key", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("constructor");
    expect(Object.hasOwn(tree.getState().scopes, "constructor")).toBe(true);
    expect(tree.getState().scopes["constructor"]?.descriptor.scopeKey).toBe("constructor");
    expect(tree.getState().scopes["toString"]).toBeUndefined();

    tree.registerScopeSlice("constructor", () => ({ state: "slice" }));
    expect(tree.getScopeSlice("constructor", "constructor")).toBe("slice");
    expect(tree.setScopeSliceState<string>("constructor", "constructor", () => "changed")).toBe(
      true,
    );
    expect(tree.getState().scopes["constructor"]?.slices["constructor"]).toBe("changed");

    tree.setDraft("__proto__", { text: "hi" });
    expect(Object.hasOwn(tree.getState().view.drafts, "__proto__")).toBe(true);
    expect(tree.getState().view.drafts["__proto__"]?.text).toBe("hi");
    tree.removeDraft("__proto__");
    expect(Object.hasOwn(tree.getState().view.drafts, "__proto__")).toBe(false);

    tree.setPane("valueOf", { activeTabId: "t1" });
    expect(Object.hasOwn(tree.getState().view.panes, "valueOf")).toBe(true);
    expect(tree.getState().view.panes["valueOf"]?.activeTabId).toBe("t1");
  });

  it("a resource slot keyed like a prototype member lives in the slot's own map", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    tree.setScopeResource("scopeA", "constructor", { data: 1 });
    expect(tree.getState().scopes["scopeA"]?.resources.get("constructor")?.data).toBe(1);
    tree.removeScopeResource("scopeA", "constructor");
    expect(tree.getState().scopes["scopeA"]?.resources.has("constructor")).toBe(false);
  });
});

describe("the slice instance a store wraps", () => {
  it("a factory's frozen instance is never mutated: updates land on the store's copy", () => {
    const { tree } = treeWithClock();
    tree.ensureScope("scopeA");
    const disposed: string[] = [];
    const unregister = tree.registerScopeSlice("frozen", () =>
      Object.freeze({
        state: { n: 1 },
        dispose: () => {
          disposed.push("scopeA");
        },
      }),
    );

    expect(tree.getScopeSlice<{ n: number }>("scopeA", "frozen")).toEqual({ n: 1 });
    expect(
      tree.setScopeSliceState<{ n: number }>("scopeA", "frozen", (p) => ({ n: p.n + 1 })),
    ).toBe(true);
    expect(tree.getScopeSlice<{ n: number }>("scopeA", "frozen")).toEqual({ n: 2 });
    unregister();
    expect(disposed).toEqual(["scopeA"]);
  });
});

describe("shallow equality", () => {
  it("tells a missing field from an undefined one", () => {
    expect(shallowEqual({ a: undefined }, { b: undefined })).toBe(false);
    expect(shallowEqual({ a: undefined }, { a: undefined })).toBe(true);
    expect(shallowEqual({}, {})).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 1 })).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(shallowEqual([1, 2], [1, 2])).toBe(true);
    expect(shallowEqual([1, 2], [1, 2, 3])).toBe(false);
  });
});

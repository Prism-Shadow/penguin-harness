import { describe, expect, it, vi } from "vitest";
import {
  LiveParentUnavailableError,
  LiveTreeStore,
  createLiveTreeState,
  liveId,
  parseLiveId,
  type LiveNode,
} from "../src/live-tree/index.js";

function node(
  kind: "session" | "page" | "process" | "terminal",
  rawId: string,
  dispose: LiveNode["dispose"] = vi.fn(),
): LiveNode {
  return { id: liveId(kind, rawId), kind, dispose };
}

describe("LiveTreeStore", () => {
  it("attaches to persisted parents via parentCheck, rejects missing parents, and cleans empty buckets on detach", () => {
    const known = new Set(["s1"]);
    const state = createLiveTreeState();
    const tree = new LiveTreeStore(state);
    tree.registerParentCheck("session", (id) => {
      const sid = parseLiveId(id, "session");
      return sid !== null && known.has(sid);
    });

    expect(tree.isAvailable("session:s1")).toBe(true);
    expect(tree.isAvailable("session:missing")).toBe(false);

    const detach = tree.attach(node("terminal", "t1"), "session:s1");
    expect(state.children.get("session:s1")).toEqual(new Set(["terminal:t1"]));

    expect(() => tree.attach(node("terminal", "t2"), "session:missing")).toThrow(
      LiveParentUnavailableError,
    );

    detach();
    expect(state.children.has("session:s1")).toBe(false);
    expect(state.entries.has("terminal:t1")).toBe(false);
  });

  it("blocks new attachments while beginClose holds a barrier and disposes descendants post-order", async () => {
    const order: string[] = [];
    const tree = new LiveTreeStore();
    const page = node("page", "p1", () => void order.push("page:p1"));
    const session = node("session", "s1", () => void order.push("session:s1"));
    const proc = node("process", "bg1", () => void order.push("process:bg1"));
    const term = node("terminal", "t1", () => void order.push("terminal:t1"));

    tree.attach(page, null);
    tree.attach(session, page.id);
    tree.attach(proc, session.id);
    tree.attach(term, session.id);

    const releaseParent = tree.beginClose(page.id);
    const releaseChild = tree.beginClose(session.id);
    expect(tree.isClosing(page.id)).toBe(true);
    expect(tree.isClosing(session.id)).toBe(true);
    expect(tree.isAvailable(session.id)).toBe(false);

    expect(() => tree.attach(node("terminal", "t2"), session.id)).toThrow(
      LiveParentUnavailableError,
    );

    // Releasing the parent barrier alone does not reopen an independently closing child.
    releaseParent();
    expect(tree.isClosing(page.id)).toBe(false);
    expect(tree.isClosing(session.id)).toBe(true);

    await tree.closeChildren(page.id);
    releaseChild();
    expect(order).toEqual(["process:bg1", "terminal:t1", "session:s1"]);
  });

  it("reparents atomically and rejects cycles or closing targets", () => {
    const tree = new LiveTreeStore();
    const a = node("session", "a");
    const b = node("session", "b");
    const term = node("terminal", "t1");

    tree.attach(a, null);
    tree.attach(b, null);
    tree.attach(term, a.id);

    tree.reparent(term.id, b.id);
    expect(() => tree.reparent(b.id, term.id)).toThrow(LiveParentUnavailableError);

    const release = tree.beginClose(a.id);
    expect(() => tree.reparent(term.id, a.id)).toThrow(LiveParentUnavailableError);
    release();

    tree.reparent(term.id, null);
  });

  it("shares plain-data LiveTreeState across HMR generations with order-independent handoff", async () => {
    const sharedState = createLiveTreeState();
    const gen1 = new LiveTreeStore(sharedState);
    const gen2 = new LiveTreeStore(sharedState);

    const known = new Set(["s1"]);
    const unreg1 = gen1.registerParentCheck("session", (id) => {
      const sid = parseLiveId(id, "session");
      return sid !== null && known.has(sid);
    });
    const unreg2 = gen2.registerParentCheck("session", (id) => {
      const sid = parseLiveId(id, "session");
      return sid !== null && known.has(sid);
    });
    // Retired generation's cleanup must not remove successor's check.
    unreg1();

    const oldDispose = vi.fn();
    const newDispose = vi.fn();
    const oldDetach = gen1.attach(node("terminal", "t1", oldDispose), "session:s1");

    // Predecessor begins deleting s1; successor adopts t1 before predecessor detaches.
    const release = gen1.beginClose("session:s1");
    const newDetach = gen2.attach(node("terminal", "t1", newDispose), "session:s1", {
      allowClosing: true,
    });
    oldDetach();
    oldDetach();

    known.delete("s1");
    await gen1.closeChildren("session:s1");
    release();

    expect(oldDispose).not.toHaveBeenCalled();
    expect(newDispose).toHaveBeenCalledTimes(1);
    newDetach();
    unreg2();
  });
});

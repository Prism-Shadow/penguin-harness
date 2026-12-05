import { describe, expect, it, vi } from "vitest";
import {
  LiveParentUnavailableError,
  LiveTreeStore,
  isLiveParentUnavailableError,
  liveId,
  parseLiveId,
  type LiveNode,
} from "../src/live-tree/index.js";

function node(
  kind: "session" | "page" | "process" | "terminal",
  rawId: string,
  extra: Partial<LiveNode> = {},
): LiveNode {
  return {
    id: liveId(kind, rawId),
    kind,
    close: vi.fn(),
    ...extra,
  };
}

describe("LiveTreeStore", () => {
  it("resolves lazy anchors, prunes them when empty, and rejects missing parents", () => {
    const known = new Set(["s1"]);
    const tree = new LiveTreeStore();
    tree.registerResolver("session", {
      resolve: (id) => {
        const sid = parseLiveId(id, "session");
        return sid && known.has(sid) ? node("session", sid) : null;
      },
    });

    expect(tree.isActive(liveId("session", "s1"))).toBe(true);
    expect(tree.isActive(liveId("session", "missing"))).toBe(false);

    const term = node("terminal", "t1");
    const att = tree.attach(term, { parentId: liveId("session", "s1") });
    expect(tree.parentOf(term.id)).toBe("session:s1");
    expect(tree.childrenOf("session:s1", "terminal")).toEqual([term]);

    let caught: unknown;
    try {
      tree.attach(node("terminal", "t2"), { parentId: liveId("session", "missing") });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(LiveParentUnavailableError);
    expect(isLiveParentUnavailableError(caught)).toBe(true);
    // Cross-bundle error check: different prototype, same error shape.
    const crossBundle = Object.assign(new Error("gone"), {
      name: "LiveParentUnavailableError",
      parentId: "session:missing",
      reason: "missing",
    });
    expect(isLiveParentUnavailableError(crossBundle)).toBe(true);

    att.unbind();
    expect(tree.get("session:s1")).toBeUndefined();
    expect(tree.get(term.id)).toBeUndefined();
  });

  it("closes subtrees post-order and blocks new attachments while closing", async () => {
    const order: string[] = [];
    const tree = new LiveTreeStore();
    const page = node("page", "p1", { close: () => void order.push("page:p1") });
    const session = node("session", "s1", { close: () => void order.push("session:s1") });
    const proc = node("process", "bg1", { close: () => void order.push("process:bg1") });
    const term = node("terminal", "t1", { close: () => void order.push("terminal:t1") });

    let releaseBeforeClose!: () => void;
    const beforeCloseGate = new Promise<void>((r) => (releaseBeforeClose = r));
    session.beforeClose = async () => {
      order.push("before:session:s1");
      await beforeCloseGate;
    };

    tree.attach(page);
    tree.attach(session, { parentId: page.id });
    tree.attach(proc, { parentId: session.id });
    tree.attach(term, { parentId: session.id });

    const closing = tree.close(page.id);
    expect(tree.stateOf(page.id)).toBe("closing");
    expect(tree.stateOf(session.id)).toBe("closing");
    expect(tree.isActive(session.id)).toBe(false);

    expect(() => tree.attach(node("terminal", "t2"), { parentId: session.id })).toThrow(
      LiveParentUnavailableError,
    );

    releaseBeforeClose();
    await closing;
    expect(order).toEqual([
      "before:session:s1",
      "process:bg1",
      "terminal:t1",
      "session:s1",
      "page:p1",
    ]);
    expect(tree.roots()).toEqual([]);
  });

  it("rolls back only the failing barrier, keeps independently closing children closing, and detaches surviving failed descendants", async () => {
    const onError = vi.fn();
    const tree = new LiveTreeStore({ onError });

    // Case A: parent beforeClose fails while child already has its own in-flight close.
    let releaseChild!: () => void;
    const childGate = new Promise<void>((r) => (releaseChild = r));
    const parentA = node("page", "pa", {
      beforeClose: async () => {
        throw new Error("parent fail");
      },
    });
    const childA = node("session", "ca", { beforeClose: () => childGate });
    const sibA = node("terminal", "ta");
    tree.attach(parentA);
    tree.attach(childA, { parentId: parentA.id });
    tree.attach(sibA, { parentId: parentA.id });

    const childClosing = tree.close(childA.id);
    await expect(tree.close(parentA.id)).rejects.toThrow("parent fail");
    expect(tree.stateOf(parentA.id)).toBe("active");
    expect(tree.stateOf(sibA.id)).toBe("active");
    expect(tree.stateOf(childA.id)).toBe("closing");
    releaseChild();
    await childClosing;

    // Case B: descendant beforeClose fails during ancestor close — surviving subtree detaches cleanly.
    const parentB = node("page", "pb");
    const childB = node("session", "cb", {
      beforeClose: async () => {
        throw new Error("child fail");
      },
    });
    const leafB = node("terminal", "tb");
    tree.attach(parentB);
    tree.attach(childB, { parentId: parentB.id });
    tree.attach(leafB, { parentId: childB.id });

    await tree.close(parentB.id);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(tree.get(parentB.id)).toBeUndefined();
    expect(tree.parentOf(childB.id)).toBeNull();
    expect(tree.stateOf(childB.id)).toBe("active");
    expect(tree.stateOf(leafB.id)).toBe("active");
  });

  it("reparents atomically and rejects cycles or closing targets", () => {
    const tree = new LiveTreeStore();
    const a = node("session", "a");
    const b = node("session", "b");
    const term = node("terminal", "t1");

    tree.attach(a);
    tree.attach(b);
    tree.attach(term, { parentId: a.id });

    tree.reparent(term.id, b.id);
    expect(tree.parentOf(term.id)).toBe(b.id);
    expect(tree.childrenOf(a.id)).toEqual([]);
    expect(tree.childrenOf(b.id)).toEqual([term]);

    expect(() => tree.reparent(b.id, term.id)).toThrow(LiveParentUnavailableError);
    expect(tree.parentOf(b.id)).toBeNull();

    tree.reparent(term.id, null);
    expect(tree.parentOf(term.id)).toBeNull();
  });

  it("handles HMR handoff, seals before parent close, preserves barrier on unbind, and prevents reentrant double-close", async () => {
    const tree = new LiveTreeStore();
    let releaseBeforeClose!: () => void;
    const beforeGate = new Promise<void>((r) => (releaseBeforeClose = r));
    let releaseParentClose!: () => void;
    const closeGate = new Promise<void>((r) => (releaseParentClose = r));

    let beforeCalls = 0;
    const oldClose = vi.fn();
    const newClose = vi.fn();
    const s = node("session", "s1", {
      beforeClose: async () => {
        beforeCalls += 1;
        await beforeGate;
      },
      close: () => closeGate,
    });
    const parentAtt = tree.attach(s);
    const oldAtt = tree.attach(node("terminal", "t1", { close: oldClose }), { parentId: s.id });

    // Reentrant close() from a synchronous "closing" listener must not double-run beforeClose.
    let reentrantPromise: Promise<void> | null = null;
    const unsub = tree.onChange((ev) => {
      if (ev.type === "closing" && ev.id === s.id && reentrantPromise === null) {
        reentrantPromise = tree.close(s.id);
      }
    });

    const deleting = tree.close(s.id);
    unsub();

    // Unbinding the parent handle while closing must NOT drop the closing barrier.
    parentAtt.unbind();
    expect(tree.stateOf(s.id)).toBe("closing");

    // Successor generation adopts t1 while beforeClose is running (before sealing).
    const newAtt = tree.attach(node("terminal", "t1", { close: newClose }), {
      parentId: s.id,
      allowClosingParent: true,
    });
    oldAtt.unbind();
    oldAtt.unbind();

    releaseBeforeClose();
    await vi.waitFor(() => {
      expect(newClose).toHaveBeenCalledTimes(1);
    });

    // After child cascade finishes and parent enters its own close(), late HMR handoff is refused.
    expect(() =>
      tree.attach(node("terminal", "t-late"), { parentId: s.id, allowClosingParent: true }),
    ).toThrow(LiveParentUnavailableError);

    releaseParentClose();
    await Promise.all([deleting, reentrantPromise]);

    expect(beforeCalls).toBe(1);
    expect(oldClose).not.toHaveBeenCalled();
    newAtt.unbind();
  });

  it("runs closeNode hooks after an in-flight plain close and does not retain hooks on failure", async () => {
    const tree = new LiveTreeStore();
    tree.registerResolver("session", {
      resolve: (id) => ({ id, kind: "session", close: () => undefined }),
    });

    const sid = liveId("session", "s1");
    let releasePlain!: () => void;
    const plainGate = new Promise<void>((r) => (releasePlain = r));
    const child = node("terminal", "t1", { close: () => plainGate });
    tree.attach(child, { parentId: sid });

    const plainClose = tree.close(sid);
    const customBefore = vi.fn();
    const customClose = vi.fn();
    const fullDelete = tree.closeNode({
      id: sid,
      kind: "session",
      beforeClose: customBefore,
      close: customClose,
    });

    releasePlain();
    await Promise.all([plainClose, fullDelete]);
    expect(customBefore).toHaveBeenCalledTimes(1);
    expect(customClose).toHaveBeenCalledTimes(1);

    // A failed closeNode must not mutate or retain deletion hooks on a lazy anchor.
    const term = node("terminal", "t2");
    const att = tree.attach(term, { parentId: sid });
    const anchorBefore = tree.get(sid);
    await expect(
      tree.closeNode({
        id: sid,
        kind: "session",
        beforeClose: async () => {
          throw new Error("boom");
        },
        close: vi.fn(),
      }),
    ).rejects.toThrow("boom");
    expect(tree.get(sid)).toBe(anchorBefore);
    att.unbind();
    expect(tree.get(sid)).toBeUndefined();
  });
});

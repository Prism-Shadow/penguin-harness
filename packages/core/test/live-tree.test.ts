import { describe, expect, it, vi } from "vitest";
import {
  LiveParentUnavailableError,
  LiveTreeStore,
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

    // Missing parent fails with typed LiveParentUnavailableError.
    expect(() =>
      tree.attach(node("terminal", "t2"), { parentId: liveId("session", "missing") }),
    ).toThrow(LiveParentUnavailableError);

    // Unbinding the last child prunes the lazy anchor automatically.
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

    // New attach into any node in the closing subtree is rejected immediately.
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

  it("rolls back closing state without killing children when beforeClose throws", async () => {
    const tree = new LiveTreeStore();
    const termClose = vi.fn();
    const session = node("session", "s1", {
      beforeClose: async () => {
        throw new Error("disk error");
      },
    });
    const term = node("terminal", "t1", { close: termClose });

    tree.attach(session);
    tree.attach(term, { parentId: session.id });

    await expect(tree.close(session.id)).rejects.toThrow("disk error");
    expect(termClose).not.toHaveBeenCalled();
    expect(tree.stateOf(session.id)).toBe("active");
    expect(tree.stateOf(term.id)).toBe("active");
    expect(tree.isActive(session.id)).toBe(true);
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

    // Cycle rejection: cannot reparent b under its own descendant term.
    expect(() => tree.reparent(b.id, term.id)).toThrow(LiveParentUnavailableError);
    expect(tree.parentOf(b.id)).toBeNull();

    // Detach to root.
    tree.reparent(term.id, null);
    expect(tree.parentOf(term.id)).toBeNull();
  });

  it("supports order-independent HMR handoff and allowClosingParent during in-flight close", async () => {
    const tree = new LiveTreeStore();
    let releaseBeforeClose!: () => void;
    const gate = new Promise<void>((r) => (releaseBeforeClose = r));

    const oldClose = vi.fn();
    const newClose = vi.fn();
    const s = node("session", "s1", { beforeClose: () => gate });
    tree.attach(s);
    const oldAtt = tree.attach(node("terminal", "t1", { close: oldClose }), { parentId: s.id });

    const deleting = tree.close(s.id);

    // Successor generation adopts t1 BEFORE predecessor quiesce() unbinds, while s1 is closing.
    const newAtt = tree.attach(node("terminal", "t1", { close: newClose }), {
      parentId: s.id,
      allowClosingParent: true,
    });
    // Retired generation's unbind must be a no-op and must not detach successor's node.
    oldAtt.unbind();
    oldAtt.unbind();

    releaseBeforeClose();
    await deleting;

    expect(oldClose).not.toHaveBeenCalled();
    expect(newClose).toHaveBeenCalledTimes(1);
    newAtt.unbind();
  });
});

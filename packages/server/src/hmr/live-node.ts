/**
 * A node of the App's module tree as the process entry holds it across swaps.
 *
 * The entry outlives every generation, so it never keeps a node: it asks the tree of the moment
 * on each use (`boot.tree` follows the current instance, app.ts). But a swap — a push, or the
 * re-assembly a plugin change asks for (a fresh root's first Project lists its preinstalled
 * modules during the admin seed) — disposes the running tree before its successor is built, and
 * a lookup in that window throws. For a request handled outside any framework's catch (the
 * WebSocket handshake, the API socket's liveness check) that throw ended the process. During an
 * in-flight swap while the outgoing node is still live in memory, a `WeakRef` bridges the lookup
 * window without strongly pinning disposed generations once V8 collects them. Before any node has
 * been resolved (or after a treeless generation settles and GC runs), the lookup's own error is
 * what the caller gets.
 */
import type { ModuleTree } from "@prismshadow/penguin-core/kernel";

export function liveNode<T>(
  boot: { readonly tree: ModuleTree },
  module: string,
  alias: string,
): () => T {
  let last: WeakRef<object> | null = null;
  return () => {
    let node: T;
    try {
      node = boot.tree.api<T>(module, alias);
    } catch (err) {
      const held = last?.deref();
      if (held === undefined) throw err;
      return held as T;
    }
    last =
      node !== null && (typeof node === "object" || typeof node === "function")
        ? new WeakRef(node)
        : null;
    return node;
  };
}

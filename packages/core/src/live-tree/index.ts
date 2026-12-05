/**
 * LiveTree / LiveNode — unified structured-concurrency ownership tree for live runtime
 * entities (Session, Page, Process, Terminal, and future extensions).
 *
 * Invariants:
 * 1. Monotonic closing barrier: once a node enters `closing`, it and its entire subtree
 *    synchronously reject new `attach` / `reparent` calls (except explicit HMR handoff via
 *    `allowClosingParent: true`).
 * 2. Post-order cascade: `close` / `closeNode` runs `beforeClose` first (rolling back
 *    `closing -> active` if `beforeClose` throws, so children survive failed teardown),
 *    then closes all descendants bottom-up, then runs `close` on the root.
 * 3. HMR separation: `unbind()` detaches a handle without calling `node.close()`, and is
 *    strictly idempotent and identity-checked so a retired generation's cleanup never
 *    detaches a successor generation's re-attached node.
 * 4. Lazy anchors: persisted parents not yet in memory (e.g. an idle DB Session row) are
 *    resolved on demand via `registerResolver` and pruned automatically once empty and active.
 */

export type LiveKind = "session" | "page" | "process" | "terminal" | (string & {});

/** Globally unique node identifier, conventionally `<kind>:<id>`. */
export type LiveId = string;

/** Monotonic node lifecycle state: `active -> closing -> closed`. */
export type LiveState = "active" | "closing" | "closed";

export type LiveSignal = "SIGTERM" | "SIGKILL" | "SIGINT" | "SIGHUP";

export type LiveCloseReason = "explicit" | "parent_closed" | "reaped" | "shutdown";

export interface LiveCloseContext {
  readonly reason: LiveCloseReason;
  /** Root node that initiated this close cascade. */
  readonly originId: LiveId;
}

export interface LiveSnapshot {
  readonly id: LiveId;
  readonly kind: LiveKind;
  readonly state: LiveState;
  readonly label?: string;
  readonly ownerUserId?: string;
  readonly projectId?: string;
  readonly startedAt?: string | null;
  readonly pid?: number | null;
  readonly metrics?: Readonly<Record<string, unknown>>;
}

/**
 * Minimal node contract implemented (or adapted) by Session, Page, Process, and Terminal.
 * Nodes own only their own close/signal/snapshot behavior; topology, closing barriers,
 * cycle rejection, and cascade ordering belong to {@link LiveTree}.
 */
export interface LiveNode {
  readonly id: LiveId;
  readonly kind: LiveKind;
  /** Runs after marking the subtree `closing` and before closing children; throwing rolls back. */
  beforeClose?(ctx: LiveCloseContext): Promise<void> | void;
  /** Idempotently releases this node's own resources after all children have closed. */
  close(ctx: LiveCloseContext): Promise<void> | void;
  signal?(sig: LiveSignal): void;
  snapshot?(): LiveSnapshot;
}

export interface LiveAttachOptions {
  /** Parent LiveId; null or omitted attaches as a root. */
  parentId?: LiveId | null;
  /**
   * Handoff-only flag (for HMR adoption): permits re-attaching an already-living resource
   * to a parent currently in `closing` (still refuses missing parents and cycles).
   */
  allowClosingParent?: boolean;
}

export interface LiveAttachment {
  /**
   * Detaches this specific attachment from the tree without invoking `node.close()`.
   * Strictly idempotent; never removes a newer attachment for the same `LiveId`.
   */
  unbind(): void;
}

/** Resolves a persisted parent that is not currently loaded in memory into a lightweight anchor. */
export interface LiveAnchorResolver {
  resolve(id: LiveId): LiveNode | null;
}

export type LiveTreeEvent =
  | { type: "attached"; id: LiveId; kind: LiveKind; parentId: LiveId | null }
  | { type: "reparented"; id: LiveId; fromParentId: LiveId | null; toParentId: LiveId | null }
  | { type: "closing"; id: LiveId; kind: LiveKind }
  | { type: "closed"; id: LiveId; kind: LiveKind }
  | { type: "unbound"; id: LiveId; kind: LiveKind };

export type LiveParentUnavailableReason = "missing" | "closing" | "cycle";

export class LiveParentUnavailableError extends Error {
  readonly parentId: LiveId;
  readonly reason: LiveParentUnavailableReason;

  constructor(parentId: LiveId, reason: LiveParentUnavailableReason, message?: string) {
    super(message ?? `LiveTree parent ${parentId} is unavailable (${reason}).`);
    this.name = "LiveParentUnavailableError";
    this.parentId = parentId;
    this.reason = reason;
  }
}

export interface LiveTree {
  attach(node: LiveNode, opts?: LiveAttachOptions): LiveAttachment;
  reparent(id: LiveId, newParentId: LiveId | null): void;
  close(id: LiveId, reason?: LiveCloseReason): Promise<void>;
  /** Installs or upgrades `node` and closes it together with its entire subtree. */
  closeNode(node: LiveNode, reason?: LiveCloseReason): Promise<void>;
  isActive(id: LiveId): boolean;
  stateOf(id: LiveId): LiveState | null;
  get(id: LiveId): LiveNode | undefined;
  parentOf(id: LiveId): LiveId | null;
  rootOf(id: LiveId): LiveId | null;
  childrenOf(id: LiveId, kind?: LiveKind): readonly LiveNode[];
  subtreeOf(id: LiveId, kind?: LiveKind): readonly LiveNode[];
  roots(kind?: LiveKind): readonly LiveNode[];
  registerResolver(kind: LiveKind, resolver: LiveAnchorResolver): () => void;
  onChange(listener: (event: LiveTreeEvent) => void): () => void;
}

/** Builds the canonical `<kind>:<id>` LiveId. */
export function liveId(kind: LiveKind, id: string): LiveId {
  return `${kind}:${id}`;
}

/** Extracts the raw id from `<kind>:<id>`, or null when the prefix does not match. */
export function parseLiveId(id: LiveId, kind: LiveKind): string | null {
  const prefix = `${kind}:`;
  return id.startsWith(prefix) && id.length > prefix.length ? id.slice(prefix.length) : null;
}

function kindFromId(id: LiveId): LiveKind | null {
  const colon = id.indexOf(":");
  return colon > 0 ? (id.slice(0, colon) as LiveKind) : null;
}

interface NodeRecord {
  node: LiveNode;
  parentId: LiveId | null;
  state: LiveState;
  anchor: boolean;
  readonly children: Set<LiveId>;
}

export interface LiveTreeStoreOptions {
  /** Called when a child's `close()` throws during cascade teardown (siblings still close). */
  onError?: (id: LiveId, error: unknown) => void;
}

export class LiveTreeStore implements LiveTree {
  private readonly records = new Map<LiveId, NodeRecord>();
  private readonly resolvers = new Map<LiveKind, LiveAnchorResolver>();
  private readonly closingPromises = new Map<LiveId, Promise<void>>();
  private readonly listeners = new Set<(event: LiveTreeEvent) => void>();
  private readonly onError: (id: LiveId, error: unknown) => void;

  constructor(opts: LiveTreeStoreOptions = {}) {
    this.onError =
      opts.onError ??
      ((id, err) =>
        console.error(
          `[live-tree] failed to close ${id}: ${err instanceof Error ? err.message : String(err)}`,
        ));
  }

  registerResolver(kind: LiveKind, resolver: LiveAnchorResolver): () => void {
    this.resolvers.set(kind, resolver);
    return () => {
      // Identity-checked: a retired HMR generation must never remove its successor's resolver.
      if (this.resolvers.get(kind) === resolver) this.resolvers.delete(kind);
    };
  }

  onChange(listener: (event: LiveTreeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isActive(id: LiveId): boolean {
    const existing = this.records.get(id);
    if (existing) return this.ancestorChainActive(id);
    const kind = kindFromId(id);
    if (kind === null) return false;
    const resolver = this.resolvers.get(kind);
    return resolver ? resolver.resolve(id) !== null : false;
  }

  stateOf(id: LiveId): LiveState | null {
    return this.records.get(id)?.state ?? null;
  }

  get(id: LiveId): LiveNode | undefined {
    return this.records.get(id)?.node;
  }

  parentOf(id: LiveId): LiveId | null {
    return this.records.get(id)?.parentId ?? null;
  }

  rootOf(id: LiveId): LiveId | null {
    if (!this.records.has(id)) return null;
    let cursor: LiveId = id;
    const seen = new Set<LiveId>();
    while (true) {
      if (seen.has(cursor)) return cursor;
      seen.add(cursor);
      const parent = this.records.get(cursor)?.parentId ?? null;
      if (parent === null || !this.records.has(parent)) return cursor;
      cursor = parent;
    }
  }

  childrenOf(id: LiveId, kind?: LiveKind): readonly LiveNode[] {
    const rec = this.records.get(id);
    if (!rec) return [];
    const out: LiveNode[] = [];
    for (const childId of rec.children) {
      const child = this.records.get(childId);
      if (child && (kind === undefined || child.node.kind === kind)) out.push(child.node);
    }
    return out;
  }

  subtreeOf(id: LiveId, kind?: LiveKind): readonly LiveNode[] {
    const rec = this.records.get(id);
    if (!rec) return [];
    const out: LiveNode[] = [];
    const visit = (current: NodeRecord): void => {
      for (const childId of current.children) {
        const child = this.records.get(childId);
        if (!child) continue;
        if (kind === undefined || child.node.kind === kind) out.push(child.node);
        visit(child);
      }
    };
    visit(rec);
    return out;
  }

  roots(kind?: LiveKind): readonly LiveNode[] {
    const out: LiveNode[] = [];
    for (const rec of this.records.values()) {
      if (rec.parentId === null && (kind === undefined || rec.node.kind === kind)) {
        out.push(rec.node);
      }
    }
    return out;
  }

  attach(node: LiveNode, opts: LiveAttachOptions = {}): LiveAttachment {
    const parentId = opts.parentId ?? null;
    const allowClosing = opts.allowClosingParent === true;

    const existing = this.records.get(node.id);
    if (
      existing &&
      (existing.state === "closed" ||
        (existing.state === "closing" && (!allowClosing || this.closingPromises.has(node.id))))
    ) {
      throw new LiveParentUnavailableError(node.id, "closing");
    }

    if (parentId !== null) {
      this.assertAttachableParent(node.id, parentId, allowClosing);
    }

    // Create/resolve lazy parent anchor only after validation succeeds.
    const parentRec = parentId !== null ? this.ensureParentRecord(parentId) : null;

    let rec: NodeRecord;
    if (existing) {
      // Replacing an anchor or handing off across HMR: preserve children, switch parent if needed.
      if (existing.parentId !== parentId) {
        this.unlinkFromParent(existing);
      }
      rec = {
        node,
        parentId,
        state: parentRec?.state === "closing" ? "closing" : existing.state,
        anchor: false,
        children: existing.children,
      };
      this.records.set(node.id, rec);
      parentRec?.children.add(node.id);
      if (existing.parentId !== null && existing.parentId !== parentId) {
        this.pruneEmptyAnchor(existing.parentId);
      }
    } else {
      rec = {
        node,
        parentId,
        state: parentRec?.state === "closing" ? "closing" : "active",
        anchor: false,
        children: new Set(),
      };
      this.records.set(node.id, rec);
      parentRec?.children.add(node.id);
    }

    this.emit({ type: "attached", id: node.id, kind: node.kind, parentId });

    let unbound = false;
    return {
      unbind: () => {
        if (unbound) return;
        unbound = true;
        // Identity-checked: never detach a successor generation's re-attached record.
        if (this.records.get(node.id) !== rec) return;
        this.unlinkFromParent(rec);
        const oldParent = rec.parentId;
        if (rec.children.size > 0 && rec.state === "active") {
          // Retain as a lazy anchor if live children still hang underneath it.
          rec.anchor = true;
          rec.parentId = null;
        } else {
          this.records.delete(node.id);
        }
        if (oldParent !== null) this.pruneEmptyAnchor(oldParent);
        this.emit({ type: "unbound", id: node.id, kind: node.kind });
      },
    };
  }

  reparent(id: LiveId, newParentId: LiveId | null): void {
    const rec = this.records.get(id);
    if (!rec || rec.state !== "active") {
      throw new LiveParentUnavailableError(id, rec ? "closing" : "missing");
    }
    if (rec.parentId === newParentId) return;
    if (newParentId !== null) {
      this.assertAttachableParent(id, newParentId, false);
    }
    const nextParent = newParentId !== null ? this.ensureParentRecord(newParentId) : null;
    const prevParentId = rec.parentId;
    this.unlinkFromParent(rec);
    rec.parentId = newParentId;
    nextParent?.children.add(id);
    if (prevParentId !== null) this.pruneEmptyAnchor(prevParentId);
    this.emit({
      type: "reparented",
      id,
      fromParentId: prevParentId,
      toParentId: newParentId,
    });
  }

  close(id: LiveId, reason: LiveCloseReason = "explicit"): Promise<void> {
    const inFlight = this.closingPromises.get(id);
    if (inFlight) return inFlight;

    let rec = this.records.get(id);
    if (!rec) {
      const resolved = this.resolveAnchor(id);
      if (!resolved) return Promise.resolve();
      rec = {
        node: resolved,
        parentId: null,
        state: "active",
        anchor: true,
        children: new Set(),
      };
      this.records.set(id, rec);
    }
    return this.runClose(rec, reason, id);
  }

  closeNode(node: LiveNode, reason: LiveCloseReason = "explicit"): Promise<void> {
    const inFlight = this.closingPromises.get(node.id);
    if (inFlight) return inFlight;

    const existing = this.records.get(node.id);
    let rec: NodeRecord;
    if (existing) {
      existing.node = node;
      existing.anchor = false;
      rec = existing;
    } else {
      rec = {
        node,
        parentId: null,
        state: "active",
        anchor: true,
        children: new Set(),
      };
      this.records.set(node.id, rec);
    }
    return this.runClose(rec, reason, node.id);
  }

  private runClose(rec: NodeRecord, reason: LiveCloseReason, originId: LiveId): Promise<void> {
    const id = rec.node.id;
    const marked = this.markSubtreeClosing(id);
    const ctx: LiveCloseContext = { reason, originId };

    const promise = (async () => {
      try {
        await rec.node.beforeClose?.(ctx);
      } catch (err) {
        // Teardown failed before point of no return: restore active state across the subtree.
        const restore = (curId: LiveId): void => {
          const item = this.records.get(curId);
          if (!item || item.state !== "closing") return;
          item.state = "active";
          for (const childId of item.children) restore(childId);
        };
        for (const revertedId of marked) restore(revertedId);
        this.pruneEmptyAnchor(id);
        throw err;
      }

      // Close all descendants post-order, re-checking in case HMR adopt attached a child
      // with allowClosingParent while beforeClose awaited.
      const closedChildren = new Set<LiveId>();
      while (true) {
        const nextChildren = [...rec.children].filter((childId) => !closedChildren.has(childId));
        if (nextChildren.length === 0) break;
        for (const childId of nextChildren) {
          closedChildren.add(childId);
          const child = this.records.get(childId);
          if (!child) {
            rec.children.delete(childId);
            continue;
          }
          try {
            await this.closeDescendant(child, originId);
          } catch (err) {
            this.onError(childId, err);
          }
        }
      }

      try {
        await rec.node.close(ctx);
      } finally {
        rec.state = "closed";
        const parentId = rec.parentId;
        this.unlinkFromParent(rec);
        if (this.records.get(id) === rec) this.records.delete(id);
        if (parentId !== null) this.pruneEmptyAnchor(parentId);
        this.emit({ type: "closed", id, kind: rec.node.kind });
      }
    })();

    const tracked = promise.finally(() => {
      if (this.closingPromises.get(id) === tracked) this.closingPromises.delete(id);
    });
    this.closingPromises.set(id, tracked);
    return tracked;
  }

  private async closeDescendant(rec: NodeRecord, originId: LiveId): Promise<void> {
    const id = rec.node.id;
    const inFlight = this.closingPromises.get(id);
    if (inFlight) {
      await inFlight;
      return;
    }
    await this.runClose(rec, "parent_closed", originId);
  }

  private markSubtreeClosing(rootId: LiveId): LiveId[] {
    const marked: LiveId[] = [];
    const visit = (id: LiveId): void => {
      const rec = this.records.get(id);
      if (!rec || rec.state !== "active") return;
      rec.state = "closing";
      marked.push(id);
      this.emit({ type: "closing", id, kind: rec.node.kind });
      for (const childId of rec.children) visit(childId);
    };
    visit(rootId);
    return marked;
  }

  private assertAttachableParent(childId: LiveId, parentId: LiveId, allowClosing: boolean): void {
    if (childId === parentId) throw new LiveParentUnavailableError(parentId, "cycle");

    const existing = this.records.get(parentId);
    if (!existing) {
      if (!this.resolveAnchor(parentId)) {
        throw new LiveParentUnavailableError(parentId, "missing");
      }
      return;
    }

    let cursor: LiveId | null = parentId;
    const seen = new Set<LiveId>();
    while (cursor !== null) {
      if (cursor === childId || seen.has(cursor)) {
        throw new LiveParentUnavailableError(parentId, "cycle");
      }
      seen.add(cursor);
      const rec = this.records.get(cursor);
      if (!rec) break;
      if (rec.state === "closed" || (!allowClosing && rec.state === "closing")) {
        throw new LiveParentUnavailableError(parentId, "closing");
      }
      cursor = rec.parentId;
    }
  }

  private ancestorChainActive(id: LiveId): boolean {
    let cursor: LiveId | null = id;
    const seen = new Set<LiveId>();
    while (cursor !== null) {
      if (seen.has(cursor)) return false;
      seen.add(cursor);
      const rec = this.records.get(cursor);
      if (!rec || rec.state !== "active") return false;
      cursor = rec.parentId;
    }
    return true;
  }

  private ensureParentRecord(parentId: LiveId): NodeRecord {
    const existing = this.records.get(parentId);
    if (existing) return existing;
    const resolved = this.resolveAnchor(parentId);
    if (!resolved) throw new LiveParentUnavailableError(parentId, "missing");
    const rec: NodeRecord = {
      node: resolved,
      parentId: null,
      state: "active",
      anchor: true,
      children: new Set(),
    };
    this.records.set(parentId, rec);
    return rec;
  }

  private resolveAnchor(id: LiveId): LiveNode | null {
    const kind = kindFromId(id);
    if (kind === null) return null;
    return this.resolvers.get(kind)?.resolve(id) ?? null;
  }

  private unlinkFromParent(rec: NodeRecord): void {
    if (rec.parentId === null) return;
    this.records.get(rec.parentId)?.children.delete(rec.node.id);
  }

  private pruneEmptyAnchor(id: LiveId): void {
    let cursor: LiveId | null = id;
    const seen = new Set<LiveId>();
    while (cursor !== null) {
      if (seen.has(cursor)) break;
      seen.add(cursor);
      const rec = this.records.get(cursor);
      if (!rec || !rec.anchor || rec.state !== "active" || rec.children.size > 0) break;
      const parentId = rec.parentId;
      this.unlinkFromParent(rec);
      this.records.delete(cursor);
      cursor = parentId;
    }
  }

  private emit(event: LiveTreeEvent): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (err) {
        this.onError(event.id, err);
      }
    }
  }
}

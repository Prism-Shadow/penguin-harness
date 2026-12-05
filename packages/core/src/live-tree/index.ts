/**
 * LiveTree / LiveNode — unified structured-concurrency ownership tree for live runtime
 * entities (Session, Page, Process, Terminal, and future extensions).
 *
 * Invariants:
 * 1. Derived closing barrier: `activeCloses` records each in-flight close root (and whether
 *    its child cascade has sealed). A node's state is `"closing"` whenever it or any ancestor
 *    has an entry in `activeCloses` — so an ancestor rollback never reopens an independently
 *    closing child, and a late HMR handoff after sealing is rejected.
 * 2. Post-order cascade: `close` / `closeNode` publishes the operation before emitting
 *    `"closing"` or running `beforeClose` (preventing reentrant double-teardown). If
 *    `beforeClose` throws, only this operation's barrier is released (no stored anchor
 *    callbacks are mutated or retained).
 * 3. HMR separation: `unbind()` detaches a handle without calling `node.close()`, is
 *    strictly idempotent and identity-checked, and never removes a closing barrier.
 * 4. Cross-bundle error safety: `isLiveParentUnavailableError` checks error structure rather
 *    than `instanceof`, so pushed HMR bundles recognize errors thrown by a reclaimed store.
 * 5. Lazy anchors: persisted parents not yet in memory are resolved on demand via
 *    `registerResolver` and pruned automatically once empty and inactive.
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
   * to a parent currently in `closing` before its child cascade seals (still refuses sealed
   * parents, missing parents, and cycles).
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

/** Structural guard that works across HMR-pushed bundle copies of LiveParentUnavailableError. */
export function isLiveParentUnavailableError(err: unknown): err is LiveParentUnavailableError {
  if (!(err instanceof Error) || err.name !== "LiveParentUnavailableError") return false;
  const candidate = err as Partial<LiveParentUnavailableError>;
  return (
    typeof candidate.parentId === "string" &&
    (candidate.reason === "missing" ||
      candidate.reason === "closing" ||
      candidate.reason === "cycle")
  );
}

export interface LiveTree {
  attach(node: LiveNode, opts?: LiveAttachOptions): LiveAttachment;
  reparent(id: LiveId, newParentId: LiveId | null): void;
  close(id: LiveId, reason?: LiveCloseReason): Promise<void>;
  /** Closes `node.id` and its subtree using the supplied node's `beforeClose`/`close` hooks. */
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
  closed: boolean;
  anchor: boolean;
  /** Distinct token for the current attach() handle (updated on re-attach, untouched by closeNode). */
  attachmentToken: object | null;
  readonly children: Set<LiveId>;
}

interface ActiveClose {
  promise: Promise<void>;
  /** Once true, the child cascade has finished and even allowClosingParent handoffs are refused. */
  sealed: boolean;
  /** Whether this close carries explicit caller-supplied hooks (`closeNode`). */
  customHooks: boolean;
}

export interface LiveTreeStoreOptions {
  /** Called when a child's `close()` throws during cascade teardown (siblings still close). */
  onError?: (id: LiveId, error: unknown) => void;
}

export class LiveTreeStore implements LiveTree {
  private readonly records = new Map<LiveId, NodeRecord>();
  private readonly resolvers = new Map<LiveKind, LiveAnchorResolver>();
  private readonly activeCloses = new Map<LiveId, ActiveClose>();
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
    if (this.activeCloses.has(id)) return false;
    const existing = this.records.get(id);
    if (existing) return this.effectiveState(id) === "active";
    const kind = kindFromId(id);
    if (kind === null) return false;
    const resolver = this.resolvers.get(kind);
    return resolver ? resolver.resolve(id) !== null : false;
  }

  stateOf(id: LiveId): LiveState | null {
    return this.effectiveState(id);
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
    const ownClose = this.activeCloses.get(node.id);
    if (existing?.closed || ownClose !== undefined) {
      throw new LiveParentUnavailableError(node.id, "closing");
    }
    if (existing && !allowClosing && this.effectiveState(node.id) !== "active") {
      throw new LiveParentUnavailableError(node.id, "closing");
    }

    if (parentId !== null) {
      this.assertAttachableParent(node.id, parentId, allowClosing);
    }

    const parentRec = parentId !== null ? this.ensureParentRecord(parentId) : null;
    const token = {};

    let rec: NodeRecord;
    if (existing) {
      if (existing.parentId !== parentId) {
        this.unlinkFromParent(existing);
      }
      const prevParent = existing.parentId;
      existing.node = node;
      existing.parentId = parentId;
      existing.anchor = false;
      existing.attachmentToken = token;
      rec = existing;
      parentRec?.children.add(node.id);
      if (prevParent !== null && prevParent !== parentId) {
        this.pruneEmptyAnchor(prevParent);
      }
    } else {
      rec = {
        node,
        parentId,
        closed: false,
        anchor: false,
        attachmentToken: token,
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
        if (this.records.get(node.id) !== rec || rec.attachmentToken !== token) return;
        rec.attachmentToken = null;
        if (this.activeCloses.has(node.id) || rec.children.size > 0) {
          // Keep the record and its closing barrier / child topology intact until teardown settles.
          rec.anchor = true;
          this.emit({ type: "unbound", id: node.id, kind: node.kind });
          return;
        }
        const oldParent = rec.parentId;
        this.unlinkFromParent(rec);
        this.records.delete(node.id);
        if (oldParent !== null) this.pruneEmptyAnchor(oldParent);
        this.emit({ type: "unbound", id: node.id, kind: node.kind });
      },
    };
  }

  reparent(id: LiveId, newParentId: LiveId | null): void {
    const rec = this.records.get(id);
    if (!rec) throw new LiveParentUnavailableError(id, "missing");
    if (this.effectiveState(id) !== "active") {
      throw new LiveParentUnavailableError(id, "closing");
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
    const inFlight = this.activeCloses.get(id);
    if (inFlight) return inFlight.promise;

    let rec = this.records.get(id);
    if (!rec) {
      const resolved = this.resolveAnchor(id);
      if (!resolved) return Promise.resolve();
      rec = {
        node: resolved,
        parentId: null,
        closed: false,
        anchor: true,
        attachmentToken: null,
        children: new Set(),
      };
      this.records.set(id, rec);
    }
    return this.runClose(rec, rec.node, reason, id, false);
  }

  closeNode(node: LiveNode, reason: LiveCloseReason = "explicit"): Promise<void> {
    const inFlight = this.activeCloses.get(node.id);
    if (inFlight) {
      // Only coalesce with another custom-hook closeNode; a plain close() on a lazy anchor
      // does not run the caller's deletion hooks, so wait for it and then run ours.
      if (inFlight.customHooks) return inFlight.promise;
      return inFlight.promise.then(() => this.closeNode(node, reason));
    }

    let rec = this.records.get(node.id);
    if (!rec) {
      rec = {
        node: { id: node.id, kind: node.kind, close: () => undefined },
        parentId: null,
        closed: false,
        anchor: true,
        attachmentToken: null,
        children: new Set(),
      };
      this.records.set(node.id, rec);
    }
    // Keep custom deletion hooks scoped to this close operation, never mutating the stored anchor.
    return this.runClose(rec, node, reason, node.id, true);
  }

  private runClose(
    rec: NodeRecord,
    hooks: LiveNode,
    reason: LiveCloseReason,
    originId: LiveId,
    customHooks: boolean,
  ): Promise<void> {
    const id = rec.node.id;
    const ctx: LiveCloseContext = { reason, originId };

    // Publish the active close entry BEFORE emitting "closing" or calling any hook so
    // reentrant close() calls observe it immediately and never double-run teardown.
    let start!: () => void;
    const gate = new Promise<void>((resolve) => {
      start = resolve;
    });
    const op: ActiveClose = { promise: gate, sealed: false, customHooks };
    this.activeCloses.set(id, op);

    const run = async (): Promise<void> => {
      try {
        await hooks.beforeClose?.(ctx);
      } catch (err) {
        if (this.activeCloses.get(id) === op) this.activeCloses.delete(id);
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
            // Detach a surviving child whose beforeClose failed so it is not stranded under
            // a removed ancestor once this parent's barrier releases.
            if (this.records.get(childId) === child && !child.closed && child.parentId === id) {
              rec.children.delete(childId);
              child.parentId = null;
            }
            this.onError(childId, err);
          }
        }
      }

      // Seal before invoking the parent's own close(): no late HMR handoffs after child cascade.
      op.sealed = true;

      try {
        await hooks.close(ctx);
      } finally {
        rec.closed = true;
        if (this.activeCloses.get(id) === op) this.activeCloses.delete(id);
        const parentId = rec.parentId;
        this.unlinkFromParent(rec);
        // Any remaining child (e.g. surviving failure) detaches cleanly to root.
        for (const leftoverId of [...rec.children]) {
          const leftover = this.records.get(leftoverId);
          if (leftover && leftover.parentId === id) leftover.parentId = null;
        }
        rec.children.clear();
        if (this.records.get(id) === rec) this.records.delete(id);
        if (parentId !== null) this.pruneEmptyAnchor(parentId);
        this.emit({ type: "closed", id, kind: rec.node.kind });
      }
    };

    const promise = gate.then(run);
    op.promise = promise;

    // Emit "closing" after op.promise is installed so reentrant listeners see the real promise.
    this.emitSubtreeClosing(id);
    start();
    return promise;
  }

  private async closeDescendant(rec: NodeRecord, originId: LiveId): Promise<void> {
    const id = rec.node.id;
    const inFlight = this.activeCloses.get(id);
    if (inFlight) {
      await inFlight.promise;
      return;
    }
    await this.runClose(rec, rec.node, "parent_closed", originId, false);
  }

  private emitSubtreeClosing(rootId: LiveId): void {
    const visit = (id: LiveId): void => {
      const rec = this.records.get(id);
      if (!rec || rec.closed) return;
      this.emit({ type: "closing", id, kind: rec.node.kind });
      for (const childId of [...rec.children]) visit(childId);
    };
    visit(rootId);
  }

  private effectiveState(id: LiveId): LiveState | null {
    const rec = this.records.get(id);
    if (!rec) return this.activeCloses.has(id) ? "closing" : null;
    if (rec.closed) return "closed";
    let cursor: LiveId | null = id;
    const seen = new Set<LiveId>();
    while (cursor !== null) {
      if (this.activeCloses.has(cursor)) return "closing";
      if (seen.has(cursor)) break;
      seen.add(cursor);
      cursor = this.records.get(cursor)?.parentId ?? null;
    }
    return "active";
  }

  private assertAttachableParent(childId: LiveId, parentId: LiveId, allowClosing: boolean): void {
    if (childId === parentId) throw new LiveParentUnavailableError(parentId, "cycle");

    const existing = this.records.get(parentId);
    if (!existing) {
      if (this.activeCloses.has(parentId)) {
        throw new LiveParentUnavailableError(parentId, "closing");
      }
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
      if (rec?.closed) throw new LiveParentUnavailableError(parentId, "closing");
      const closeOp = this.activeCloses.get(cursor);
      if (closeOp !== undefined && (!allowClosing || closeOp.sealed)) {
        throw new LiveParentUnavailableError(parentId, "closing");
      }
      cursor = rec?.parentId ?? null;
    }
  }

  private ensureParentRecord(parentId: LiveId): NodeRecord {
    const existing = this.records.get(parentId);
    if (existing) return existing;
    const resolved = this.resolveAnchor(parentId);
    if (!resolved) throw new LiveParentUnavailableError(parentId, "missing");
    const rec: NodeRecord = {
      node: resolved,
      parentId: null,
      closed: false,
      anchor: true,
      attachmentToken: null,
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
      if (
        !rec ||
        !rec.anchor ||
        rec.closed ||
        this.activeCloses.has(cursor) ||
        rec.children.size > 0
      ) {
        break;
      }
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

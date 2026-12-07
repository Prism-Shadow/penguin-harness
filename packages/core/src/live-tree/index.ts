/**
 * LiveTree / LiveNode — minimal ownership and lifecycle tree for live runtime entities
 * (Session, Page, Process, Terminal).
 *
 * Design:
 * - Data/logic separation (PRFC-0002 / PRFC-0015): `LiveTreeState` holds only plain Maps/Sets
 *   so it survives HMR swaps while `LiveTreeStore` logic reloads with every new generation.
 * - No fake lazy anchors: `children` is indexed by parent LiveId directly, so persisted
 *   parents not loaded in memory (e.g. an idle DB Session row) need no synthetic node.
 * - Per-operation closing barriers: `beginClose(id)` inserts a unique symbol token and
 *   returns an idempotent `release()`, decoupled from node attachment/detachment.
 */

export type LiveKind = "session" | "page" | "process" | "terminal" | (string & {});

/** Canonical node identifier, `<kind>:<id>`. */
export type LiveId = string;

/** Minimal contract implemented (or adapted) by Session, Page, Process, and Terminal. */
export interface LiveNode {
  readonly id: LiveId;
  readonly kind: LiveKind;
  /** Idempotently releases this node's own runtime resources. */
  dispose(): Promise<void> | void;
}

export interface LiveAttachOptions {
  /**
   * Handoff-only flag (HMR adoption): permits re-attaching an already-living child while
   * its parent is in `closing` (still refuses missing parents and cycles).
   */
  allowClosing?: boolean;
}

/** Existence check for persisted parents that are not mounted as in-memory LiveNodes. */
export type LiveParentCheck = (id: LiveId, opts: { allowClosing: boolean }) => boolean;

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

export interface LiveTreeEntry {
  node: LiveNode;
  parentId: LiveId | null;
  token: object;
}

/** Plain-data state that crosses HMR swaps while `LiveTreeStore` reloads with new code. */
export interface LiveTreeState {
  readonly entries: Map<LiveId, LiveTreeEntry>;
  readonly children: Map<LiveId, Set<LiveId>>;
  readonly closing: Map<LiveId, Set<symbol>>;
  readonly parentChecks: Map<LiveKind, LiveParentCheck>;
}

export function createLiveTreeState(): LiveTreeState {
  return {
    entries: new Map(),
    children: new Map(),
    closing: new Map(),
    parentChecks: new Map(),
  };
}

export interface LiveTree {
  attach(node: LiveNode, parentId: LiveId | null, opts?: LiveAttachOptions): () => void;
  reparent(id: LiveId, newParentId: LiveId | null): void;
  beginClose(id: LiveId): () => void;
  closeChildren(id: LiveId): Promise<void>;
  isClosing(id: LiveId): boolean;
  isAvailable(id: LiveId): boolean;
  registerParentCheck(kind: LiveKind, check: LiveParentCheck): () => void;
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

export class LiveTreeStore implements LiveTree {
  private readonly state: LiveTreeState;
  private readonly onError: (id: LiveId, error: unknown) => void;

  constructor(
    state: LiveTreeState = createLiveTreeState(),
    onError: (id: LiveId, error: unknown) => void = (id, err) =>
      console.error(
        `[live-tree] failed to dispose ${id}: ${err instanceof Error ? err.message : String(err)}`,
      ),
  ) {
    this.state = state;
    this.onError = onError;
  }

  registerParentCheck(kind: LiveKind, check: LiveParentCheck): () => void {
    this.state.parentChecks.set(kind, check);
    return () => {
      if (this.state.parentChecks.get(kind) === check) this.state.parentChecks.delete(kind);
    };
  }

  isClosing(id: LiveId): boolean {
    let cursor: LiveId | null = id;
    const seen = new Set<LiveId>();
    while (cursor !== null) {
      if ((this.state.closing.get(cursor)?.size ?? 0) > 0) return true;
      if (seen.has(cursor)) break;
      seen.add(cursor);
      cursor = this.state.entries.get(cursor)?.parentId ?? null;
    }
    return false;
  }

  isAvailable(id: LiveId): boolean {
    if (this.isClosing(id)) return false;
    if (this.state.entries.has(id)) return true;
    return this.checkPersistedParent(id, false);
  }

  attach(node: LiveNode, parentId: LiveId | null, opts: LiveAttachOptions = {}): () => void {
    const allowClosing = opts.allowClosing === true;
    if ((this.state.closing.get(node.id)?.size ?? 0) > 0) {
      throw new LiveParentUnavailableError(node.id, "closing");
    }
    if (!allowClosing && this.isClosing(node.id)) {
      throw new LiveParentUnavailableError(node.id, "closing");
    }
    if (parentId !== null) {
      this.assertAttachableParent(node.id, parentId, allowClosing);
    }

    const existing = this.state.entries.get(node.id);
    if (existing && existing.parentId !== parentId) {
      this.unlinkParent(node.id, existing.parentId);
    }
    const token = {};
    this.state.entries.set(node.id, { node, parentId, token });
    if (parentId !== null) this.linkParent(node.id, parentId);

    let detached = false;
    return () => {
      if (detached) return;
      detached = true;
      const current = this.state.entries.get(node.id);
      if (!current || current.token !== token) return;
      this.unlinkParent(node.id, current.parentId);
      this.state.entries.delete(node.id);
    };
  }

  reparent(id: LiveId, newParentId: LiveId | null): void {
    const entry = this.state.entries.get(id);
    if (!entry) throw new LiveParentUnavailableError(id, "missing");
    if (this.isClosing(id)) throw new LiveParentUnavailableError(id, "closing");
    if (entry.parentId === newParentId) return;
    if (newParentId !== null) {
      this.assertAttachableParent(id, newParentId, false);
    }
    this.unlinkParent(id, entry.parentId);
    entry.parentId = newParentId;
    if (newParentId !== null) this.linkParent(id, newParentId);
  }

  beginClose(id: LiveId): () => void {
    const token = Symbol(id);
    let tokens = this.state.closing.get(id);
    if (!tokens) {
      tokens = new Set();
      this.state.closing.set(id, tokens);
    }
    tokens.add(token);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const current = this.state.closing.get(id);
      if (!current) return;
      current.delete(token);
      if (current.size === 0) this.state.closing.delete(id);
    };
  }

  async closeChildren(id: LiveId): Promise<void> {
    const visited = new Set<LiveId>();
    while (true) {
      const bucket = this.state.children.get(id);
      if (!bucket || bucket.size === 0) break;
      const next = [...bucket].filter((childId) => !visited.has(childId));
      if (next.length === 0) break;
      for (const childId of next) {
        visited.add(childId);
        await this.closeChildren(childId);
        const child = this.state.entries.get(childId);
        this.unlinkParent(childId, id);
        if (!child) continue;
        this.state.entries.delete(childId);
        try {
          await child.node.dispose();
        } catch (err) {
          this.onError(childId, err);
        }
      }
    }
  }

  private assertAttachableParent(childId: LiveId, parentId: LiveId, allowClosing: boolean): void {
    if (childId === parentId) throw new LiveParentUnavailableError(parentId, "cycle");

    // Walk in-memory ancestors for cycles and closing barriers.
    let cursor: LiveId | null = parentId;
    const seen = new Set<LiveId>();
    while (cursor !== null) {
      if (cursor === childId || seen.has(cursor)) {
        throw new LiveParentUnavailableError(parentId, "cycle");
      }
      seen.add(cursor);
      if (!allowClosing && (this.state.closing.get(cursor)?.size ?? 0) > 0) {
        throw new LiveParentUnavailableError(parentId, "closing");
      }
      cursor = this.state.entries.get(cursor)?.parentId ?? null;
    }

    if (!this.state.entries.has(parentId) && !this.checkPersistedParent(parentId, allowClosing)) {
      throw new LiveParentUnavailableError(parentId, "missing");
    }
  }

  private checkPersistedParent(id: LiveId, allowClosing: boolean): boolean {
    const kind = kindFromId(id);
    if (kind === null) return false;
    const check = this.state.parentChecks.get(kind);
    return check ? check(id, { allowClosing }) : false;
  }

  private linkParent(childId: LiveId, parentId: LiveId): void {
    let bucket = this.state.children.get(parentId);
    if (!bucket) {
      bucket = new Set();
      this.state.children.set(parentId, bucket);
    }
    bucket.add(childId);
  }

  private unlinkParent(childId: LiveId, parentId: LiveId | null): void {
    if (parentId === null) return;
    const bucket = this.state.children.get(parentId);
    if (!bucket) return;
    bucket.delete(childId);
    if (bucket.size === 0) this.state.children.delete(parentId);
  }
}

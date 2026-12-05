/**
 * Process-wide LiveTree capability: shared across all HMR generations through the runtime's
 * HotResources registry so Session, Page, Process, and Terminal lifetimes stay coupled even
 * when an individual module or AgentState is replaced.
 *
 * LiveTreeModule itself has zero domain dependencies — each domain (Session, Terminal, and
 * later Page / Process) binds its own LiveNode / LiveAnchorResolver onto it.
 */
import { Interface, Module, Provide, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import {
  LiveTreeStore,
  type LiveAnchorResolver,
  type LiveAttachment,
  type LiveAttachOptions,
  type LiveCloseReason,
  type LiveId,
  type LiveKind,
  type LiveNode,
  type LiveState,
  type LiveTree as CoreLiveTree,
  type LiveTreeEvent,
} from "@prismshadow/penguin-core/live-tree";

export {
  isLiveParentUnavailableError,
  LiveParentUnavailableError,
  LiveTreeStore,
  liveId,
  parseLiveId,
  type LiveAnchorResolver,
  type LiveAttachment,
  type LiveAttachOptions,
  type LiveCloseContext,
  type LiveCloseReason,
  type LiveId,
  type LiveKind,
  type LiveNode,
  type LiveSignal,
  type LiveSnapshot,
  type LiveState,
  type LiveTreeEvent,
} from "@prismshadow/penguin-core/live-tree";

const LIVE_TREE_RESOURCE_ID = "live-tree:store";

/** Unified ownership & lifecycle tree for live runtime entities (Session, Page, Process, Terminal). */
@Interface()
export abstract class LiveTree {
  abstract attach(node: LiveNode, opts?: LiveAttachOptions): LiveAttachment;
  abstract reparent(id: LiveId, newParentId: LiveId | null): void;
  abstract close(id: LiveId, reason?: LiveCloseReason): Promise<void>;
  abstract closeNode(node: LiveNode, reason?: LiveCloseReason): Promise<void>;
  abstract isActive(id: LiveId): boolean;
  abstract stateOf(id: LiveId): LiveState | null;
  abstract get(id: LiveId): LiveNode | undefined;
  abstract parentOf(id: LiveId): LiveId | null;
  abstract rootOf(id: LiveId): LiveId | null;
  abstract childrenOf(id: LiveId, kind?: LiveKind): readonly LiveNode[];
  abstract subtreeOf(id: LiveId, kind?: LiveKind): readonly LiveNode[];
  abstract roots(kind?: LiveKind): readonly LiveNode[];
  abstract registerResolver(kind: LiveKind, resolver: LiveAnchorResolver): () => void;
  abstract onChange(listener: (event: LiveTreeEvent) => void): () => void;
}

export type _CheckLiveTree = LiveTreeStore extends LiveTree
  ? LiveTree extends CoreLiveTree
    ? true
    : never
  : never;

/** Provides the process-wide LiveTree store without depending on any business domain. */
@Module()
export class LiveTreeModule {
  @Provide() liveTree!: LiveTree;

  setup({ resources }: ClassCtx) {
    const existing = resources.claim<LiveTreeStore>(LIVE_TREE_RESOURCE_ID);
    const store = existing ?? new LiveTreeStore();
    if (!existing) resources.register(LIVE_TREE_RESOURCE_ID, store);
    this.liveTree = store;
  }
}

/**
 * Process-wide LiveTree capability: plain-data `LiveTreeState` survives HMR swaps in
 * `HotResources`, while `LiveTreeStore` logic reloads cleanly with every new generation
 * (PRFC-0002 / PRFC-0015). Zero domain dependencies.
 */
import { Interface, Module, Provide, type ClassCtx } from "@prismshadow/penguin-core/kernel";
import {
  LiveTreeStore,
  createLiveTreeState,
  type LiveAttachOptions,
  type LiveId,
  type LiveKind,
  type LiveNode,
  type LiveParentCheck,
  type LiveTree as CoreLiveTree,
  type LiveTreeState,
} from "@prismshadow/penguin-core/live-tree";

export {
  LiveParentUnavailableError,
  LiveTreeStore,
  createLiveTreeState,
  liveId,
  parseLiveId,
  type LiveAttachOptions,
  type LiveId,
  type LiveKind,
  type LiveNode,
  type LiveParentCheck,
  type LiveTreeState,
} from "@prismshadow/penguin-core/live-tree";

const LIVE_TREE_STATE_RESOURCE_ID = "live-tree:state";

/** Unified ownership & lifecycle tree for live runtime entities (Session, Page, Process, Terminal). */
@Interface()
export abstract class LiveTree {
  abstract attach(node: LiveNode, parentId: LiveId | null, opts?: LiveAttachOptions): () => void;
  abstract reparent(id: LiveId, newParentId: LiveId | null): void;
  abstract beginClose(id: LiveId): () => void;
  abstract closeChildren(id: LiveId): Promise<void>;
  abstract isClosing(id: LiveId): boolean;
  abstract isAvailable(id: LiveId): boolean;
  abstract registerParentCheck(kind: LiveKind, check: LiveParentCheck): () => void;
}

export type _CheckLiveTree = LiveTreeStore extends LiveTree
  ? LiveTree extends CoreLiveTree
    ? true
    : never
  : never;

/** Provides the process-wide LiveTree over shared plain-data state with zero domain dependencies. */
@Module()
export class LiveTreeModule {
  @Provide() liveTree!: LiveTree;

  setup({ resources }: ClassCtx) {
    const existing = resources.claim<LiveTreeState>(LIVE_TREE_STATE_RESOURCE_ID);
    const state = existing ?? createLiveTreeState();
    if (!existing) resources.register(LIVE_TREE_STATE_RESOURCE_ID, state);
    this.liveTree = new LiveTreeStore(state);
  }
}

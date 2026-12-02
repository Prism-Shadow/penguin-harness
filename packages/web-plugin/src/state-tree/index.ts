/**
 * `@prismshadow/penguin-web-plugin/state-tree` — the Web App's L1 UI state tree, the one tree
 * the Web App and every plugin slice hang their state from.
 *
 * The store (`createWebUiStateTree`) holds the tree and its named writes; the React half
 * (`WebUiStateTreeProvider`, the `use*` hooks) mounts it and reads it with fine-grained
 * subscriptions. The invariants the tree keeps — the URL alone decides the navigation, a
 * resource write targets its own `(scope, qid)` slot, scopes stay warm up to a bound with the
 * active one never evicted, plugin slices dispose on unregister and eviction, one transport to
 * the current entry server — are the store's own and are proven in this package's tests.
 */
export { createWebUiStateTree, shallowEqual } from "./store";
export type { WebUiStateTreeStore } from "./store";
export {
  useActiveScope,
  useActor,
  useHostCapabilities,
  useNavigation,
  useScopeResource,
  useScopeSlice,
  useStateTree,
  useStateTreeSelector,
  useTransport,
  useViewDraft,
  WebUiNavigationOverrideProvider,
  WebUiStateTreeProvider,
} from "./react";
export type { NavigationSource, WebUiStateTreeProviderProps } from "./react";
export type {
  ActorState,
  CreateWebUiStateTreeOptions,
  DraftAttachment,
  DraftState,
  GlobalState,
  HostCapabilitiesState,
  NavigationState,
  OverlayEntry,
  OverlaysState,
  PaneState,
  ResourceEntry,
  ResourcePatch,
  ResourceStatus,
  ScopeDescriptor,
  ScopeEntry,
  ScopeResourceWriteToken,
  ScopeSliceContext,
  ScopeSliceFactory,
  ScopeSliceInstance,
  ScopeStatus,
  TransportEvent,
  TransportState,
  TransportStatus,
  ViewState,
  WebUiStateTree,
} from "./types";

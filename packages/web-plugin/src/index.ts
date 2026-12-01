/**
 * `@prismshadow/penguin-web-plugin` — what a shipped plugin's web half may use of the Web App.
 *
 * A plugin's web half is TypeScript source the Web App compiles with itself (its package's
 * `exports["./web"]`, under `src/web/`). Besides this package it imports only
 * `@prismshadow/penguin-ui`, React and the kernel's decorators; it never imports the Web App, and
 * the Web App never imports it except through the generated list of shipped plugins. The host
 * abilities here forward to the Web App's own (bridge.ts); the slot types are the ones the Web
 * App declares its slots with (slots.ts); the string tables follow the language on screen
 * (strings.ts); and the state tree (state-tree/) is the one UI tree the Web App and every
 * plugin's slices hang their state from, re-exported beside the face it may grow on.
 */
export {
  ApiError,
  apiErrorText,
  apiFetch,
  currentDockScope,
  failureNode,
  failureOf,
  formatBytes,
  formatDateTime,
  formatRelativeLong,
  formatRelativeShort,
  isOpenPageDrag,
  isTabShown,
  navigate,
  openPanel,
  requestSettings,
  subscribeUserEvents,
  toastApiError,
  toneDot,
  toneInk,
  toneSurface,
} from "./bridge";
export {
  createWebUiStateTree,
  shallowEqual,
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
  WebUiStateTreeProvider,
} from "./state-tree/index";
export type {
  ActorState,
  CreateWebUiStateTreeOptions,
  DraftAttachment,
  DraftState,
  GlobalState,
  HostCapabilitiesState,
  NavigationSource,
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
  WebUiStateTreeProviderProps,
  WebUiStateTreeStore,
} from "./state-tree/index";
export type {
  ApiErrorClass,
  ApiErrorShape,
  ApiFetchOptions,
  DockPosition,
  FailureContext,
  Tone,
  UserChannelEvent,
} from "./bridge";
export { defineStrings, webLocale } from "./strings";
export type { WebLocale } from "./strings";
export type {
  DockLayoutListener,
  DockPanelBody,
  DockPanelData,
  DockPanelDefinition,
  SessionWorkbenchScope,
  DockScopeChange,
  DockScopeListener,
  LinkAction,
  LinkRow,
  Ordered,
  ServerModuleData,
  SessionHandover,
  SettingsPageProps,
  SettingsSectionCode,
  SettingsSectionData,
  UserEventHandler,
} from "./slots";

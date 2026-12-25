/**
 * `@prismshadow/penguin-web-plugin` — what a shipped plugin's web half may use of the Web App.
 *
 * A plugin's web half is TypeScript source the Web App compiles with itself (its package's
 * `exports["./web"]`, under `src/web/`). Besides this package it imports only
 * `@prismshadow/penguin-kit`, React and the kernel's decorators; it never imports the Web App, and
 * the Web App never imports it except through the generated list of shipped plugins. The host
 * abilities here forward to the Web App's own (bridge.ts); the slot types are the ones the Web
 * App declares its slots with (slots.ts); the string tables follow the language on screen
 * (strings.ts).
 *
 * A plugin from elsewhere is compiled on the machine it runs on and gets its imports from the app's
 * import map (packages/web/scripts/plugin-shared-runtime.ts), which has no `penguin-kit` yet: it
 * draws with `@prismshadow/penguin-ui`.
 */
export {
  ApiError,
  apiErrorText,
  apiFetch,
  currentDockScope,
  failureNode,
  failureOf,
  failureWords,
  formatBytes,
  formatDateTime,
  formatRelativeLong,
  formatRelativeShort,
  isOpenPageDrag,
  isTabShown,
  navigate,
  offerPanel,
  openPanel,
  pinnedSessions,
  requestSettings,
  retryDownload,
  revealDownload,
  startDownload,
  subscribeUserEvents,
  toastApiError,
  toneDot,
  toneInk,
  toneSurface,
  useDownload,
  useFormatMoney,
} from "./bridge";
export type {
  ApiErrorClass,
  ApiErrorShape,
  ApiFetchOptions,
  DockPosition,
  DownloadRequest,
  DownloadState,
  DownloadView,
  FailureContext,
  Tone,
  UserChannelEvent,
} from "./bridge";
export type {
  ErrorReport,
  Failure,
  InstallKind,
  ReportEnvironment,
  ReportFact,
  ReportMask,
} from "./failure";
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
  SettingsSearchEntry,
  SettingsSectionCode,
  SettingsSubPageCode,
  SettingsSectionData,
  UserEventHandler,
} from "./slots";

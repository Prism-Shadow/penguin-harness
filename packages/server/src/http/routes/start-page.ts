/**
 * The start page's contributed counts: moved to the setting domain library
 * (@prismshadow/penguin-library-setting/start-page, services+routes restack S14) — a pure
 * kernel module with no capability of its own. This file re-exports the moved shapes for the
 * server's own import paths.
 */
export {
  StartPageModule,
  type StartMetricContribution,
  type StartMetricData,
  type StartPage,
  type StartPageSlots,
} from "@prismshadow/penguin-library-setting/start-page";

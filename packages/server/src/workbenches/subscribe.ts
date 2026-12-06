/**
 * The workbench subscriptions moved to the workbenches domain package
 * (`@prismshadow/penguin-library-workbench`, `subscribe`); this path re-exports them
 * unchanged so the server's own import paths keep one site.
 */
export {
  IDLE_RELEASE_MS,
  WorkbenchSubscriptions,
} from "@prismshadow/penguin-library-workbench/subscribe";
export type { WorkbenchSubscriptionDeps } from "@prismshadow/penguin-library-workbench/subscribe";

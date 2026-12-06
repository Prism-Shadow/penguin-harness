/**
 * Admin server-settings routes: the route group moved to the setting domain library
 * (@prismshadow/penguin-library-setting/admin-settings-routes, services+routes restack S14).
 * This file re-exports the moved shapes for the server's own import paths; the @Component
 * that composes the group into the platform tree is AdminRoutes (http/routes/admin.ts), which
 * binds the group's server-side ports (the proxy dispatcher applier, the URL normalizer and
 * the reachability probe).
 */
export {
  adminSettingsRoutes,
  type AdminSettingsRouteDeps,
} from "@prismshadow/penguin-library-setting/admin-settings-routes";

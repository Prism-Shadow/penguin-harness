/**
 * Install-identity route: moved to the setting domain library
 * (@prismshadow/penguin-library-setting/install-routes, services+routes restack S14), which
 * also holds its @Component (its only capability is the host Config). This file re-exports the
 * moved shapes for the server's own import paths.
 */
export {
  InstallRoutes,
  installRoutes,
  type InstallResponse,
  type InstallRouteDeps,
} from "@prismshadow/penguin-library-setting/install-routes";

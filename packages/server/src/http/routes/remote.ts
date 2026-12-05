/**
 * Remote-session exchange: moved to the setting domain library
 * (@prismshadow/penguin-library-setting/remote-routes, services+routes restack S14), which
 * also holds its @Component (its only capability is the auth service). This file re-exports
 * the moved shapes for the server's own import paths.
 */
export {
  RemoteRoutes,
  remoteRoutes,
  type RemoteSessionResponse,
} from "@prismshadow/penguin-library-setting/remote-routes";

/**
 * Version routes: the route group moved to the setting domain library
 * (@prismshadow/penguin-library-setting/version-routes, services+routes restack S14). The
 * server keeps the @Component (services/update-check-service.ts's VersionModule, which binds
 * the group's server-side ports: the version report, the update check and job, the restart
 * control and the harness history) and re-exports the moved shapes for the server's own
 * import paths. The run classifier stays with the update job in the server; re-exported here
 * so its unit tests keep their import.
 */
export {
  versionRoutes,
  type RestartControl,
  type RestartResponse,
  type UpdateCheckResponse,
  type UpdateJobPhase,
  type UpdateJobStatus,
  type UpdateRunResponse,
  type VersionHistoryDiffResponse,
  type VersionHistoryResponse,
  type VersionResponse,
  type VersionRollbackResponse,
  type VersionRouteDeps,
} from "@prismshadow/penguin-library-setting/version-routes";
export { classifyUpdateRun } from "../../services/update-job.js";

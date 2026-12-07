/**
 * The error_records persistence recorder (ErrorRecorder): moved to the observability domain
 * package (`@prismshadow/penguin-library-observability/error-recorder`); re-exported here for
 * the server's existing import paths. This shim is removed in PR-5.
 */
export * from "@prismshadow/penguin-library-observability/error-recorder";

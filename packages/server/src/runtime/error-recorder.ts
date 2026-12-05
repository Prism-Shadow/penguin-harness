/**
 * The error_records persistence recorder (ErrorRecorder): moved to the session domain package
 * (`@prismshadow/penguin-library-session/runtime/error-recorder`, server-split PR-4); re-exported
 * here for the server's existing import paths. This shim is removed in PR-5.
 */
export * from "@prismshadow/penguin-library-session/runtime/error-recorder";

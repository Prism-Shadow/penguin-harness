/**
 * The ModelScope key-authorization routes moved to the model domain package
 * (@prismshadow/penguin-library-model/modelscope-auth-routes, server split PR-3 routes
 * restack S13). This file re-exports the moved shapes so the server's own import paths keep
 * working.
 */
export * from "@prismshadow/penguin-library-model/modelscope-auth-routes";

/**
 * The model & credential config routes moved to the model domain package
 * (@prismshadow/penguin-library-model/models-routes, server split PR-3 routes restack S13):
 * the routes and their validators speak only model vocabulary there, reaching the server's
 * mechanisms through the narrow ports beside them. This file re-exports the moved shapes so
 * the server's own import paths keep working.
 */
export * from "@prismshadow/penguin-library-model/models-routes";

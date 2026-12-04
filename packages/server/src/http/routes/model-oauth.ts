/**
 * The provider key-minting routes moved to the model domain package
 * (@prismshadow/penguin-library-model/model-oauth-routes, server split PR-3 routes restack
 * S13). This file re-exports the moved shapes so the server's own import paths keep working.
 */
export * from "@prismshadow/penguin-library-model/model-oauth-routes";

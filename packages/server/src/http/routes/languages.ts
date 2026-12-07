/**
 * The languages routes moved to the settings domain package
 * (@prismshadow/penguin-library-setting/languages-routes): the routes and their module
 * component have no server-internal dependency there. This file re-exports the moved shapes
 * so the server's own import paths keep working.
 */
export * from "@prismshadow/penguin-library-setting/languages-routes";

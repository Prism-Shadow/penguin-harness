/**
 * The skills routes moved to the plugin library package
 * (@prismshadow/penguin-library-plugin/routes/skills): the route factory has no
 * server-internal dependency there. This file re-exports the moved shapes so the server's
 * own import paths keep working.
 */
export * from "@prismshadow/penguin-library-plugin/routes/skills";

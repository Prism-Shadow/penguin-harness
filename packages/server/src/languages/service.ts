/**
 * The languages floor moved to the settings domain package
 * (@prismshadow/penguin-library-setting/languages-service): the service, its `Languages`
 * interface and the module that provides it speak library vocabulary and carry no server
 * dependency there. This file re-exports the moved shapes so the server's own import paths
 * keep working.
 */
export * from "@prismshadow/penguin-library-setting/languages-service";

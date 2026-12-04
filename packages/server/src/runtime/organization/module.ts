/**
 * Compat shim: the company-mode assembly module now lives in the platform
 * library (`@prismshadow/penguin-library-platform/organization/module`).
 * Every existing import site keeps working through this re-export; the shim
 * goes away once the platform package is wired and the old import sites are
 * repointed.
 */
export * from "@prismshadow/penguin-library-platform/organization/module";

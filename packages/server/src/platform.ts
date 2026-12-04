/**
 * The platform assembly's old address: the module tree (PlatformModule, its groups and
 * Startup) and the booter's platformDef moved to library/platform/src/platform.ts, and
 * this file only re-exports them at the path the HMR shell (hmr/platform.ts), the entry
 * (hmr/entry.ts) and the tests have always found.
 */
export * from "../../../library/platform/src/platform.js";

/**
 * The fallback Session title moved to the session domain package
 * (@prismshadow/penguin-library-session/runtime/fallback-title, server-split PR-4, which
 * moved the title generator next to it); this file re-exports it unchanged for every
 * consumer of `@prismshadow/penguin-library-trace/titles` so both fallbacks stay one
 * algorithm.
 */
export { fallbackTitle } from "@prismshadow/penguin-library-session/runtime/fallback-title";

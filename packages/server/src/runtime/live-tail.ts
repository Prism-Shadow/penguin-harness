/**
 * The live tail of a running Session's stream (LiveTailTracker, envelopeDigest): moved to the session domain package
 * (`@prismshadow/penguin-library-session/runtime/live-tail`, server-split PR-4); re-exported
 * here for the server's existing import paths. This shim is removed in PR-5.
 */
export * from "@prismshadow/penguin-library-session/runtime/live-tail";

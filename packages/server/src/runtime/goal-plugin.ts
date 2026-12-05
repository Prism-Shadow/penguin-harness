/**
 * The goal plugin's disk probe and its refusal (hasGoalHookPackage): moved to the session domain package
 * (`@prismshadow/penguin-library-session/runtime/goal-plugin`, server-split PR-4); re-exported
 * here for the server's existing import paths. This shim is removed in PR-5.
 */
export * from "@prismshadow/penguin-library-session/runtime/goal-plugin";

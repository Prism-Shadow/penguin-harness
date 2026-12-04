/**
 * The session runtime's in-memory state store (AgentStateStore): moved to the session domain package
 * (`@prismshadow/penguin-library-session/runtime/agent-state`, server-split PR-4); re-exported
 * here for the server's existing import paths. This shim is removed in PR-5.
 */
export * from "@prismshadow/penguin-library-session/runtime/agent-state";

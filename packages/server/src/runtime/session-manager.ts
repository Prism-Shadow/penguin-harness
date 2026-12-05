/**
 * The Active Session runtime moved to the platform library package
 * (@prismshadow/penguin-library-platform); this file re-exports it at the path the server's
 * own import sites and the platform bundle have always used. The runtime primitives it
 * builds on (approvals, the channel hub, the title generator, …) move to the session
 * library's `runtime/` subpaths in the same slice of the server split; the shims that
 * re-pointed the server at them are removed once the split's PR-5 drains the old paths.
 */
export * from "@prismshadow/penguin-library-platform/session-manager";

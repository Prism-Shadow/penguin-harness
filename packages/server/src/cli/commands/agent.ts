/**
 * `penguin agent` moved to the agent domain library (@prismshadow/penguin-library-agent/cli,
 * services+http+cli restack S8) — the command is the server resource API's client, and the
 * domain owns its vocabulary. Re-exported so the CLI's import paths keep their spelling.
 */
export * from "@prismshadow/penguin-library-agent/cli";

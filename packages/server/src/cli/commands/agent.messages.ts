/**
 * The agent command's message group moved to the agent domain library
 * (@prismshadow/penguin-library-agent/cli, services+http+cli restack S8); the host's table
 * spreads it in from there. Re-exported so existing importers keep their spelling.
 */
export * from "@prismshadow/penguin-library-agent/cli";

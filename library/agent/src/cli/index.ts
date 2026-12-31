/**
 * The agent domain's CLI face: `penguin agent` — listing and creation, the public API and its
 * keys, and export/import — as a contribution to the CLI's `CliCommandsModule.commands`, and the
 * message group the CLI host's table spreads in. The connection client, the terminal input and
 * the table renderer live in the CLI face (`@prismshadow/penguin-library-cli`); the approval
 * parsing the session commands share, in the session domain's face
 * (`@prismshadow/penguin-library-session/cli`). Nothing here imports the server: a host hands
 * each register the bundle it guarantees (the CLI's full `Messages` satisfies
 * {@link AgentMessages}).
 */
export * from "./agents.js";
export * from "./agent.js";
export * from "./agent-archive.js";
export * from "./agent.messages.js";

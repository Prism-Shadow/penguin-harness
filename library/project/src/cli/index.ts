/**
 * The project domain's CLI face: `penguin project` (the listing) and `penguin config` — a
 * Project's models, its groups' connections, the Agent vault and the UI language — as
 * contributions to the CLI's `CliCommandsModule.commands`, and the message groups the CLI
 * host's table spreads in. The config commands work on the data root directly: the `--root`
 * resolution and the API-key masking live in the CLI face
 * (`@prismshadow/penguin-library-cli`), the shell startup-file writer for `config lang` in the
 * settings domain (`@prismshadow/penguin-library-setting`), and the confirmation parsing the
 * language restart shares with the session commands in the session domain's face
 * (`@prismshadow/penguin-library-session/cli`). Nothing here imports the server: a host hands
 * each register the bundle it guarantees (the CLI's full `Messages` satisfies
 * {@link ProjectMessages} and {@link ConfigMessages}).
 */
export * from "./project.js";
export * from "./project.messages.js";
export * from "./config.js";
export * from "./config-compaction.js";
export * from "./config-format.js";
export * from "./config-group.js";
export * from "./config-model.js";
export * from "./config.messages.js";

/**
 * The session domain's CLI module: the schedule command as a `@Component` contribution to the
 * CLI's `CliCommandsModule.commands` slot, the approval parsing the session commands share, the
 * session-API helper the server-backed commands reach (`getSessionInfo`), the terminal palette
 * they render with, and the message groups the host's table spreads in (schedule, session,
 * run, chat, ls, log, input, exec, render, session-runtime). The connection client, stored
 * sign-in, terminal input and table renderer live in the CLI face
 * (`@prismshadow/penguin-library-cli`) and are re-exported there; nothing here imports the server.
 *
 * The CLI collects the contributions at boot (its generated table carries this package's
 * manifest); a host hands each register the message bundle it guarantees (`CliHostMessages`
 * plus the group the command contributes).
 */
export * from "./approval.js";
export * from "./approval-answer.js";
export * from "./render.js";
export * from "./server-session.js";
export * from "./schedule.js";
export * from "./schedule.messages.js";
export * from "./session.messages.js";
export * from "./session-runtime.messages.js";
export * from "./run.messages.js";
export * from "./chat.messages.js";
export * from "./ls.messages.js";
export * from "./log.messages.js";
export * from "./input.messages.js";
export * from "./exec.messages.js";
export * from "./render.messages.js";

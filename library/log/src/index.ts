/**
 * L1 process logging package (`@prismshadow/penguin-library-log`).
 *
 * Hosts the injectable line-oriented log contract (`Log`), its default console
 * implementation (`ConsoleLog`), and the standalone module wrapper (`LogModule`).
 */
export { Log, ConsoleLog } from "./log.js";
export { LogModule } from "./plugin.js";
export { default } from "./plugin.js";

/**
 * L1 process logging package (`@prismshadow/penguin-library-log`).
 *
 * Hosts the injectable leveled log contract (`Log`), its default console
 * implementation (`ConsoleLog`) with automatic per-consumer binding and
 * formatted output, test sink helpers (`sinkLog`), and `LogModule`.
 */
export { ConsoleLog, formatLogLine, Log, parseLogFilter, sinkLog } from "./log.js";
export type { ConsoleLogOptions, LogFilter, LogFilterLevel, LogLevel } from "./log.js";
export { LogModule } from "./plugin.js";
export { default } from "./plugin.js";

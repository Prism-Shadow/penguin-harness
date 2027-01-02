/**
 * Shared browser UI runtime location and static Web App file container contract.
 * Owned here in the HTTP vocabulary layer so both the workbench page runtime and
 * the plugin browser-module compiler read the same path and file handle without
 * depending on each other.
 */

/** Where the browser UI runtime lies among the Web App's files. */
export const UI_RUNTIME_DIR = "workbench-runtime";

/** The Web App's files as this server holds them: on disk, or pushed and held in memory. */
export type WebFiles = { kind: "mem"; files: Map<string, Buffer> } | { kind: "dir"; dir: string };

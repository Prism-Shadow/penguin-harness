/**
 * The backup file of a whole data root (PRFC-0049): its format, its encrypted secrets and its
 * reader. Core's `./backup` subpath: the restore (data-root-restore/) reads it, and the backup
 * plugin (`@penguinharness/backup`) writes it.
 */
export * from "./format.js";
export * from "./secrets.js";
export * from "./read.js";

/**
 * Moved to the CLI face (`@prismshadow/penguin-library-cli/table`, alongside the renderer that
 * was already there). Re-exported so the server's existing importers, and the
 * `@prismshadow/penguin-server/cli` subpath the CLI reads, keep their spelling.
 */
export * from "@prismshadow/penguin-library-cli/table";

/** Picking an Agent package to import: a zip export (`<agentId>-<yyyymmdd>.zip`), or an older `.tar.gz` snapshot package. */

/**
 * macOS pickers know no `.tar.gz`: the gzip types and the bare `.gz` keep an older package
 * selectable. The server checks what it gets.
 */
export const ARCHIVE_ACCEPT =
  ".zip,application/zip,.tar.gz,.tgz,.gz,application/gzip,application/x-gzip";

/** The id a file name suggests: `<id>-<yyyymmdd>.zip`, `<id>.zip` and `<id>-v<n>.tar.gz` give `<id>`. */
export const agentIdFromArchiveName = (fileName: string): string =>
  fileName.replace(/\.(zip|tar\.gz|tgz|gz)$/i, "").replace(/-(\d{8}|v\d+)$/, "");

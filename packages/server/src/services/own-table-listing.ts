/**
 * Lists packages in this server's own `[plugins.<machineId>]` table of one Project by editing
 * its config file directly: moved to the setting domain library
 * (@prismshadow/penguin-library-setting/own-table-listing, services+routes restack S14). This
 * file re-exports the moved shapes for the server's own import paths.
 */
export {
  listInOwnTable,
  UnparseableConfig,
} from "@prismshadow/penguin-library-setting/own-table-listing";

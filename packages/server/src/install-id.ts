/**
 * Install identity of a data root (`<root>/install-id`), moved to the setting domain library
 * (@prismshadow/penguin-library-setting/install-id, services+routes restack S14) together with
 * the install route that serves it. This file re-exports the moved shapes for the server's own
 * import paths.
 */
export {
  ensureInstallId,
  installIdPath,
  readInstallId,
} from "@prismshadow/penguin-library-setting/install-id";

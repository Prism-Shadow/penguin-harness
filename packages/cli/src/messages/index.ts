/**
 * The CLI host's composed message table. All host groups (including serve, update and version,
 * shared through `@prismshadow/penguin-library-cli/messages`) live on `@prismshadow/penguin-server/cli`'s
 * `Messages` so both the bundled CLI and existing `@prismshadow/penguin-server/cli` consumers
 * receive the complete table.
 */
import type { Messages } from "@prismshadow/penguin-server/cli";

/** The CLI host's whole message table. */
export type CliMessages = Messages;

export {
  getMessages,
  resolveLanguage,
  serveEn,
  serveZh,
  updateEn,
  updateZh,
  versionEn,
  versionZh,
  type InstallerSource,
  type Language,
  type Messages,
  type ServeText,
  type UpdateText,
  type VersionText,
  type WebProbeFailureKind,
} from "@prismshadow/penguin-server/cli";

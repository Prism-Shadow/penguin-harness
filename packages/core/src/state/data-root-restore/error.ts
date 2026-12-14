/**
 * Why a restore stopped. The message is the sentence a person reads — the CLI prints it, the
 * desktop app shows it — so it says what is wrong, what was left as it was, and what to do.
 */
export type RestoreErrorCode =
  /** A live server holds the target data root: stop it first. */
  | "server_holds_root"
  /** The file is not a backup, or not a complete one. */
  | "not_a_backup"
  /** A file entry's checksum does not match: the backup is damaged. */
  | "damaged"
  /** The backup's format is newer than this build reads. */
  | "format_too_new"
  /** The backup's database has migrations this build does not know. */
  | "database_too_new"
  /** The passphrase does not open the backup's secrets. */
  | "wrong_passphrase"
  /** The backup has secrets and neither a passphrase nor "skip the secrets" was given. */
  | "passphrase_required"
  /** Another restore of the same data root is under way. */
  | "restore_busy"
  /** Windows would not move the data root aside: a program holds it, or a file in it, open. */
  | "folder_in_use";

export class RestoreError extends Error {
  override readonly name = "RestoreError";
  constructor(
    readonly code: RestoreErrorCode,
    message: string,
  ) {
    super(message);
  }
}

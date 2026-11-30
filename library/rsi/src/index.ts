/**
 * The RSI API store as a library package: the RsiStore mechanism (the contract the rsi_* repo
 * implements), its row vocabulary, and the content-addressed blob store that holds a pushed
 * Session's records. One package, no server dependencies - the repo takes the Db capability from
 * @prismshadow/penguin-library-db and the wire types from @prismshadow/rsi-protocol.
 *
 * Subpaths:
 * - `.` - the contract, its vocabulary, the repo and the blob store.
 * - `./rsi` - the contract module on its own.
 * - `./rsi-repo` - the storing component.
 * - `./blob-store` - the records' file store.
 */
export { RsiStore, RsiRevisionNotMonotonicError } from "./rsi.js";
export type {
  CommitRevisionInput,
  DeleteSourceResult,
  ListSessionsOptions,
  PurgeExpiredResult,
  PurgeRevisionResult,
  RemovedSkillBackup,
  RsiRevisionPinRow,
  RsiRevisionRow,
  RsiSessionRow,
  RsiSkillBackupEntry,
  RsiSkillBackupRow,
  RsiSkillPushReceiptRow,
  RsiSourceRow,
  RsiSyncState,
  RsiTokenInsert,
  RsiTokenRole,
  RsiTokenRow,
  UpdateSourceConnectionInput,
} from "./rsi.js";
export { RsiRepo } from "./rsi-repo.js";
export { RsiBlobStore, RsiBlobError } from "./blob-store.js";
export type { RsiBlobErrorCode } from "./blob-store.js";

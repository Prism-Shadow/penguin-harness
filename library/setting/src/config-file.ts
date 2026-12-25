/**
 * Re-exports the OS-locked, concurrency-safe configuration file abstractions from
 * `@prismshadow/penguin-core/config-file` so core state helpers and all library
 * domains share a single lock barrier, lockfile directory, and format implementation.
 */
export {
  ConfigConflictError,
  ConfigCorruptError,
  ConfigFile,
  ConfigValidationError,
  TomlConfigFile,
  YamlConfigFile,
  configLockDir,
  type ConfigBackend,
  type ConfigFileOptions,
  type ConfigFileWatcher,
  type RawUpdateOutcome,
  type SectionUpdateOutcome,
  type TableUpdateOutcome,
  type TomlConfigFileOptions,
  type YamlUpdateOutcome,
} from "@prismshadow/penguin-core/config-file";

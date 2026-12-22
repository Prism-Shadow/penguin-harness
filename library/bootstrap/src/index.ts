/**
 * Shared pinned-release bootstrap staging and manifest validation.
 *
 * Node-only library with no Harness DI; consumed by the standalone installer
 * (`scripts/runtime/installer.ts`) and `penguin update --check`.
 */
export {
  isSupportedTarget,
  manifestHotGuardReason,
  manifestRolePins,
  parseManifest,
  residentStampForManifest,
  runtimePackageForTarget,
  SUPPORTED_TARGETS,
  type Manifest,
  type ManifestEntry,
  type ManifestRole,
  type ManifestTarget,
  type ParseManifestOptions,
  type ResidentStamp,
} from "./manifest.js";
export {
  bootstrap,
  extractActiveAppPluginsArchive,
  prepareLocalGeneration,
  readResidentStamp,
  stageManifestLibraries,
  type BootstrapOptions,
  type BootstrapResult,
  type PreparedLocalGeneration,
} from "./stage.js";

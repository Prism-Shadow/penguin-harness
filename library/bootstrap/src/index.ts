/**
 * Shared pinned-release bootstrap staging and manifest validation.
 *
 * Node-only library with no Harness DI; consumed by the standalone installer
 * (`scripts/runtime/installer.ts`).
 */
export {
  isSupportedTarget,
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
export { bootstrap, type BootstrapOptions, type BootstrapResult } from "./stage.js";

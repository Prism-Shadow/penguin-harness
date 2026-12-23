/**
 * Shared pinned-release bootstrap staging and manifest validation.
 *
 * Node-only library with no Harness DI; consumed by the standalone installer
 * (`library/bootstrap/src/cli.ts`).
 */
export {
  isSupportedTarget,
  manifestHotGuardReason,
  parseManifest,
  residentStampForManifest,
  SUPPORTED_TARGETS,
  type Manifest,
  type ManifestEntry,
  type ManifestRole,
  type ManifestTarget,
  type ParseManifestOptions,
  type ResidentStamp,
} from "./manifest.js";
export { resolveResidentInstall } from "./carried-store.js";
export {
  bootstrap,
  prepareLocalSelection,
  type BootstrapOptions,
  type BootstrapResult,
} from "./stage.js";

import {
  writeActiveRuntimePointer,
  type ActiveRuntimePointer,
} from "@prismshadow/penguin-library-runtime-node/pointer";
import {
  resolveEmbeddedRuntime,
  type ResolvedRuntime,
} from "@prismshadow/penguin-library-runtime-node/providers";
import { parseGuiSupervisorTransferNotice } from "@prismshadow/penguin-library-runtime-node/handoff";
export { parseGuiSupervisorTransferNotice };

export interface ElectronEmbeddedRuntimeOptions {
  /** Path to the Electron executable (e.g. `process.execPath`). */
  electronExecPath: string;
  /** Embedded Node version inside Electron (e.g. `process.versions.node`). */
  nodeVersion?: string;
  /** Required Node SemVer range for the HMR layer / platform. */
  compatRange?: string;
}

/**
 * PRFC-0012 `embedded` provider for `library/runtime/electron`:
 * Declares Electron's embedded Node runtime as the active server runtime, suppressing
 * redundant `managed` runtime-node downloads when running under Electron.
 */
export function resolveElectronEmbeddedRuntime(
  opts: ElectronEmbeddedRuntimeOptions,
): ResolvedRuntime {
  return resolveEmbeddedRuntime({
    binaryPath: opts.electronExecPath,
    version: opts.nodeVersion ?? process.versions.node,
    compatRange: opts.compatRange ?? ">=24.0.0 <25.0.0",
  });
}

/**
 * Publishes the shared `hmr/active-runtime.{json,env}` pointer for an Electron `embedded`
 * installation so `PRFC-0013` Command Dispatch shims resolve the active runtime cleanly.
 */
export function publishElectronActiveRuntime(
  root: string,
  opts: ElectronEmbeddedRuntimeOptions,
): ActiveRuntimePointer {
  const resolved = resolveElectronEmbeddedRuntime(opts);
  return writeActiveRuntimePointer(root, {
    provider: "embedded",
    runtime: "electron",
    version: resolved.version,
    binaryPath: resolved.binaryPath,
  });
}


/**
 * The Sandbox card's live status, as the server has always served it: the status contributor
 * and the reads behind it are `@prismshadow/penguin-library-sandbox`, and this file re-exports
 * them at the path the platform bundle has always found. It also binds the two ports the
 * contributor reads through (./contract.ts in the library): the settings machinery's table
 * resolver (../plugin/config.js) and the embedded plugin index's backend defaults
 * (../plugin/registry.js), which only the server can name.
 */
import { resolveTable } from "@prismshadow/penguin-library-plugin/config";
import { sandboxDefaultsFor } from "@prismshadow/penguin-library-plugin/registry";
import {
  bindSandboxBackendDefaults,
  bindSandboxTableResolver,
} from "@prismshadow/penguin-library-sandbox/contract";

export {
  SandboxSettingsStatus,
  backendChecks,
} from "@prismshadow/penguin-library-sandbox/settings-status";
export {
  enforcementNotice,
  unavailableClosedTemp,
  unavailableNetworks,
} from "@prismshadow/penguin-library-sandbox/status";

bindSandboxTableResolver(resolveTable);
bindSandboxBackendDefaults(sandboxDefaultsFor);

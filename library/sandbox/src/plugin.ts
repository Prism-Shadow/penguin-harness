import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { SandboxSettings } from "./settings-store.js";
import { SandboxSettingsStatus } from "./settings-status.js";

/**
 * Sandbox settings as a group of their own: the sandbox service boots on the capability-free
 * floor, while its settings group and the node applying it need plugin configuration (and
 * through it the database), so they sit above it.
 */
@Module({
  children: [SandboxSettings, SandboxSettingsStatus],
  exports: [],
})
export class SandboxSettingsModule {}

export default { modules: [SandboxSettingsModule] } satisfies Plugin;

/**
 * Packaged L2 SDK Agent acquisition plugin (`@prismshadow/penguin-plugin-sdk-agent`).
 *
 * Opens an EXISTING Agent under `<root>/projects/<projectId>/agents/<agentId>` (rejecting any
 * conflicting caller-supplied `target.agentDir`) and returns a fresh SDK `Agent` bound with the
 * caller's environment/assembly callbacks:
 * - Independent of Penguin Server, HMR, HTTP transport, and `web.db`.
 * - Never initializes or creates Agent state on disk as a side effect.
 * - Preserves valid legacy 0.2.x data roots via `ensureDataRootLayout` before opening.
 * - Raises transport-free `AgentNotFoundError` for missing Agents while surfacing corrupted
 *   `system_config.yaml` validation errors unchanged.
 * - Never caches per-Agent singletons: every acquisition returns a fresh SDK `Agent`.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { Component, Module, type Opaque } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import {
  Agent,
  agentDir,
  assertValidId,
  ensureDataRootLayout,
  loadAgentState,
  loadProjectConfig,
} from "@prismshadow/penguin-core";
import {
  AgentNotFoundError,
  SdkAgentAcquisition,
  type SdkAgentBindings,
  type SdkAgentOpenTarget,
} from "../../src/sdk-agent.js";

function isMissingPathError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * Opens an existing Agent on disk and constructs a fresh SDK `Agent` bound with `bindings`.
 * Never creates files or directories on disk; throws `AgentNotFoundError` when absent.
 */
export async function openExistingSdkAgent(
  target: SdkAgentOpenTarget,
  bindings: SdkAgentBindings = {},
): Promise<Agent> {
  assertValidId("project_id", target.projectId);
  assertValidId("agent_id", target.agentId);
  const canonicalDir = path.resolve(agentDir(target.root, target.projectId, target.agentId));
  if (target.agentDir !== undefined && path.resolve(target.agentDir) !== canonicalDir) {
    throw new Error(
      `Supplied agentDir '${target.agentDir}' does not match canonical Agent directory '${canonicalDir}'`,
    );
  }
  await ensureDataRootLayout(target.root);

  const configPath = path.join(canonicalDir, "agent_state", "system_config.yaml");
  try {
    const cfgStat = await fs.stat(configPath);
    if (!cfgStat.isFile()) {
      throw new AgentNotFoundError(target.projectId, target.agentId);
    }
  } catch (err) {
    if (err instanceof AgentNotFoundError) throw err;
    if (isMissingPathError(err)) throw new AgentNotFoundError(target.projectId, target.agentId);
    throw err;
  }

  let state;
  try {
    state = await loadAgentState({
      root: target.root,
      projectId: target.projectId,
      agentId: target.agentId,
    });
  } catch (err) {
    // Guard against a concurrent deletion between stat and loadAgentState without masking
    // operational filesystem errors (e.g. EACCES) as AgentNotFoundError.
    let missing = false;
    try {
      missing = !(await fs.stat(configPath)).isFile();
    } catch (statErr) {
      missing = isMissingPathError(statErr);
    }
    if (missing) throw new AgentNotFoundError(target.projectId, target.agentId);
    throw err;
  }

  const projectConfig = await loadProjectConfig(state.root, state.projectId);
  return new Agent(
    state,
    projectConfig,
    bindings.proxyEnv,
    bindings.controlEnv,
    bindings.pathPrepend,
    bindings.confineSpawn,
    bindings.assembly,
  );
}

@Component()
export class CoreSdkAgentAcquisition implements SdkAgentAcquisition {
  openExisting(
    target: SdkAgentOpenTarget,
    bindings?: SdkAgentBindings,
  ): Promise<Opaque<"Agent", Agent>> {
    return openExistingSdkAgent(target, bindings);
  }
}

@Module({
  children: [CoreSdkAgentAcquisition],
  exports: [SdkAgentAcquisition],
})
export class SdkAgentModule {}

export default { modules: [SdkAgentModule] } satisfies Plugin;

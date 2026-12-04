import { spawnSync } from "node:child_process";
import { pruneInactiveManagedRuntimes } from "@prismshadow/penguin-library-runtime-node/store";
import {
  BootContractError,
  readHarnessMetaForBoot,
  resolveBootContract,
  resolveBootDataRoot,
  type BootCapabilityTier,
  type BootChannel,
  type ChannelOverride,
  type ResolvedBootPlan,
} from "./contract.js";

export interface CommandDispatchOptions {
  channel: BootChannel;
  tier?: BootCapabilityTier;
  argv: readonly string[];
  env?: NodeJS.ProcessEnv;
  defaultRoot?: string;
  channelOverride?: ChannelOverride | null;
  fallbackRuntime?: { provider: "managed" | "system" | "embedded"; version: string; binaryPath: string } | null;
  fallbackCliEntry?: string | null;
}

export interface CommandDispatchInvocation {
  plan: ResolvedBootPlan;
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

/**
 * PRFC-0013 §2 Read-Only Command Dispatch (`penguin ...` for humans, scripts, CI, and Agents):
 * Strictly read-only, stateless, zero-network, zero-provisioning, zero implicit daemon launch.
 */
export function resolveCommandDispatch(opts: CommandDispatchOptions): CommandDispatchInvocation {
  const plan = resolveBootContract({
    channel: opts.channel,
    tier: opts.tier ?? "command-dispatch",
    mode: "command-dispatch",
    target: "cli",
    env: opts.env,
    defaultRoot: opts.defaultRoot,
    channelOverride: opts.channelOverride,
    fallbackRuntime: opts.fallbackRuntime,
    fallbackEntryPath: opts.fallbackCliEntry,
  });

  return {
    plan,
    command: plan.runtime.binaryPath,
    args: [plan.entryPath, ...opts.argv],
    env: {
      ...(opts.env ?? process.env),
      ...plan.bootEnv,
    },
  };
}

/** Executes a read-only Command Dispatch invocation preserving stdio and exit code. */
export function runCommandDispatch(opts: CommandDispatchOptions): number {
  const inv = resolveCommandDispatch(opts);
  const res = spawnSync(inv.command, inv.args, {
    stdio: "inherit",
    env: inv.env,
  });
  return res.status ?? 1;
}

export interface HostColdBootOptions {
  channel: BootChannel;
  tier?: BootCapabilityTier;
  env?: NodeJS.ProcessEnv;
  defaultRoot?: string;
  channelOverride?: ChannelOverride | null;
  fallbackRuntime?: { provider: "managed" | "system" | "embedded"; version: string; binaryPath: string } | null;
  fallbackServerEntry?: string | null;
  /**
   * Optional first-run provisioning hook invoked ONLY when `hmr/harness.json` is `no_record`
   * (PRFC-0023 self-push). NEVER invoked on `damaged_record`.
   */
  provisionOnNoRecord?: (root: string) => Promise<void>;
}

/**
 * PRFC-0013 §2 Host Cold-Boot / Bootstrap:
 *  1. Fails closed on `damaged_record` (never silently overwrites corruption).
 *  2. On `no_record`, allows optional first-run self-push provisioning.
 *  3. Resolves the Boot Contract and reconciles any orphaned inactive `managed` runtime dirs
 *     left behind by an abrupt crash (PRFC-0012 §7).
 */
export async function prepareHostColdBoot(opts: HostColdBootOptions): Promise<{
  plan: ResolvedBootPlan;
  prunedRuntimeDirs: string[];
}> {
  const root = resolveBootDataRoot({ env: opts.env, defaultRoot: opts.defaultRoot });

  if (!opts.channelOverride) {
    const meta = readHarnessMetaForBoot(root);
    if (meta.kind === "damaged_record") {
      throw new BootContractError("damaged_record", `${meta.recordPath}: ${meta.reason}`);
    }
    if (meta.kind === "no_record" && opts.provisionOnNoRecord) {
      await opts.provisionOnNoRecord(root);
    }
  }

  const plan = resolveBootContract({
    channel: opts.channel,
    tier: opts.tier ?? "service-host",
    mode: "cold-boot",
    target: "server",
    env: opts.env,
    defaultRoot: opts.defaultRoot,
    channelOverride: opts.channelOverride,
    fallbackRuntime: opts.fallbackRuntime,
    fallbackEntryPath: opts.fallbackServerEntry,
  });

  // PRFC-0012 §7: Only reconcile active-only managed runtime directories when provider is `managed`.
  const prunedRuntimeDirs =
    plan.runtime.provider === "managed" && plan.runtime.dir
      ? await pruneInactiveManagedRuntimes(root, "node", plan.runtime.dir)
      : [];

  return { plan, prunedRuntimeDirs };
}

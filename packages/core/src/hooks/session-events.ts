/**
 * Public Codex + Penguin session hook discovery and execution runtime.
 *
 * Discovers hooks from explicit bound-user `codexHome` (never ambient `HOME`/`CODEX_HOME`),
 * installed hook packages (`installedDirs`, supporting PascalCase events alongside legacy
 * `stop`/`pre_tool_use`/`user_prompt` manifests), and repo `.codex/{config.toml,hooks.json}`
 * from repo root through `workspaceDir`.
 *
 * Every discovered handler is fingerprinted over checkout identity, config, explicitly referenced
 * files, and package/hooks tree (not arbitrary dynamic shell dependencies), revalidated
 * immediately before execution, authorized by the host's explicit `authorize(grant)` callback,
 * checked against Project `[command_policy]`, and executed concurrently (or off the critical path
 * for `async: true`) with sanitized env, fail-closed sandbox confinement, timeouts, abort kill,
 * recursion depth caps, size bounds, and deterministic merge precedence.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import os from "node:os";
import path from "node:path";
import type { CommandPolicyConfig } from "../interfaces/index.js";
import { evaluateCommandPolicy, type CommandPolicySource } from "../internal/command-policy.js";
import type { ScriptHookOptions } from "./script-hook.js";
import {
  SESSION_EVENT_NAMES,
  buildHookPayload,
  discoverSessionHooks,
  errMsg,
  isRecord,
  matchesHookEvent,
  type DiscoveredHook,
  type SessionEventName,
  type SessionHookGrant,
  type SessionHookHandlerSummary,
} from "./session-events-config.js";
import {
  HOOK_DEPTH_ENV,
  MAX_DIAGNOSTICS,
  executeCommandHandler,
  executeMcpHandler,
  mergeEventResults,
  type SessionEventResult,
} from "./session-events-exec.js";

export { SESSION_EVENT_NAMES };
export type { SessionEventName, SessionEventResult, SessionHookGrant, SessionHookHandlerSummary };

/** Dispatches one session lifecycle event to matching hooks; returns `{}` on no opinion. */
export type SessionEventRunner = (
  name: SessionEventName,
  data?: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<SessionEventResult>;

/** Explicit SDK opt-in configuration for session event hooks (no ambient HOME/CODEX_HOME). */
export interface SessionEventConfig {
  identity: string;
  authorize: (grant: SessionHookGrant) => boolean | Promise<boolean>;
  codexHome?: string;
  runMcpTool?: (
    server: string,
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<unknown>;
  onDiagnostic?: (message: string) => void;
}

/** Inputs required to discover and bind a model-context {@link SessionEventRunner}. */
export interface SessionEventOptions {
  workspaceDir: string;
  sessionId: string;
  agentId: string;
  projectId: string;
  model: string;
  root: string;
  installedDirs: readonly string[];
  config: SessionEventConfig;
  script: ScriptHookOptions;
  commandPolicy: CommandPolicySource;
}

const MAX_RECURSION_DEPTH = 4;

function parseEnvDepth(raw: string | undefined): number {
  if (raw === undefined || raw === "") return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Reads the active command policy, failing closed to factory defaults when the getter throws. */
function readCommandPolicy(source: CommandPolicySource): CommandPolicyConfig | undefined {
  try {
    return source();
  } catch {
    return { enabled: true };
  }
}

function extractShellTexts(input: unknown): string[] {
  if (!isRecord(input)) return [];
  const out: string[] = [];
  for (const key of ["cmd", "command", "chars"]) {
    const val = input[key];
    if (typeof val === "string" && val !== "" && val !== "\u0003") out.push(val);
  }
  return out;
}

function isShellTool(rawToolName: string | undefined, payloadToolName: unknown): boolean {
  return payloadToolName === "Bash" || rawToolName === "input_command";
}

function hasSubstantiveFields(res: SessionEventResult): boolean {
  return (
    res.decision !== undefined ||
    res.continue === false ||
    res.updatedInput !== undefined ||
    res.additionalContext !== undefined ||
    res.output !== undefined
  );
}

function pushDiagnostic(res: SessionEventResult, message: string): void {
  const list = res.diagnostics ?? [];
  if (list.length < MAX_DIAGNOSTICS) {
    list.push(message);
    res.diagnostics = list;
  }
}

/**
 * Discovers session event hooks for one model context and returns a bound {@link SessionEventRunner},
 * or `undefined` when no runnable hooks are configured (leaving no-hook execution unchanged).
 */
export async function createSessionEvents(
  options: SessionEventOptions,
): Promise<SessionEventRunner | undefined> {
  const emitDiag = (message: string): void => {
    try {
      options.config.onDiagnostic?.(message);
    } catch {
      // Diagnostic sinks must never break hook dispatch or Session execution.
    }
  };

  if (options.config.identity.trim() === "") {
    emitDiag("session hooks disabled: empty grant identity");
    return undefined;
  }

  const resolvedWorkspaceDir = path.resolve(options.workspaceDir);
  const discovered = await discoverSessionHooks({
    workspaceDir: resolvedWorkspaceDir,
    installedDirs: options.installedDirs,
    ...(options.config.codexHome !== undefined ? { codexHome: options.config.codexHome } : {}),
  });
  for (const message of discovered.diagnostics) emitDiag(message);
  if (discovered.hooks.length === 0) return undefined;

  const hooks = discovered.hooks;
  const host = os.hostname();
  const payloadBase = {
    workspaceDir: options.workspaceDir,
    sessionId: options.sessionId,
    agentId: options.agentId,
    model: options.model,
  };

  const recursionDepth = new AsyncLocalStorage<number>();

  const revalidate = async (hook: DiscoveredHook, when: string): Promise<string | null> => {
    try {
      return (await hook.computeDigest()) === hook.digest
        ? null
        : `hook content changed ${when}; skipping until next context (${hook.file})`;
    } catch (err) {
      return `hook revalidation failed (${hook.file}): ${errMsg(err)}`;
    }
  };

  const runAuthorizedHook = async (
    hook: DiscoveredHook,
    event: SessionEventName,
    payload: Record<string, unknown>,
    isAsync: boolean,
    nextDepth: number,
    signal?: AbortSignal,
  ): Promise<SessionEventResult> => {
    if (signal?.aborted) return {};

    // Revalidate fingerprinted content before presenting the grant for review.
    const preErr = await revalidate(hook, "since context open");
    if (preErr !== null) return { diagnostics: [preErr] };

    const grant: SessionHookGrant = {
      identity: options.config.identity,
      hostname: host,
      workspaceDir: resolvedWorkspaceDir,
      projectId: options.projectId,
      agentId: options.agentId,
      file: hook.file,
      event: hook.event,
      digest: hook.digest,
      handler: hook.handler,
    };

    let authorized = false;
    try {
      authorized = (await options.config.authorize(grant)) === true;
    } catch (err) {
      return { diagnostics: [`hook authorization error (${hook.file}): ${errMsg(err)}`] };
    }
    if (signal?.aborted) return {};
    if (!authorized) {
      return { diagnostics: [`hook authorization denied (${hook.file})`] };
    }

    // Revalidate immediately before execution to close any TOCTOU window during async authorization.
    const postErr = await revalidate(hook, "after authorization");
    if (postErr !== null) return { diagnostics: [postErr] };

    if (hook.handler.type === "command") {
      const policy = readCommandPolicy(options.commandPolicy);
      const veto = evaluateCommandPolicy(hook.handler.command, policy);
      if (veto !== null) {
        return {
          diagnostics: [
            `hook command blocked by command_policy rule "${veto.rule}" (${hook.file})`,
          ],
        };
      }
      return executeCommandHandler({
        hook,
        command: hook.handler.command,
        event,
        payload,
        workspaceDir: options.workspaceDir,
        script: options.script,
        nextDepth,
        isAsync,
        ...(signal !== undefined ? { signal } : {}),
      });
    }

    return executeMcpHandler({
      hook,
      server: hook.handler.server,
      tool: hook.handler.tool,
      ...(hook.handler.arguments !== undefined ? { extraArgs: hook.handler.arguments } : {}),
      event,
      payload,
      ...(options.config.runMcpTool !== undefined ? { runMcpTool: options.config.runMcpTool } : {}),
      isAsync,
      ...(signal !== undefined ? { signal } : {}),
    });
  };

  const runner: SessionEventRunner = async (
    name: SessionEventName,
    data?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<SessionEventResult> => {
    if (signal?.aborted) return {};

    const depth = Math.max(
      parseEnvDepth(process.env[HOOK_DEPTH_ENV]),
      recursionDepth.getStore() ?? 0,
    );
    if (depth >= MAX_RECURSION_DEPTH) {
      const msg = `hook recursion depth limit (${MAX_RECURSION_DEPTH}) exceeded on ${name}`;
      emitDiag(msg);
      return { diagnostics: [msg] };
    }

    // PostCompact fires on success only.
    if (
      name === "PostCompact" &&
      data?.status !== undefined &&
      data.status !== "completed" &&
      data.status !== "success"
    ) {
      return {};
    }

    const { payload, rawToolName } = buildHookPayload(name, payloadBase, data);

    // Polls and stdin writes (`input_command`) never trigger PreToolUse.
    if (name === "PreToolUse" && rawToolName === "input_command") {
      return {};
    }

    const matched = hooks.filter((h) => matchesHookEvent(h, name, payload, rawToolName));
    if (matched.length === 0) return {};

    const syncHooks: DiscoveredHook[] = [];
    const asyncHooks: DiscoveredHook[] = [];
    for (const h of matched) {
      if (h.handler.async === true) asyncHooks.push(h);
      else syncHooks.push(h);
    }

    const nextDepth = depth + 1;

    // Launch `async` hooks off the critical path without blocking or deciding.
    for (const h of asyncHooks) {
      void recursionDepth
        .run(nextDepth, () => runAuthorizedHook(h, name, payload, true, nextDepth, signal))
        .then((res) => {
          for (const d of res.diagnostics ?? []) emitDiag(d);
        })
        .catch((err: unknown) => {
          emitDiag(`async hook failed (${h.file}): ${errMsg(err)}`);
        });
    }

    if (syncHooks.length === 0) return {};

    const outcomes = await recursionDepth.run(nextDepth, () =>
      Promise.all(
        syncHooks.map((h) => runAuthorizedHook(h, name, payload, false, nextDepth, signal)),
      ),
    );

    if (signal?.aborted) return {};

    const merged = mergeEventResults(outcomes);

    // Project [command_policy] outranks any hook `allow` (and blocks policy-denied rewrites).
    if (
      (name === "PreToolUse" || name === "PermissionRequest") &&
      isShellTool(rawToolName, payload.tool_name)
    ) {
      const policy = readCommandPolicy(options.commandPolicy);
      const origCmds = extractShellTexts(payload.tool_input);
      const rewrittenCmds = extractShellTexts(merged.updatedInput);

      for (const cmd of rewrittenCmds) {
        const veto = evaluateCommandPolicy(cmd, policy);
        if (veto?.action === "deny") {
          delete merged.updatedInput;
          pushDiagnostic(
            merged,
            `hook updatedInput cancelled by command_policy deny rule "${veto.rule}"`,
          );
          break;
        }
      }

      if (merged.decision === "allow") {
        for (const cmd of [...origCmds, ...rewrittenCmds]) {
          const veto = evaluateCommandPolicy(cmd, policy);
          if (veto !== null) {
            delete merged.decision;
            delete merged.reason;
            pushDiagnostic(merged, `hook "allow" overridden by command_policy rule "${veto.rule}"`);
            break;
          }
        }
      }

      if (!hasSubstantiveFields(merged)) {
        delete merged.source;
      }
    }

    for (const d of merged.diagnostics ?? []) emitDiag(d);
    return merged;
  };

  return runner;
}

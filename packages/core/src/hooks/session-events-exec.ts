import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { appendPathEnv, prependPathEnv } from "../environment/tools/command/path-prepend.js";
import { bundledRipgrepDir } from "../environment/tools/command/ripgrep.js";
import { runnerLineFilter } from "../environment/tools/command/runner-lines.js";
import { sessionShell } from "../environment/tools/command/shell.js";
import type { ConfinedSpawn } from "../interfaces/index.js";
import type { ScriptHookOptions } from "./script-hook.js";
import type { DiscoveredHook, SessionEventName } from "./session-events-config.js";

type Decision = "allow" | "deny" | "ask";

export interface SessionEventResult {
  decision?: Decision;
  reason?: string;
  updatedInput?: Record<string, unknown>;
  additionalContext?: string;
  output?: string;
  source?: string;
  continue?: boolean;
  diagnostics?: string[];
}

export const HOOK_DEPTH_ENV = "PENGUIN_HOOK_DEPTH";
export const MAX_STDIN_BYTES = 1_048_576;
export const MAX_STDOUT_BYTES = 262_144;
export const MAX_STDERR_BYTES = 65_536;
export const MAX_CONTEXT_CHARS = 65_536;
export const MAX_OUTPUT_CHARS = 262_144;
export const MAX_DIAGNOSTICS = 64;
export const MAX_DIAGNOSTIC_CHARS = 500;

const SUPPORTS_PGROUP = process.platform !== "win32";
const POSIX_SAFE_ENV = new Set([
  "PATH",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "TMP",
  "TEMP",
  "XDG_RUNTIME_DIR",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
]);
const WIN32_SAFE_ENV = new Set([
  "PATH",
  "PATHEXT",
  "COMSPEC",
  "SYSTEMROOT",
  "WINDIR",
  "TEMP",
  "TMP",
  "OS",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
]);
const HARDENED_ENV: Readonly<Record<string, string>> = {
  GIT_EDITOR: "true",
  GIT_TERMINAL_PROMPT: "0",
  TERM: "dumb",
  PAGER: "cat",
  GIT_PAGER: "cat",
  NO_COLOR: "1",
  ELECTRON_RUN_AS_NODE: "1",
};
const PLAIN_TEXT_EVENTS = new Set<SessionEventName>([
  "UserPromptSubmit",
  "SessionStart",
  "ContextPrepare",
]);
const BLOCKABLE_EVENTS = new Set<SessionEventName>([
  "PreToolUse",
  "PermissionRequest",
  "UserPromptSubmit",
  "Stop",
  "SubagentStop",
  "PostToolUse",
  "PreModelRequest",
  "PostToolBatch",
  "PreCompact",
]);
const PERMISSION_EVENTS = new Set<SessionEventName>(["PreToolUse", "PermissionRequest"]);
const TOP_LEVEL_KEYS = new Set([
  "continue",
  "stopReason",
  "suppressOutput",
  "systemMessage",
  "decision",
  "reason",
  "hookSpecificOutput",
  "additionalContext",
  "updatedInput",
  "output",
]);
const PERM_DECISION_KEYS = new Set(["behavior", "message", "updatedInput", "interrupt"]);
const HSO_DEFAULT_KEYS = new Set(["hookEventName", "additionalContext"]);
const HSO_KEYS: Partial<Record<SessionEventName, ReadonlySet<string>>> = {
  PreToolUse: new Set([
    "hookEventName",
    "permissionDecision",
    "permissionDecisionReason",
    "updatedInput",
    "additionalContext",
  ]),
  PermissionRequest: new Set([
    "hookEventName",
    "decision",
    "permissionDecision",
    "permissionDecisionReason",
    "updatedInput",
    "additionalContext",
  ]),
  ToolResultTransform: new Set(["hookEventName", "output", "additionalContext"]),
};
const DECISION_MAP = new Map<unknown, Decision>([
  ["block", "deny"],
  ["deny", "deny"],
  ["allow", "allow"],
  ["approve", "allow"],
  ["ask", "ask"],
]);
const DECISION_RANK: Record<Decision, number> = { allow: 1, ask: 2, deny: 3 };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const boundText = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
const timeoutMsFor = (timeoutS: number): number => Math.max(50, Math.round(timeoutS * 1000));
const checkKeys = (
  rec: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  msg: (k: string) => string,
  diags: string[],
): void => {
  for (const k of Object.keys(rec)) if (!allowed.has(k)) diags.push(msg(k));
};

function compact(r: {
  [K in keyof SessionEventResult]?: SessionEventResult[K] | undefined;
}): SessionEventResult {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (v !== undefined) out[k] = v;
  return out as SessionEventResult;
}

function buildSanitizedHookEnv(
  workspaceDir: string,
  pathPrepend: readonly string[],
  nextDepth: number,
  shellName: string,
): NodeJS.ProcessEnv {
  const win = process.platform === "win32";
  const allow = win ? WIN32_SAFE_ENV : POSIX_SAFE_ENV;
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && allow.has(win ? k.toUpperCase() : k)) env[k] = v;
  if (!win && !env.PATH) env.PATH = "/usr/local/bin:/usr/bin:/bin";
  const rgDir = bundledRipgrepDir();
  return {
    ...appendPathEnv(prependPathEnv(env, pathPrepend), rgDir === null ? [] : [rgDir]),
    ...HARDENED_ENV,
    CODEX_PROJECT_DIR: workspaceDir,
    [HOOK_DEPTH_ENV]: String(nextDepth),
    ...(win && shellName === "cmd" ? { NoDefaultCurrentDirectoryInExePath: "1" } : {}),
  };
}

function hookShellArgv(command: string): { argv: string[]; shellName: string } {
  if (process.platform !== "win32") return { argv: ["/bin/sh", "-c", command], shellName: "sh" };
  const { name, command: cmd } = sessionShell();
  if (name === "pwsh" || name === "powershell")
    return { argv: [cmd, "-NoLogo", "-NoProfile", "-Command", command], shellName: name };
  if (name === "cmd") return { argv: [cmd, "/d", "/s", "/c", command], shellName: "cmd" };
  return { argv: [cmd, "-c", command], shellName: name };
}

function killProcessGroup(child: ChildProcess): void {
  const pid = child.pid;
  try {
    if (SUPPORTS_PGROUP && pid !== undefined && pid > 0) process.kill(-pid, "SIGKILL");
    else if (process.platform === "win32" && pid !== undefined && pid > 0) {
      const res = spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"], {
        stdio: "ignore",
        windowsHide: true,
      });
      if (res.error || res.status !== 0) child.kill();
    } else child.kill("SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      /* already exited */
    }
  }
}

function serializeBoundedStdin(payload: Record<string, unknown>): string {
  const full = `${JSON.stringify(payload)}\n`;
  if (Buffer.byteLength(full, "utf8") <= MAX_STDIN_BYTES) return full;
  const cap = Math.floor(MAX_STDIN_BYTES / 4);
  const trimmed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload))
    trimmed[k] =
      typeof v === "string" && Buffer.byteLength(v, "utf8") > cap
        ? `${v.slice(0, cap)}...[truncated]`
        : v;
  const reduced = `${JSON.stringify(trimmed)}\n`;
  if (Buffer.byteLength(reduced, "utf8") <= MAX_STDIN_BYTES) return reduced;
  return `${JSON.stringify({ hook_event_name: payload.hook_event_name, session_id: payload.session_id, cwd: payload.cwd, truncated: true })}\n`;
}

export function parseHookJsonObject(
  event: SessionEventName,
  obj: Record<string, unknown>,
  digest: string,
  file: string,
): SessionEventResult {
  const diags: string[] = [];
  const isPerm = PERMISSION_EVENTS.has(event);
  checkKeys(obj, TOP_LEVEL_KEYS, (k) => `unsupported hook output field "${k}" in ${file}`, diags);

  let decision: Decision | undefined,
    reason: string | undefined,
    updatedInput: Record<string, unknown> | undefined;
  let additionalContext: string | undefined,
    output: string | undefined,
    halt = false;
  const setReason = (v: unknown): void => {
    if (typeof v === "string" && v !== "") reason = v;
  };
  const addCtx = (s: string): void => {
    if (s !== "") additionalContext = additionalContext ? `${additionalContext}\n\n${s}` : s;
  };
  const readStr = (v: unknown, label: string, onStr: (s: string) => void): void => {
    if (typeof v === "string") onStr(v);
    else diags.push(`invalid ${label} in ${file}: expected string`);
  };
  const readInput = (v: unknown, label: string): void => {
    if (isRecord(v)) updatedInput = { ...v };
    else diags.push(`invalid ${label} in ${file}: expected object`);
  };
  const applyDecision = (raw: unknown, field: string): void => {
    const parsed = DECISION_MAP.get(raw);
    if (parsed === undefined) diags.push(`unsupported ${field} ${JSON.stringify(raw)} in ${file}`);
    else if (event === "Interrupt")
      diags.push(`Interrupt hook returned ${field} "${parsed}" (ignored; observational)`);
    else if (parsed !== "deny" && !isPerm)
      diags.push(`"${parsed}" decision is not supported on ${event} (${file})`);
    else if (parsed === "deny" && !BLOCKABLE_EVENTS.has(event))
      diags.push(`blocking decision is not supported on ${event} (${file})`);
    else if (event === "PreCompact" && parsed === "deny") halt = true;
    else decision = parsed;
  };

  if (obj.suppressOutput !== undefined && typeof obj.suppressOutput !== "boolean")
    diags.push(`invalid "suppressOutput" in ${file}: expected boolean`);
  if (obj.systemMessage !== undefined)
    readStr(obj.systemMessage, '"systemMessage"', (s) => {
      if (s.trim()) diags.push(boundText(s.trim(), MAX_DIAGNOSTIC_CHARS));
    });
  if (obj.continue !== undefined) {
    if (typeof obj.continue !== "boolean")
      diags.push(`invalid "continue" in ${file}: expected boolean`);
    else if (obj.continue === false) {
      if (event === "Interrupt")
        diags.push("Interrupt hook returned continue: false (ignored; observational)");
      else halt = true;
    }
  }
  setReason(obj.stopReason);
  setReason(obj.reason);
  if (obj.decision !== undefined) applyDecision(obj.decision, "decision");
  if (obj.updatedInput !== undefined) {
    if (!isPerm) diags.push(`"updatedInput" is not supported on ${event} (${file})`);
    else readInput(obj.updatedInput, '"updatedInput"');
  }
  if (obj.additionalContext !== undefined)
    readStr(obj.additionalContext, '"additionalContext"', addCtx);
  if (obj.output !== undefined) {
    if (event !== "ToolResultTransform")
      diags.push(`"output" is only supported on ToolResultTransform (${file})`);
    else
      readStr(obj.output, '"output"', (s) => {
        output = s;
      });
  }

  const hso = obj.hookSpecificOutput;
  if (hso !== undefined) {
    if (!isRecord(hso)) {
      diags.push(`invalid "hookSpecificOutput" in ${file}: expected object`);
    } else if (hso.hookEventName !== undefined && hso.hookEventName !== event) {
      diags.push(
        `hookSpecificOutput.hookEventName ${JSON.stringify(hso.hookEventName)} does not match ${event} (${file})`,
      );
    } else {
      checkKeys(
        hso,
        HSO_KEYS[event] ?? HSO_DEFAULT_KEYS,
        (k) => `unsupported hookSpecificOutput field "${k}" for ${event} (${file})`,
        diags,
      );
      if (isPerm && hso.permissionDecision !== undefined)
        applyDecision(hso.permissionDecision, "permissionDecision");
      if (isPerm) setReason(hso.permissionDecisionReason);
      if (event === "PermissionRequest" && hso.decision !== undefined) {
        if (typeof hso.decision === "string")
          applyDecision(hso.decision, "hookSpecificOutput.decision");
        else if (isRecord(hso.decision)) {
          checkKeys(
            hso.decision,
            PERM_DECISION_KEYS,
            (k) => `unsupported PermissionRequest decision field "${k}" (${file})`,
            diags,
          );
          if (hso.decision.behavior !== undefined)
            applyDecision(hso.decision.behavior, "decision.behavior");
          setReason(hso.decision.message);
          if (hso.decision.updatedInput !== undefined)
            readInput(hso.decision.updatedInput, "decision.updatedInput");
          if (hso.decision.interrupt === true) halt = true;
        } else diags.push(`invalid hookSpecificOutput.decision in ${file}`);
      }
      if (isPerm && hso.updatedInput !== undefined)
        readInput(hso.updatedInput, "hookSpecificOutput.updatedInput");
      if (hso.additionalContext !== undefined)
        readStr(hso.additionalContext, "hookSpecificOutput.additionalContext", addCtx);
      if (event === "ToolResultTransform" && hso.output !== undefined)
        readStr(hso.output, "hookSpecificOutput.output", (s) => {
          output = s;
        });
    }
  }

  if (decision === "deny" || halt) updatedInput = undefined;
  const hasOpinion = decision !== undefined || halt;
  const substantive =
    hasOpinion ||
    updatedInput !== undefined ||
    additionalContext !== undefined ||
    output !== undefined;
  return compact({
    decision,
    reason:
      reason !== undefined && hasOpinion ? boundText(reason, MAX_DIAGNOSTIC_CHARS) : undefined,
    updatedInput,
    additionalContext,
    output,
    continue: halt ? false : undefined,
    source: substantive ? digest : undefined,
    diagnostics: diags.length > 0 ? diags : undefined,
  });
}

function parseStdoutText(
  event: SessionEventName,
  stdout: string,
  digest: string,
  file: string,
): SessionEventResult {
  const trimmed = stdout.trim();
  if (trimmed === "") return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isRecord(parsed)) {
      return parseHookJsonObject(event, parsed, digest, file);
    }
  } catch {
    if (trimmed.startsWith("{")) {
      return {
        diagnostics: [`hook stdout for ${event} is not valid JSON (${file})`],
      };
    }
  }
  if (PLAIN_TEXT_EVENTS.has(event)) {
    return { additionalContext: trimmed, source: digest };
  }
  return {
    diagnostics: [`hook stdout for ${event} is not a JSON object (${file})`],
  };
}

export interface RunCommandHookParams {
  hook: DiscoveredHook;
  command: string;
  event: SessionEventName;
  payload: Record<string, unknown>;
  workspaceDir: string;
  script: ScriptHookOptions;
  nextDepth: number;
  isAsync: boolean;
  signal?: AbortSignal;
}

export async function executeCommandHandler(
  params: RunCommandHookParams,
): Promise<SessionEventResult> {
  const { hook, command, event, payload, workspaceDir, script, nextDepth, isAsync, signal } =
    params;
  if (signal?.aborted) return {};
  const { argv: rawArgv, shellName } = hookShellArgv(command);
  const confiner = script.confineSpawn?.() ?? null;
  let confined: ConfinedSpawn = { argv: rawArgv };
  if (confiner !== null) {
    try {
      confined = confiner(rawArgv, {
        cwd: hook.cwd,
        workspaceDir: script.scope?.workspaceDir ?? workspaceDir,
        ...(script.scope?.scratchpadDir !== undefined
          ? { scratchpadDir: script.scope.scratchpadDir }
          : {}),
      });
    } catch (err) {
      return { diagnostics: [`sandbox refused hook (${hook.file}): ${errMsg(err)}`] };
    }
  }
  const [program, ...args] = confined.argv;
  if (program === undefined)
    return {
      diagnostics: [`sandbox refused hook (${hook.file}): confiner returned an empty argv`],
    };
  const baseEnv = buildSanitizedHookEnv(
    workspaceDir,
    script.pathPrepend?.() ?? [],
    nextDepth,
    shellName,
  );
  const env = confined.env === undefined ? baseEnv : { ...baseEnv, ...confined.env };
  const stdinText = serializeBoundedStdin(payload);

  return new Promise<SessionEventResult>((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(program, args, {
        cwd: hook.cwd,
        env,
        detached: SUPPORTS_PGROUP,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      return resolve({ diagnostics: [`hook failed to spawn (${hook.file}): ${errMsg(err)}`] });
    }
    let stdout = "",
      stdoutBytes = 0,
      stderr = "",
      stderrBytes = 0,
      settled = false;
    const finish = (res: SessionEventResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(res);
    };
    const timer = setTimeout(() => {
      killProcessGroup(child);
      finish({ diagnostics: [`hook timed out after ${hook.timeoutS}s (${hook.file})`] });
    }, timeoutMsFor(hook.timeoutS));
    if (isAsync) timer.unref?.();
    const onAbort = (): void => {
      killProcessGroup(child);
      finish({});
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (settled) return;
      stdoutBytes += Buffer.byteLength(chunk, "utf8");
      if (stdoutBytes > MAX_STDOUT_BYTES) {
        killProcessGroup(child);
        return finish({
          diagnostics: [`hook stdout exceeded ${MAX_STDOUT_BYTES} bytes (${hook.file})`],
        });
      }
      stdout += chunk;
    });
    const appendStderr = (chunk: string): void => {
      if (!chunk || stderrBytes >= MAX_STDERR_BYTES) return;
      const bytes = Buffer.byteLength(chunk, "utf8");
      stderr +=
        stderrBytes + bytes <= MAX_STDERR_BYTES
          ? chunk
          : chunk.slice(0, MAX_STDERR_BYTES - stderrBytes);
      stderrBytes = Math.min(MAX_STDERR_BYTES, stderrBytes + bytes);
    };
    const runner = runnerLineFilter(confined.runnerLines);
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", runner ? (c: string) => appendStderr(runner.push(c)) : appendStderr);
    if (runner) child.stderr?.on("end", () => appendStderr(runner.flush()));
    child.on("error", (err) =>
      finish({ diagnostics: [`hook failed (${hook.file}): ${err.message}`] }),
    );
    child.on("close", (code, exitSignal) => {
      if (signal?.aborted) return finish({});
      if (code === 0) return finish(parseStdoutText(event, stdout, hook.digest, hook.file));
      if (code === 2) {
        const reason = boundText(
          stderr.trim() || stdout.trim() || "blocked by hook",
          MAX_DIAGNOSTIC_CHARS,
        );
        if (event === "Interrupt")
          return finish({
            diagnostics: [`Interrupt hook exited 2 (ignored; observational): ${reason}`],
          });
        if (event === "PreCompact") return finish({ continue: false, reason, source: hook.digest });
        if (BLOCKABLE_EVENTS.has(event))
          return finish({ decision: "deny", reason, source: hook.digest });
        return finish({ diagnostics: [`hook for ${event} exited 2 (non-blocking): ${reason}`] });
      }
      const tail = stderr.trim().slice(-400);
      const how = exitSignal !== null ? `signal ${exitSignal}` : `exit ${String(code)}`;
      finish({
        diagnostics: [
          boundText(
            `hook failed (${how}, ${hook.file})${tail ? `: ${tail}` : ""}`,
            MAX_DIAGNOSTIC_CHARS,
          ),
        ],
      });
    });
    child.stdin?.on("error", () => {
      /* ignore EPIPE */
    });
    child.stdin?.end(stdinText);
  });
}

export interface RunMcpHookParams {
  hook: DiscoveredHook;
  server: string;
  tool: string;
  extraArgs?: Record<string, unknown>;
  event: SessionEventName;
  payload: Record<string, unknown>;
  runMcpTool?: (
    server: string,
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<unknown>;
  isAsync: boolean;
  signal?: AbortSignal;
}

function parseMcpToolResponse(
  event: SessionEventName,
  raw: unknown,
  digest: string,
  file: string,
): SessionEventResult {
  if (raw === undefined || raw === null) return {};
  if (typeof raw === "string") return parseStdoutText(event, raw, digest, file);
  if (!isRecord(raw))
    return { diagnostics: [`mcp_tool hook returned non-object response (${file})`] };
  if (Array.isArray(raw.content) || isRecord(raw.structuredContent)) {
    const joined = (Array.isArray(raw.content) ? (raw.content as unknown[]) : [])
      .flatMap((x) =>
        isRecord(x) && x.type === "text" && typeof x.text === "string" ? [x.text] : [],
      )
      .join("\n")
      .trim();
    if (raw.isError === true)
      return {
        diagnostics: [
          boundText(
            `mcp_tool hook reported error (${file})${joined ? `: ${joined}` : ""}`,
            MAX_DIAGNOSTIC_CHARS,
          ),
        ],
      };
    return isRecord(raw.structuredContent)
      ? parseHookJsonObject(event, raw.structuredContent, digest, file)
      : parseStdoutText(event, joined, digest, file);
  }
  return parseHookJsonObject(event, raw, digest, file);
}

export async function executeMcpHandler(params: RunMcpHookParams): Promise<SessionEventResult> {
  const { hook, server, tool, extraArgs, event, payload, runMcpTool, isAsync, signal } = params;
  if (signal?.aborted) return {};
  if (runMcpTool === undefined)
    return {
      diagnostics: [
        `mcp_tool hook "${server}/${tool}" skipped (${hook.file}): MCP tool runner unavailable`,
      ],
    };
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error(`timed out after ${hook.timeoutS}s`));
    }, timeoutMsFor(hook.timeoutS));
    if (isAsync) timer.unref?.();
  });
  const input: Record<string, unknown> =
    extraArgs !== undefined ? { ...payload, ...extraArgs } : { ...payload };
  try {
    const raw = await Promise.race([
      runMcpTool(server, tool, input, controller.signal),
      timeoutPromise,
    ]);
    return signal?.aborted ? {} : parseMcpToolResponse(event, raw, hook.digest, hook.file);
  } catch (err) {
    if (signal?.aborted && !timedOut) return {};
    return {
      diagnostics: [
        boundText(
          `mcp_tool hook "${server}/${tool}" failed (${hook.file}): ${errMsg(err)}`,
          MAX_DIAGNOSTIC_CHARS,
        ),
      ],
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export function mergeEventResults(outcomes: readonly SessionEventResult[]): SessionEventResult {
  const diagnostics: string[] = [];
  const pushDiag = (msg: string): void => {
    if (diagnostics.length < MAX_DIAGNOSTICS) diagnostics.push(msg);
  };
  const cap = (v: string, max: number, field: string): string => {
    if (v.length <= max) return v;
    pushDiag(`hook ${field} truncated to ${max} characters`);
    return v.slice(0, max);
  };
  let decision: Decision | undefined,
    stopReason: string | undefined,
    hasContinueFalse = false;
  let mergedInput: Record<string, unknown> | undefined,
    output: string | undefined,
    outputSource: string | undefined;
  const reasons: Partial<Record<Decision, string>> = {},
    contexts: string[] = [];
  const decisionSources: string[] = [],
    inputSources: string[] = [],
    contextSources: string[] = [];

  for (const item of outcomes) {
    if (item.diagnostics)
      for (const d of item.diagnostics) pushDiag(boundText(d, MAX_DIAGNOSTIC_CHARS));
    if (item.continue === false) {
      hasContinueFalse = true;
      if (stopReason === undefined && item.reason !== undefined) stopReason = item.reason;
      if (item.source !== undefined) decisionSources.push(item.source);
    }
    if (item.decision !== undefined) {
      if (decision === undefined || DECISION_RANK[item.decision] > DECISION_RANK[decision])
        decision = item.decision;
      if (reasons[item.decision] === undefined && item.reason !== undefined)
        reasons[item.decision] = item.reason;
      if (item.source !== undefined) decisionSources.push(item.source);
    }
    if (item.updatedInput !== undefined) {
      mergedInput = mergedInput
        ? { ...mergedInput, ...item.updatedInput }
        : { ...item.updatedInput };
      if (item.source !== undefined) inputSources.push(item.source);
    }
    if (item.additionalContext) {
      contexts.push(item.additionalContext);
      if (item.source !== undefined) contextSources.push(item.source);
    }
    if (item.output !== undefined) {
      output = item.output;
      outputSource = item.source;
    }
  }

  const blocked = decision === "deny" || hasContinueFalse;
  if (blocked) mergedInput = undefined;
  const reason =
    decision === "deny"
      ? (reasons.deny ?? stopReason)
      : hasContinueFalse
        ? stopReason
        : decision
          ? reasons[decision]
          : undefined;
  const additionalContext =
    contexts.length > 0
      ? cap(contexts.join("\n\n"), MAX_CONTEXT_CHARS, "additionalContext")
      : undefined;
  if (output !== undefined) output = cap(output, MAX_OUTPUT_CHARS, "output");
  const sources = new Set<string>([
    ...decisionSources,
    ...(blocked ? [] : inputSources),
    ...contextSources,
    ...(output !== undefined && outputSource !== undefined ? [outputSource] : []),
  ]);
  const source =
    sources.size === 1
      ? [...sources][0]
      : sources.size > 1
        ? `sha256:${createHash("sha256")
            .update([...sources].join(","))
            .digest("hex")}`
        : undefined;
  return compact({
    decision,
    reason,
    updatedInput: mergedInput,
    additionalContext,
    output,
    source,
    continue: hasContinueFalse ? false : undefined,
    diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
  });
}

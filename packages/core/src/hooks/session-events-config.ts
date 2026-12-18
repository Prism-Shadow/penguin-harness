/**
 * Session event hook discovery, Codex JSON/TOML parsing, matcher compilation, stdin payload
 * shaping, and bounded cryptographic content fingerprinting.
 *
 * Reads ONLY explicit sources: `codexHome` (never ambient `HOME` or `CODEX_HOME`),
 * `installedDirs`, and `.codex/{config.toml,hooks.json}` from repo root through `workspaceDir`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { z } from "zod";
import { DEFAULT_HOOK_TIMEOUT_S } from "./script-hook.js";

/** All 18 public session hook events (14 Codex events + 4 Penguin extensions). */
export const SESSION_EVENT_NAMES = [
  "SessionStart",
  "SessionEnd",
  "UserPromptSubmit",
  "PreToolUse",
  "PermissionRequest",
  "PostToolUse",
  "Stop",
  "Interrupt",
  "SubagentStart",
  "SubagentStop",
  "PreCompact",
  "PostCompact",
  "PreModelRequest",
  "PostModelRequest",
  "ContextPrepare",
  "PostToolBatch",
  "ToolResultTransform",
  "AgentSettled",
] as const;

export type SessionEventName = (typeof SESSION_EVENT_NAMES)[number];
export type HookSourceKind = "codex_home" | "installed" | "repo";

type HandlerCommon = {
  matcher?: string;
  timeout?: number;
  async?: boolean;
  statusMessage?: string;
};

/** Summary of a discovered handler exposed on {@link SessionHookGrant} for host review. */
export type SessionHookHandlerSummary =
  | ({ type: "command"; command: string; commandWindows?: string } & HandlerCommon)
  | ({
      type: "mcp_tool";
      server: string;
      tool: string;
      arguments?: Record<string, unknown>;
    } & HandlerCommon);

/** Host authorization review record scoped by identity, host, checkout, file, event, content, and handler. */
export interface SessionHookGrant {
  identity: string;
  hostname: string;
  workspaceDir: string;
  projectId: string;
  agentId: string;
  file: string;
  event: SessionEventName;
  digest: string;
  handler: SessionHookHandlerSummary;
}

export interface DiscoveredHook {
  sourceKind: HookSourceKind;
  file: string;
  cwd: string;
  event: SessionEventName;
  matcher?: string;
  matcherRegex?: RegExp;
  handler: SessionHookHandlerSummary;
  timeoutS: number;
  digest: string;
  computeDigest: () => Promise<string>;
}

export interface DiscoverHooksInput {
  workspaceDir: string;
  installedDirs: readonly string[];
  codexHome?: string;
}
export interface DiscoverHooksResult {
  hooks: DiscoveredHook[];
  diagnostics: string[];
}
export interface PayloadBase {
  workspaceDir: string;
  sessionId: string;
  agentId: string;
  model: string;
}

const MAX_CONFIG_BYTES = 1_048_576;
const MAX_MATCHER_CHARS = 512;
const MAX_TIMEOUT_S = 600;
const MAX_FINGERPRINT_FILES = 256;
const MAX_FINGERPRINT_TOTAL_BYTES = 4 * 1024 * 1024;
const MAX_SINGLE_SCRIPT_BYTES = 512 * 1024;
const MAX_FINGERPRINT_ENTRIES = 4096;

const EVENT_NAME_SET: ReadonlySet<string> = new Set(SESSION_EVENT_NAMES);
const TOOL_EVENTS: ReadonlySet<SessionEventName> = new Set([
  "PreToolUse",
  "PostToolUse",
  "PermissionRequest",
  "ToolResultTransform",
]);
const MATCHER_FIELD: Partial<Record<SessionEventName, string>> = {
  SessionStart: "source",
  ContextPrepare: "source",
  SessionEnd: "reason",
  PreCompact: "trigger",
  PostCompact: "trigger",
  PreModelRequest: "model",
  PostModelRequest: "model",
};
const INSTALLED_META_KEYS = new Set([
  "$schema",
  "name",
  "description",
  "description_zh",
  "version",
  "plugin_version",
  "enabled",
  "stop",
  "pre_tool_use",
  "user_prompt",
  "hooks",
]);
const CODEX_JSON_META_KEYS = new Set(["$schema", "description", "version", "hooks"]);
const SKIPPED_DIR_NAMES = new Set(["node_modules", ".git"]);
const SCRIPT_EXT_RE = /\.(?:[cm]?js|[cm]?ts|sh|bash|zsh|py|rb|pl|ps1|cmd|bat|json|toml|ya?ml)$/i;
const SYSTEM_BIN_PREFIXES = ["/bin/", "/usr/bin/", "/usr/local/bin/", "/sbin/", "/usr/sbin/"];

const nonEmpty = z.string().refine((s) => s.trim().length > 0, "must be a non-empty string");
const commonShape = {
  matcher: z.string().optional(),
  timeout: z.number().positive().optional(),
  async: z.boolean().optional(),
  statusMessage: z.string().optional(),
};
const commandSchema = z.object({
  type: z.literal("command"),
  command: nonEmpty,
  commandWindows: nonEmpty.optional(),
  ...commonShape,
});
const mcpSchema = z.object({
  type: z.literal("mcp_tool"),
  server: nonEmpty,
  tool: nonEmpty,
  input: z.record(z.string(), z.unknown()).optional(),
  arguments: z.record(z.string(), z.unknown()).optional(),
  ...commonShape,
});
const handlerSchema = z.discriminatedUnion("type", [commandSchema, mcpSchema]);
const groupSchema = z.object({ matcher: z.string().optional(), hooks: z.array(z.unknown()) });

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const realOrResolve = (target: string): Promise<string> =>
  fs.realpath(target).catch(() => path.resolve(target));

function isWithinDir(file: string, root: string): boolean {
  const rel = path.relative(root, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function warnUnknownKeys(
  obj: Record<string, unknown>,
  allowed: Record<string, unknown>,
  label: string,
  file: string,
  diagnostics: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!(key in allowed)) diagnostics.push(`unsupported ${label} field "${key}" in ${file}`);
  }
}

async function resolveRepoScope(workspaceDir: string) {
  const resolvedWs = path.resolve(workspaceDir);
  const realWs = await realOrResolve(resolvedWs);
  const chain: string[] = [];
  let repoRoot: string | null = null;
  let gitId = "no-git";

  for (let dir = resolvedWs; ; dir = path.dirname(dir)) {
    chain.push(dir);
    const marker = path.join(dir, ".git");
    try {
      const stat = await fs.lstat(marker);
      repoRoot = dir;
      gitId = stat.isFile()
        ? `gitfile:${await realOrResolve(marker)}:${(await fs.readFile(marker, "utf8").catch(() => "")).trim()}`
        : `gitdir:${await realOrResolve(marker)}`;
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
  }

  if (repoRoot === null) {
    return { repoRoot: null, dirs: [resolvedWs], checkoutKey: `ws:${realWs}|${gitId}` };
  }
  return {
    repoRoot,
    dirs: chain.reverse(),
    checkoutKey: `root:${await realOrResolve(repoRoot)}|ws:${realWs}|${gitId}`,
  };
}

function extractReferencedPaths(
  cmd: string,
  cwd: string,
  workspaceDir: string,
  configDir: string,
): string[] {
  const expanded = cmd.replace(/\$\{?(?:CODEX|CLAUDE)_PROJECT_DIR\}?/g, workspaceDir);
  const tokens = new Set<string>();
  for (const m of expanded.matchAll(/"([^"]+)"|'([^']+)'|([^\s;|&()<>]+)/g)) {
    const tok = m[1] ?? m[2] ?? m[3] ?? "";
    if (!tok) continue;
    tokens.add(tok);
    if (m[1] || m[2]) {
      for (const s of tok.split(/[\s;|&()<>]+/)) tokens.add(s.replace(/^["']|["']$/g, ""));
    }
    const eq = tok.indexOf("=");
    if (eq > 0 && eq < tok.length - 1) tokens.add(tok.slice(eq + 1));
  }
  const bases = [...new Set([cwd, workspaceDir, configDir, path.dirname(configDir)])];
  const out = new Set<string>();
  for (const tok of tokens) {
    if (!tok || tok.startsWith("-") || /^[a-z]+:\/\//i.test(tok)) continue;
    if (!/[\\/]/.test(tok) && !SCRIPT_EXT_RE.test(tok)) continue;
    if (path.isAbsolute(tok)) out.add(path.resolve(tok));
    else for (const b of bases) out.add(path.resolve(b, tok));
  }
  return [...out].sort();
}

interface SourceCtx {
  sourceKind: HookSourceKind;
  file: string;
  cwd: string;
  workspaceDir: string;
  repoRoot: string | null;
  checkoutKey: string;
  packageDir?: string;
  hooks: DiscoveredHook[];
  diagnostics: string[];
}

function buildDigestComputer(
  ctx: SourceCtx,
  event: SessionEventName,
  handler: SessionHookHandlerSummary,
): () => Promise<string> {
  const { checkoutKey, sourceKind, file, cwd, workspaceDir, repoRoot, packageDir } = ctx;
  const configDir = path.dirname(file);
  const handlerJson = JSON.stringify(handler);

  return async (): Promise<string> => {
    const hash = createHash("sha256");
    const [realExec, realFile, realWs, realCfg] = await Promise.all([
      realOrResolve(process.execPath),
      realOrResolve(file),
      realOrResolve(workspaceDir),
      realOrResolve(configDir),
    ]);
    const trustedRoots = [
      realWs,
      realCfg,
      ...(packageDir !== undefined ? [await realOrResolve(packageDir)] : []),
    ];
    const neverWalkRoots = [realWs, ...(repoRoot !== null ? [await realOrResolve(repoRoot)] : [])];
    const budget = { files: 0, bytes: 0, entries: 0 };

    const hashFile = async (label: string, filePath: string): Promise<void> => {
      const lstat = await fs.lstat(filePath).catch(() => null);
      if (!lstat) {
        hash.update(`file:${label}\0missing\n`);
        return;
      }
      if (lstat.isSymbolicLink())
        hash.update(`link:${label}\0${await fs.readlink(filePath).catch(() => "")}\n`);
      const stat = await fs.stat(filePath).catch(() => null);
      if (!stat) {
        hash.update(`file:${label}\0dangling\n`);
        return;
      }
      if (!stat.isFile()) {
        if (lstat.isSymbolicLink() && stat.isDirectory()) {
          hash.update(
            `dirlink:${label}\0real:${await realOrResolve(filePath)}\0mode:${stat.mode}\n`,
          );
        }
        return;
      }
      const real = await realOrResolve(filePath);
      hash.update(`file:${label}\0real:${real}\0mode:${stat.mode}\0size:${stat.size}\n`);
      if (real === realExec) return;
      if (
        !trustedRoots.some((r) => isWithinDir(real, r)) &&
        SYSTEM_BIN_PREFIXES.some((p) => real.startsWith(p))
      ) {
        return;
      }
      if (
        stat.size > MAX_SINGLE_SCRIPT_BYTES ||
        budget.files >= MAX_FINGERPRINT_FILES ||
        budget.bytes + stat.size > MAX_FINGERPRINT_TOTAL_BYTES
      ) {
        hash.update(`file:${label}\0capped\0mtime:${stat.mtimeMs}\0ctime:${stat.ctimeMs}\n`);
        return;
      }
      budget.files += 1;
      budget.bytes += stat.size;
      hash.update(await fs.readFile(real));
      hash.update("\0");
    };

    const hashTree = async (dir: string): Promise<void> => {
      const realRoot = await realOrResolve(dir);
      const visited = new Set<string>([realRoot]);
      if ((await fs.lstat(dir).catch(() => null))?.isSymbolicLink()) {
        hash.update(`rootlink:${realRoot}\0${await fs.readlink(dir).catch(() => "")}\n`);
      }
      const walk = async (abs: string, rel: string): Promise<void> => {
        const dirStat = await fs.stat(abs).catch(() => null);
        if (dirStat)
          hash.update(`dir:${rel}\0real:${await realOrResolve(abs)}\0mode:${dirStat.mode}\n`);
        const entries = await fs.readdir(abs, { withFileTypes: true }).catch(() => null);
        if (!entries) {
          hash.update(`dir:${rel}\0unreadable\n`);
          return;
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const entry of entries) {
          if (SKIPPED_DIR_NAMES.has(entry.name)) continue;
          if (budget.entries >= MAX_FINGERPRINT_ENTRIES) {
            hash.update(`dir:${rel}\0entries_capped:${entries.length}\n`);
            return;
          }
          budget.entries += 1;
          const childAbs = path.join(abs, entry.name);
          const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
          if (entry.isDirectory()) {
            const realDir = await realOrResolve(childAbs);
            if (!visited.has(realDir)) {
              visited.add(realDir);
              await walk(childAbs, childRel);
            }
            continue;
          }
          await hashFile(`${realRoot}/${childRel}`, childAbs);
          if (
            entry.isSymbolicLink() &&
            (await fs.stat(childAbs).catch(() => null))?.isDirectory()
          ) {
            const realDir = await realOrResolve(childAbs);
            const blocked =
              visited.has(realDir) ||
              isWithinDir(realRoot, realDir) ||
              neverWalkRoots.some(
                (r) =>
                  realDir === r ||
                  isWithinDir(r, realDir) ||
                  (isWithinDir(realDir, r) && !isWithinDir(realRoot, r)),
              );
            if (!blocked) {
              visited.add(realDir);
              await walk(childAbs, childRel);
            }
          }
        }
      };
      await walk(dir, "");
    };

    hash.update(`v1\0${checkoutKey}\0${sourceKind}\0${event}\0${realFile}\0${handlerJson}\n`);
    await hashFile("config", file);
    if (handler.type === "command") {
      const cmds =
        handler.commandWindows && handler.commandWindows !== handler.command
          ? [handler.command, handler.commandWindows]
          : [handler.command];
      const refs = new Set(
        cmds.flatMap((c) => extractReferencedPaths(c, cwd, workspaceDir, configDir)),
      );
      for (const ref of [...refs].sort()) await hashFile(`ref:${ref}`, ref);
    }
    const treeDir = packageDir ?? path.join(configDir, "hooks");
    if (packageDir !== undefined || (await fs.stat(treeDir).catch(() => null))?.isDirectory()) {
      await hashTree(treeDir);
    }
    return `sha256:${hash.digest("hex")}`;
  };
}

function compileMatcher(
  matcher: string | undefined,
  file: string,
  diagnostics: string[],
): { matcher?: string; matcherRegex?: RegExp; invalid: boolean } {
  if (matcher === undefined || matcher === "" || matcher === "*") {
    return { ...(matcher !== undefined ? { matcher } : {}), invalid: false };
  }
  if (matcher.length > MAX_MATCHER_CHARS) {
    diagnostics.push(`matcher in ${file} exceeds ${MAX_MATCHER_CHARS} characters; skipped`);
    return { matcher, invalid: true };
  }
  try {
    return { matcher, matcherRegex: new RegExp(`^(?:${matcher})$`), invalid: false };
  } catch (err) {
    diagnostics.push(`invalid matcher ${JSON.stringify(matcher)} in ${file}: ${errMsg(err)}`);
    return { matcher, invalid: true };
  }
}

function parseHandler(
  raw: unknown,
  groupMatcher: string | undefined,
  file: string,
  diagnostics: string[],
) {
  if (!isRecord(raw)) {
    diagnostics.push(`invalid hook handler entry in ${file}: expected object`);
    return null;
  }
  if (typeof raw.type !== "string") {
    diagnostics.push(`hook handler in ${file} is missing a string "type"`);
    return null;
  }
  if (raw.type !== "command" && raw.type !== "mcp_tool") {
    diagnostics.push(`unsupported hook handler type "${raw.type}" in ${file}`);
    return null;
  }
  warnUnknownKeys(
    raw,
    raw.type === "command" ? commandSchema.shape : mcpSchema.shape,
    "hook handler",
    file,
    diagnostics,
  );
  const parsed = handlerSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    diagnostics.push(`invalid hook handler in ${file}: ${detail}`);
    return null;
  }
  const d = parsed.data;
  const matcher = d.matcher ?? groupMatcher;
  const timeout = d.timeout !== undefined ? Math.min(MAX_TIMEOUT_S, d.timeout) : undefined;
  const common: HandlerCommon = {
    ...(matcher !== undefined ? { matcher } : {}),
    ...(timeout !== undefined ? { timeout } : {}),
    ...(d.async !== undefined ? { async: d.async } : {}),
    ...(d.statusMessage !== undefined ? { statusMessage: d.statusMessage } : {}),
  };
  const handler: SessionHookHandlerSummary =
    d.type === "command"
      ? {
          type: "command",
          command:
            process.platform === "win32" && d.commandWindows !== undefined
              ? d.commandWindows
              : d.command,
          ...(d.commandWindows !== undefined ? { commandWindows: d.commandWindows } : {}),
          ...common,
        }
      : {
          type: "mcp_tool",
          server: d.server,
          tool: d.tool,
          ...(d.input !== undefined
            ? { arguments: { ...d.input } }
            : d.arguments !== undefined
              ? { arguments: { ...d.arguments } }
              : {}),
          ...common,
        };
  return {
    handler,
    ...(matcher !== undefined ? { matcher } : {}),
    timeoutS: timeout ?? DEFAULT_HOOK_TIMEOUT_S,
  };
}

async function parseHooksEntries(entries: Array<[string, unknown]>, ctx: SourceCtx): Promise<void> {
  const { file, hooks, diagnostics } = ctx;
  for (const [eventKey, rawGroups] of entries) {
    if (!EVENT_NAME_SET.has(eventKey)) {
      diagnostics.push(`unsupported hook event "${eventKey}" in ${file}`);
      continue;
    }
    const event = eventKey as SessionEventName;
    if (!Array.isArray(rawGroups)) {
      diagnostics.push(`hook event "${event}" in ${file} must be an array`);
      continue;
    }
    for (const entry of rawGroups) {
      if (!isRecord(entry)) {
        diagnostics.push(`hook group for "${event}" in ${file} must be an object`);
        continue;
      }
      const items: Array<NonNullable<ReturnType<typeof parseHandler>>> = [];
      if (Array.isArray(entry.hooks)) {
        warnUnknownKeys(entry, groupSchema.shape, "hook group", file, diagnostics);
        const group = groupSchema.safeParse(entry);
        if (!group.success) {
          diagnostics.push(`invalid hook matcher for "${event}" in ${file}: expected string`);
          continue;
        }
        for (const h of group.data.hooks) {
          const parsed = parseHandler(h, group.data.matcher, file, diagnostics);
          if (parsed !== null) items.push(parsed);
        }
      } else if (typeof entry.type === "string") {
        const parsed = parseHandler(entry, undefined, file, diagnostics);
        if (parsed !== null) items.push(parsed);
      } else {
        diagnostics.push(`hook group for "${event}" in ${file} is missing a "hooks" array`);
        continue;
      }
      for (const item of items) {
        const compiled = compileMatcher(item.matcher, file, diagnostics);
        if (compiled.invalid) continue;
        const computeDigest = buildDigestComputer(ctx, event, item.handler);
        hooks.push({
          sourceKind: ctx.sourceKind,
          file,
          cwd: ctx.cwd,
          event,
          ...(compiled.matcher !== undefined ? { matcher: compiled.matcher } : {}),
          ...(compiled.matcherRegex !== undefined ? { matcherRegex: compiled.matcherRegex } : {}),
          handler: item.handler,
          timeoutS: item.timeoutS,
          digest: await computeDigest(),
          computeDigest,
        });
      }
    }
  }
}

async function loadHookSource(
  format: "json" | "toml",
  ctx: SourceCtx,
  seenFiles: Set<string>,
): Promise<boolean> {
  const stat = await fs.stat(ctx.file).catch(() => null);
  if (!stat?.isFile()) return true;
  if (stat.size > MAX_CONFIG_BYTES) {
    ctx.diagnostics.push(`config file exceeds ${MAX_CONFIG_BYTES} bytes: ${ctx.file}`);
    return true;
  }
  const realFile = await realOrResolve(ctx.file);
  if (seenFiles.has(realFile)) return true;
  seenFiles.add(realFile);

  let parsed: unknown;
  try {
    const text = await fs.readFile(ctx.file, "utf8");
    parsed = format === "toml" ? parseToml(text) : (JSON.parse(text) as unknown);
  } catch (err) {
    ctx.diagnostics.push(`failed to parse ${ctx.file}: ${errMsg(err)}`);
    return true;
  }
  if (!isRecord(parsed)) {
    if (format === "json" && ctx.sourceKind !== "installed") {
      ctx.diagnostics.push(`invalid hook config in ${ctx.file}: top-level JSON must be an object`);
    }
    return true;
  }
  if (format === "toml") {
    if (isRecord(parsed.features) && parsed.features.codex_hooks === false) return false;
    if (parsed.hooks !== undefined) {
      if (!isRecord(parsed.hooks)) ctx.diagnostics.push(`"[hooks]" in ${ctx.file} must be a table`);
      else await parseHooksEntries(Object.entries(parsed.hooks), ctx);
    }
    return true;
  }

  const entries: Array<[string, unknown]> = [];
  if (parsed.hooks !== undefined) {
    if (!isRecord(parsed.hooks)) ctx.diagnostics.push(`"hooks" in ${ctx.file} must be an object`);
    else entries.push(...Object.entries(parsed.hooks));
  }
  const allowedMeta = ctx.sourceKind === "installed" ? INSTALLED_META_KEYS : CODEX_JSON_META_KEYS;
  for (const [key, value] of Object.entries(parsed)) {
    if (key === "hooks") continue;
    if (EVENT_NAME_SET.has(key)) entries.push([key, value]);
    else if (!allowedMeta.has(key))
      ctx.diagnostics.push(`unsupported top-level key "${key}" in ${ctx.file}`);
  }
  if (entries.length > 0) await parseHooksEntries(entries, ctx);
  return true;
}

/**
 * Discovers session hooks in deterministic precedence order:
 * 1. Explicit `codexHome` (`config.toml`, then `hooks.json`) — never ambient HOME/CODEX_HOME
 * 2. Installed hook packages (`installedDirs`, each `hooks.json`)
 * 3. Repository `.codex/{config.toml,hooks.json}` from repo root through `workspaceDir`
 */
export async function discoverSessionHooks(
  input: DiscoverHooksInput,
): Promise<DiscoverHooksResult> {
  const hooks: DiscoveredHook[] = [];
  const diagnostics: string[] = [];
  const seenFiles = new Set<string>();
  const seenRoots = new Set<string>();
  const resolvedWs = path.resolve(input.workspaceDir);
  const scope = await resolveRepoScope(resolvedWs);
  const shared = {
    workspaceDir: resolvedWs,
    repoRoot: scope.repoRoot,
    checkoutKey: scope.checkoutKey,
    hooks,
    diagnostics,
  };

  const loadCodexDir = async (dir: string, sourceKind: "codex_home" | "repo"): Promise<boolean> => {
    const realDir = await realOrResolve(dir);
    if (seenRoots.has(realDir)) return true;
    seenRoots.add(realDir);
    const enabled = await loadHookSource(
      "toml",
      { ...shared, sourceKind, file: path.join(dir, "config.toml"), cwd: resolvedWs },
      seenFiles,
    );
    if (!enabled) return false;
    await loadHookSource(
      "json",
      { ...shared, sourceKind, file: path.join(dir, "hooks.json"), cwd: resolvedWs },
      seenFiles,
    );
    return true;
  };

  let codexEnabled = true;
  if (input.codexHome !== undefined && input.codexHome.trim() !== "") {
    codexEnabled = await loadCodexDir(path.resolve(input.codexHome), "codex_home");
  }
  for (const rawDir of input.installedDirs) {
    if (rawDir.trim() === "") continue;
    const pkgDir = path.resolve(rawDir);
    const realPkgDir = await realOrResolve(pkgDir);
    if (seenRoots.has(realPkgDir)) continue;
    seenRoots.add(realPkgDir);
    await loadHookSource(
      "json",
      {
        ...shared,
        sourceKind: "installed",
        file: path.join(pkgDir, "hooks.json"),
        cwd: pkgDir,
        packageDir: pkgDir,
      },
      seenFiles,
    );
  }
  if (codexEnabled) {
    for (const dir of scope.dirs) {
      if (!(await loadCodexDir(path.join(dir, ".codex"), "repo"))) break;
    }
  }
  return { hooks, diagnostics };
}

/** Normalizes native, MCP, and shell tool names for Codex stdin payloads and matchers. */
export function canonicalToolName(rawName: string): string {
  if (rawName === "exec_command") return "Bash";
  const m = /^mcp(?::([^:]+):(.+)|\/([^/]+)\/(.+))$/.exec(rawName);
  return m !== null ? `mcp__${m[1] ?? m[3] ?? ""}__${m[2] ?? m[4] ?? ""}` : rawName;
}

function toolMatcherCandidates(rawName: string): string[] {
  const candidates = new Set([canonicalToolName(rawName), rawName]);
  if (rawName === "exec_command" || rawName === "Bash") {
    candidates.add("Bash");
    candidates.add("exec_command");
  }
  if (rawName === "edit_file" || rawName === "write_file" || rawName === "apply_patch")
    candidates.add("apply_patch");
  return [...candidates];
}

/** Whether `hook` matches the fired `event` and normalized `payload`. */
export function matchesHookEvent(
  hook: DiscoveredHook,
  event: SessionEventName,
  payload: Record<string, unknown>,
  rawToolName?: string,
): boolean {
  if (hook.event !== event) return false;
  const re = hook.matcherRegex;
  if (re === undefined) return true;
  if (TOOL_EVENTS.has(event)) {
    const name = rawToolName ?? (typeof payload.tool_name === "string" ? payload.tool_name : "");
    return name !== "" && toolMatcherCandidates(name).some((c) => re.test(c));
  }
  if (event === "SubagentStart" || event === "SubagentStop") {
    const agentType = typeof payload.agent_type === "string" ? payload.agent_type : "";
    const agentId = typeof payload.agent_id === "string" ? payload.agent_id : "";
    return re.test(agentType) || (agentId !== "" && re.test(agentId));
  }
  const field = MATCHER_FIELD[event];
  return (
    field === undefined ||
    re.test(typeof payload[field] === "string" ? (payload[field] as string) : "")
  );
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

function normalizeToolInput(
  rawToolName: string | undefined,
  rawInput: unknown,
): Record<string, unknown> {
  let obj: Record<string, unknown> = isRecord(rawInput) ? { ...rawInput } : {};
  if (typeof rawInput === "string") {
    try {
      const parsed: unknown = JSON.parse(rawInput);
      obj = isRecord(parsed) ? { ...parsed } : { raw: rawInput };
    } catch {
      obj = { raw: rawInput };
    }
  }
  const isShell = rawToolName === "exec_command" || rawToolName === "Bash";
  if (isShell && typeof obj.command !== "string" && typeof obj.cmd === "string")
    obj.command = obj.cmd;
  return obj;
}

export function buildHookPayload(
  event: SessionEventName,
  base: PayloadBase,
  data: Record<string, unknown> = {},
  stopHookActiveDefault = false,
): { payload: Record<string, unknown>; rawToolName?: string } {
  const rawToolName = str(data.tool_name);
  const model = str(data.model) ?? base.model;
  const permission_mode = str(data.permission_mode) ?? "default";
  const turn_id = str(data.turn_id) ?? "";
  const tool_use_id = str(data.tool_use_id) ?? "";
  const common = {
    cwd: str(data.cwd) ?? base.workspaceDir,
    hook_event_name: event,
    session_id: str(data.session_id) ?? base.sessionId,
    transcript_path: str(data.transcript_path) ?? null,
  };
  const agent = {
    agent_id: str(data.agent_id) ?? base.agentId,
    agent_type: str(data.agent_type) ?? "default",
  };
  const turn = { ...common, model, permission_mode, turn_id };
  const agentTurn = { ...turn, ...agent };
  const stop = {
    last_assistant_message: str(data.last_assistant_message) ?? null,
    stop_hook_active:
      typeof data.stop_hook_active === "boolean" ? data.stop_hook_active : stopHookActiveDefault,
  };
  const tool = () => ({
    tool_input: normalizeToolInput(rawToolName, data.tool_input),
    tool_name: rawToolName !== undefined ? canonicalToolName(rawToolName) : "",
  });
  const ext = (fields: Record<string, unknown> = {}): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...common, agent_id: agent.agent_id, model, ...fields };
    for (const [k, v] of Object.entries(data)) if (!(k in out) && v !== undefined) out[k] = v;
    return out;
  };
  const done = (
    payload: Record<string, unknown>,
  ): { payload: Record<string, unknown>; rawToolName?: string } =>
    rawToolName !== undefined ? { payload, rawToolName } : { payload };
  switch (event) {
    case "SessionEnd":
      return done({ ...common, reason: str(data.reason) ?? "other" });
    case "SessionStart":
      return done({ ...common, model, permission_mode, source: str(data.source) ?? "startup" });
    case "Interrupt":
      return done(turn);
    case "Stop":
      return done({ ...turn, ...stop });
    case "PreCompact":
    case "PostCompact":
      return done({ ...common, ...agent, model, trigger: str(data.trigger) ?? "manual", turn_id });
    case "SubagentStart":
      return done(agentTurn);
    case "SubagentStop":
      return done({
        ...agentTurn,
        ...stop,
        agent_transcript_path: str(data.agent_transcript_path) ?? null,
      });
    case "UserPromptSubmit":
      return done({ ...agentTurn, prompt: str(data.prompt) ?? "" });
    case "PermissionRequest":
      return done({ ...agentTurn, ...tool() });
    case "PreToolUse":
      return done({ ...agentTurn, ...tool(), tool_use_id });
    case "PostToolUse":
      return done({
        ...agentTurn,
        ...tool(),
        tool_response: data.tool_response ?? null,
        tool_use_id,
      });
    case "ToolResultTransform":
      return done(ext({ ...tool(), tool_response: data.tool_response ?? null, tool_use_id }));
    case "PreModelRequest":
    case "PostModelRequest":
    case "ContextPrepare":
    case "PostToolBatch":
    case "AgentSettled":
      return done(ext());
  }
}

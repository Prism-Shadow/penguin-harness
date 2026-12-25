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
import { projectDirectories } from "../internal/project-directories.js";
import type { SessionHookGroup, SessionHooksConfig } from "../plugin/library.js";
import { DEFAULT_HOOK_TIMEOUT_S } from "./script-hook.js";

/** All 18 public session hook events (12 Codex events + 6 Penguin extensions). */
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
const LOCAL_FILE_RE = /\.(?:[cm]?[jt]s|sh|bash|zsh|py|rb|pl|ps1|cmd|bat|json|toml|ya?ml)$/i;
const HANDLER_COMMON_KEYS = ["type", "matcher", "timeout", "async", "statusMessage"];
const COMMAND_KEYS: ReadonlySet<string> = new Set([
  ...HANDLER_COMMON_KEYS,
  "command",
  "commandWindows",
]);
const MCP_KEYS: ReadonlySet<string> = new Set([
  ...HANDLER_COMMON_KEYS,
  "server",
  "tool",
  "input",
  "arguments",
]);
const GROUP_KEYS: ReadonlySet<string> = new Set(["matcher", "hooks"]);

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
export const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const nonEmptyStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const realOrResolve = (target: string): Promise<string> =>
  fs.realpath(target).catch(() => path.resolve(target));

function isWithinDir(file: string, root: string): boolean {
  const rel = path.relative(root, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function warnUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string,
  file: string,
  diagnostics: string[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) diagnostics.push(`unsupported ${label} field "${key}" in ${file}`);
  }
}

async function resolveCheckoutScope(resolvedWs: string): Promise<{
  repoRoot: string | null;
  dirs: string[];
  checkoutKey: string;
}> {
  const [dirs, realWs] = await Promise.all([
    projectDirectories(resolvedWs),
    realOrResolve(resolvedWs),
  ]);
  const topDir = dirs[0] ?? resolvedWs;
  const marker = path.join(topDir, ".git");
  const gitStat = await fs.stat(marker).catch(() => null);
  if (!gitStat || (!gitStat.isDirectory() && !gitStat.isFile())) {
    return { repoRoot: null, dirs, checkoutKey: `ws:${realWs}|no-git` };
  }
  const gitId = gitStat.isFile()
    ? `gitfile:${await realOrResolve(marker)}:${(await fs.readFile(marker, "utf8").catch(() => "")).trim()}`
    : `gitdir:${await realOrResolve(marker)}`;
  return {
    repoRoot: topDir,
    dirs,
    checkoutKey: `root:${await realOrResolve(topDir)}|ws:${realWs}|${gitId}`,
  };
}

function referencedFiles(command: string, cwd: string, workspaceDir: string): string[] {
  const expanded = command.replace(/\$\{?(?:CODEX|CLAUDE)_PROJECT_DIR\}?/g, () => workspaceDir);
  const refs = new Set<string>();
  for (const m of expanded.matchAll(/"([^"]+)"|'([^']+)'|([^\s;|&()<>]+)/g)) {
    const tok = m[1] ?? m[2] ?? m[3] ?? "";
    if (!tok || tok.startsWith("-") || /^[a-z]+:\/\//i.test(tok)) continue;
    if (!/[\\/]/.test(tok) && !LOCAL_FILE_RE.test(tok)) continue;
    refs.add(path.isAbsolute(tok) ? path.resolve(tok) : path.resolve(cwd, tok));
  }
  return [...refs].sort();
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

/**
 * Builds a bounded deterministic SHA-256 fingerprint over checkout identity, hook config file,
 * explicitly referenced files (including simple quoted local scripts), and the package or
 * sibling `hooks/` tree. Arbitrary dynamic shell or runtime dependencies are not covered.
 */
function buildDigestComputer(
  ctx: SourceCtx,
  event: SessionEventName,
  handler: SessionHookHandlerSummary,
): () => Promise<string> {
  const { checkoutKey, sourceKind, file, cwd, workspaceDir, repoRoot, packageDir } = ctx;
  const configDir = path.dirname(file);
  const handlerJson = JSON.stringify(handler);
  const refPaths =
    handler.type === "command"
      ? [
          ...new Set(
            (handler.commandWindows && handler.commandWindows !== handler.command
              ? [handler.command, handler.commandWindows]
              : [handler.command]
            ).flatMap((c) => referencedFiles(c, cwd, workspaceDir)),
          ),
        ].sort()
      : [];

  return async (): Promise<string> => {
    const hash = createHash("sha256");
    const [realExec, realFile, realWs, realRepo] = await Promise.all([
      realOrResolve(process.execPath),
      realOrResolve(file),
      realOrResolve(workspaceDir),
      repoRoot !== null ? realOrResolve(repoRoot) : Promise.resolve(null),
    ]);
    const neverWalkRoots = realRepo !== null ? [realWs, realRepo] : [realWs];
    const budget = { files: 0, bytes: 0, entries: 0 };

    const hashPath = async (
      label: string,
      filePath: string,
    ): Promise<{ real?: string; dirMode?: number; isLink?: boolean }> => {
      const lstat = await fs.lstat(filePath).catch(() => null);
      if (!lstat) {
        hash.update(`file:${label}\0missing\n`);
        return {};
      }
      const isLink = lstat.isSymbolicLink();
      if (isLink) hash.update(`link:${label}\0${await fs.readlink(filePath).catch(() => "")}\n`);
      const stat = isLink ? await fs.stat(filePath).catch(() => null) : lstat;
      if (!stat) {
        hash.update(`file:${label}\0dangling\n`);
        return {};
      }
      const real = await realOrResolve(filePath);
      if (stat.isDirectory()) {
        if (isLink) hash.update(`dirlink:${label}\0real:${real}\0mode:${stat.mode}\n`);
        return { real, dirMode: stat.mode, isLink };
      }
      if (!stat.isFile()) return { real };
      hash.update(`file:${label}\0real:${real}\0mode:${stat.mode}\0size:${stat.size}\n`);
      if (real === realExec) return { real };
      if (
        stat.size > MAX_SINGLE_SCRIPT_BYTES ||
        budget.files >= MAX_FINGERPRINT_FILES ||
        budget.bytes + stat.size > MAX_FINGERPRINT_TOTAL_BYTES
      ) {
        hash.update(`file:${label}\0capped\0mtime:${stat.mtimeMs}\0ctime:${stat.ctimeMs}\n`);
        return { real };
      }
      budget.files += 1;
      budget.bytes += stat.size;
      hash.update(await fs.readFile(real));
      hash.update("\0");
      return { real };
    };

    const hashTree = async (dir: string): Promise<void> => {
      const root = await hashPath("tree", dir);
      if (root.dirMode === undefined || root.real === undefined) return;
      const realRoot = root.real;
      const visited = new Set<string>([realRoot]);

      const walk = async (
        abs: string,
        realAbs: string,
        rel: string,
        mode: number,
      ): Promise<void> => {
        hash.update(`dir:${rel}\0real:${realAbs}\0mode:${mode}\n`);
        const names = await fs.readdir(abs).catch(() => null);
        if (!names) {
          hash.update(`dir:${rel}\0unreadable\n`);
          return;
        }
        names.sort();
        for (const name of names) {
          if (SKIPPED_DIR_NAMES.has(name)) continue;
          if (budget.entries >= MAX_FINGERPRINT_ENTRIES) {
            hash.update(`dir:${rel}\0entries_capped:${names.length}\n`);
            return;
          }
          budget.entries += 1;
          const childAbs = path.join(abs, name);
          const childRel = rel === "" ? name : `${rel}/${name}`;
          const res = await hashPath(`${realRoot}/${childRel}`, childAbs);
          if (res.dirMode === undefined || res.real === undefined) continue;
          const realDir = res.real;
          const blocked =
            visited.has(realDir) ||
            (res.isLink === true &&
              (isWithinDir(realRoot, realDir) ||
                neverWalkRoots.some(
                  (r) =>
                    realDir === r ||
                    isWithinDir(r, realDir) ||
                    (isWithinDir(realDir, r) && !isWithinDir(realRoot, r)),
                )));
          if (!blocked) {
            visited.add(realDir);
            await walk(childAbs, realDir, childRel, res.dirMode);
          }
        }
      };
      await walk(dir, realRoot, "", root.dirMode);
    };

    hash.update(`v1\0${checkoutKey}\0${sourceKind}\0${event}\0${realFile}\0${handlerJson}\n`);
    await hashPath("config", file);
    for (const ref of refPaths) await hashPath(`ref:${ref}`, ref);
    await hashTree(packageDir ?? path.join(configDir, "hooks"));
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
  file: string,
  diagnostics: string[],
): SessionHookHandlerSummary | null {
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
    raw.type === "command" ? COMMAND_KEYS : MCP_KEYS,
    "hook handler",
    file,
    diagnostics,
  );

  const issues: string[] = [];
  const check = (ok: boolean, msg: string): void => {
    if (!ok) issues.push(msg);
  };
  check(raw.matcher === undefined || typeof raw.matcher === "string", "matcher: expected string");
  check(
    raw.timeout === undefined ||
      (typeof raw.timeout === "number" && Number.isFinite(raw.timeout) && raw.timeout > 0),
    "timeout: expected positive number",
  );
  check(raw.async === undefined || typeof raw.async === "boolean", "async: expected boolean");
  check(
    raw.statusMessage === undefined || typeof raw.statusMessage === "string",
    "statusMessage: expected string",
  );
  if (raw.type === "command") {
    check(nonEmptyStr(raw.command), "command: must be a non-empty string");
    check(
      raw.commandWindows === undefined || nonEmptyStr(raw.commandWindows),
      "commandWindows: must be a non-empty string",
    );
  } else {
    check(nonEmptyStr(raw.server), "server: must be a non-empty string");
    check(nonEmptyStr(raw.tool), "tool: must be a non-empty string");
    check(raw.input === undefined || isRecord(raw.input), "input: expected object");
    check(raw.arguments === undefined || isRecord(raw.arguments), "arguments: expected object");
  }
  if (issues.length > 0) {
    diagnostics.push(`invalid hook handler in ${file}: ${issues.join("; ")}`);
    return null;
  }

  const common: HandlerCommon = {
    ...(raw.matcher !== undefined ? { matcher: raw.matcher as string } : {}),
    ...(raw.timeout !== undefined ? { timeout: raw.timeout as number } : {}),
    ...(raw.async !== undefined ? { async: raw.async as boolean } : {}),
    ...(raw.statusMessage !== undefined ? { statusMessage: raw.statusMessage as string } : {}),
  };
  if (raw.type === "command") {
    const cmdWin = raw.commandWindows as string | undefined;
    return {
      type: "command",
      command: raw.command as string,
      ...(cmdWin !== undefined ? { commandWindows: cmdWin } : {}),
      ...common,
    };
  }
  const args = (raw.input ?? raw.arguments) as Record<string, unknown> | undefined;
  return {
    type: "mcp_tool",
    server: raw.server as string,
    tool: raw.tool as string,
    ...(args !== undefined ? { arguments: { ...args } } : {}),
    ...common,
  };
}

function toRuntimeHandler(
  raw: SessionHookHandlerSummary,
  matcher: string | undefined,
): { handler: SessionHookHandlerSummary; timeoutS: number } {
  const timeout = raw.timeout !== undefined ? Math.min(MAX_TIMEOUT_S, raw.timeout) : undefined;
  const handler = { ...raw };
  if (matcher !== undefined) handler.matcher = matcher;
  if (timeout !== undefined) handler.timeout = timeout;
  if (
    handler.type === "command" &&
    process.platform === "win32" &&
    handler.commandWindows !== undefined
  ) {
    handler.command = handler.commandWindows;
  }
  return { handler, timeoutS: timeout ?? DEFAULT_HOOK_TIMEOUT_S };
}

interface ParsedHookItem {
  event: SessionEventName;
  matcher?: string;
  matcherRegex?: RegExp;
  handler: SessionHookHandlerSummary;
  timeoutS: number;
}

function parseHookEntriesSync(
  entries: Array<[string, unknown]>,
  file: string,
  diagnostics: string[],
): { items: ParsedHookItem[]; config: SessionHooksConfig } {
  const items: ParsedHookItem[] = [];
  const config: SessionHooksConfig = {};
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
    const parsedEntries: Array<SessionHookGroup | SessionHookHandlerSummary> = config[event] ?? [];
    const pushItem = (
      parsed: SessionHookHandlerSummary,
      compiled: { matcher?: string; matcherRegex?: RegExp },
    ): void => {
      const runtime = toRuntimeHandler(parsed, compiled.matcher);
      items.push({
        event,
        ...(compiled.matcher !== undefined ? { matcher: compiled.matcher } : {}),
        ...(compiled.matcherRegex !== undefined ? { matcherRegex: compiled.matcherRegex } : {}),
        handler: runtime.handler,
        timeoutS: runtime.timeoutS,
      });
    };
    for (const entry of rawGroups) {
      if (!isRecord(entry)) {
        diagnostics.push(`hook group for "${event}" in ${file} must be an object`);
        continue;
      }
      if (Array.isArray(entry.hooks)) {
        warnUnknownKeys(entry, GROUP_KEYS, "hook group", file, diagnostics);
        if (entry.matcher !== undefined && typeof entry.matcher !== "string") {
          diagnostics.push(`invalid hook matcher for "${event}" in ${file}: expected string`);
          continue;
        }
        const groupMatcher = entry.matcher;
        const compiledGroup = compileMatcher(groupMatcher, file, diagnostics);
        if (compiledGroup.invalid) continue;
        const groupHandlers: SessionHookHandlerSummary[] = [];
        for (const rawHandler of entry.hooks) {
          const parsed = parseHandler(rawHandler, file, diagnostics);
          if (parsed === null) continue;
          const compiled =
            parsed.matcher !== undefined
              ? compileMatcher(parsed.matcher, file, diagnostics)
              : compiledGroup;
          if (compiled.invalid) continue;
          groupHandlers.push(parsed);
          pushItem(parsed, compiled);
        }
        if (groupHandlers.length > 0) {
          parsedEntries.push({
            ...(groupMatcher !== undefined ? { matcher: groupMatcher } : {}),
            hooks: groupHandlers,
          });
        }
      } else if (typeof entry.type === "string") {
        const parsed = parseHandler(entry, file, diagnostics);
        if (parsed === null) continue;
        const compiled = compileMatcher(parsed.matcher, file, diagnostics);
        if (compiled.invalid) continue;
        parsedEntries.push(parsed);
        pushItem(parsed, compiled);
      } else {
        diagnostics.push(`hook group for "${event}" in ${file} is missing a "hooks" array`);
      }
    }
    if (parsedEntries.length > 0) config[event] = parsedEntries;
  }
  return { items, config };
}

async function parseHooksEntries(entries: Array<[string, unknown]>, ctx: SourceCtx): Promise<void> {
  const { items } = parseHookEntriesSync(entries, ctx.file, ctx.diagnostics);
  for (const item of items) {
    const computeDigest = buildDigestComputer(ctx, item.event, item.handler);
    ctx.hooks.push({
      sourceKind: ctx.sourceKind,
      file: ctx.file,
      cwd: ctx.cwd,
      event: item.event,
      ...(item.matcher !== undefined ? { matcher: item.matcher } : {}),
      ...(item.matcherRegex !== undefined ? { matcherRegex: item.matcherRegex } : {}),
      handler: item.handler,
      timeoutS: item.timeoutS,
      digest: await computeDigest(),
      computeDigest,
    });
  }
}

/**
 * Reads and validates an optional `.codex/hooks.json`-shaped session-event hook map, preserving
 * original nested groups and both command spellings (`command` and `commandWindows`).
 */
export function readSessionHooks(
  value: unknown,
  at = "hooks",
  warnings: string[] = [],
): SessionHooksConfig | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    warnings.push(`${at} must be an object keyed by session hook event names; ignored`);
    return undefined;
  }
  const { config } = parseHookEntriesSync(Object.entries(value), at, warnings);
  return Object.keys(config).length > 0 ? config : undefined;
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
  const scope = await resolveCheckoutScope(resolvedWs);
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
    stop_hook_active: data.stop_hook_active === true,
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

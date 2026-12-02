/**
 * The Codex hook lifecycle: install, status and uninstall against `$CODEX_HOME/hooks.json`.
 *
 * Codex has no hook-write RPC, so this module edits the JSON file itself. Three rules keep that
 * safe: every write is preceded by a byte-for-byte backup and a durable intent row; the file is
 * replaced atomically through a same-directory rename; and no other handler, unknown field or
 * user edit is ever dropped. Ownership is a `--hook-id <id>` argv marker, never a position.
 *
 * Trust is Codex's own state: a new handler is `untrusted` until the user confirms it in the TUI
 * `/hooks` screen, which writes `[hooks.state.'<path>:<event>:<i>:<j>'] trusted_hash` into
 * `config.toml`. Status compares that hash with the live `hooks/list` hash, because the RPC caches
 * trust at app-server start and would otherwise report a stale verdict.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  RsiError,
  validateHookInstallRequest,
  type HookEventName,
  type HookInstallRequest,
  type HookInstallResponse,
  type HookRunStatus,
  type HookStatus,
  type HookTrustStatus,
  type HookUninstallResponse,
} from "@prismshadow/rsi-protocol";
import type { AdapterDatabase } from "../../db.js";
import type { HookRow } from "../../queue/store.js";

/** What a shim handler's command looks like on each platform. */
export interface HandlerCommand {
  command: string;
  commandWindows: string;
}

/** Single-quotes one POSIX shell argument; an embedded quote is closed, escaped and reopened. */
function posixQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Double-quotes one Windows argument, escaping embedded quotes for `cmd.exe`. */
function windowsQuote(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

/**
 * The command the host runs for one hook: the current Node binary, this adapter's entry point,
 * the `hook` subcommand and the state directory. Quoting is per platform because the host passes
 * the string to a shell.
 */
export function shimHandlerCommand(input: {
  nodePath: string;
  adapterPath: string;
  stateDir: string;
  hookId: string;
  profile?: string;
}): HandlerCommand {
  const argv = [
    input.nodePath,
    input.adapterPath,
    "hook",
    "--hook-id",
    input.hookId,
    "--state-dir",
    input.stateDir,
    ...(input.profile !== undefined ? ["--profile", input.profile] : []),
  ];
  return {
    command: argv.map(posixQuote).join(" "),
    commandWindows: argv.map(windowsQuote).join(" "),
  };
}

/** The slice of the app-server client status needs; a test can supply a stub. */
export interface HookLister {
  listHooks(): Promise<unknown>;
  close(): Promise<void>;
}

export interface CodexHooksOptions {
  db: AdapterDatabase;
  sourceId: string;
  stateDir: string;
  codexHome: string;
  buildHandler: (hookId: string) => HandlerCommand;
  /** A short-lived app-server for live trust state; null when the CLI is unavailable. */
  appServer?: () => Promise<HookLister | null>;
  now?: () => Date;
}

export interface CodexHooks {
  install(body: unknown): Promise<HookInstallResponse>;
  status(hookId?: string): Promise<{ hooks: HookStatus[] }>;
  remove(hookId: string, purgeBuffer: boolean): Promise<HookUninstallResponse>;
}

interface ObservedHook {
  key: string;
  eventName: string;
  command: string;
  currentHash: string;
  trustStatus: HookTrustStatus;
  enabled: boolean;
  isManaged: boolean;
  errors: string[];
}

const HOOKS_FILE = "hooks.json";
const CONFIG_FILE = "config.toml";

function sha256(value: string | Buffer): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `{}` or `{ "hooks": { "Stop": [], "SessionEnd": [] } }` — nothing a user or hook still owns. */
function documentIsEmpty(doc: Record<string, unknown>): boolean {
  const keys = Object.keys(doc);
  if (keys.length === 0) return true;
  if (keys.length !== 1 || !isRecord(doc.hooks)) return false;
  return Object.values(doc.hooks).every((value) => Array.isArray(value) && value.length === 0);
}

function invalidRequest(message: string): RsiError {
  return new RsiError("invalid_request", message, { phase: "hook" });
}

function hookNotFound(hookId: string): RsiError {
  return new RsiError("hook_not_found", `No hook ${JSON.stringify(hookId)} is installed.`, {
    phase: "hook",
  });
}

function eventSnake(event: HookEventName): string {
  return event === "Stop" ? "stop" : "session_end";
}

function hooksPath(codexHome: string): string {
  return path.join(codexHome, HOOKS_FILE);
}

/** A handler owns a marker when `--hook-id <id>` appears as a token pair. */
export function hasHookMarker(command: string, hookId: string): boolean {
  const tokens = command.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  const bare = tokens.map((t) => t.replace(/^["']|["']$/g, ""));
  for (let i = 0; i < bare.length - 1; i++) {
    if (bare[i] === "--hook-id" && bare[i + 1] === hookId) return true;
  }
  return false;
}

interface Position {
  groupIndex: number;
  handlerIndex: number;
}

/** Where this hook's handler sits in the document, if it is there at all. */
function findPosition(
  doc: Record<string, unknown>,
  event: HookEventName,
  hookId: string,
): { entry: Record<string, unknown>; position: Position } | null {
  const groups = isRecord(doc.hooks) ? doc.hooks[event] : undefined;
  if (!Array.isArray(groups)) return null;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    if (!isRecord(group) || !Array.isArray(group.hooks)) continue;
    for (let j = 0; j < group.hooks.length; j++) {
      const entry = group.hooks[j];
      if (!isRecord(entry)) continue;
      const command =
        typeof entry.command === "string"
          ? entry.command
          : typeof entry.commandWindows === "string"
            ? entry.commandWindows
            : "";
      if (hasHookMarker(command, hookId))
        return { entry, position: { groupIndex: i, handlerIndex: j } };
    }
  }
  return null;
}

/** Parses `[hooks.state.'<key>'] trusted_hash = "..."` entries from config.toml. */
export function readTrustedHashes(configPath: string): Map<string, string> {
  const hashes = new Map<string, string>();
  let text: string;
  try {
    text = readFileSync(configPath, "utf8");
  } catch {
    return hashes;
  }
  let section: string | null = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const sectionMatch = /^\[hooks\.state\.(['"])(.*)\1\]$/.exec(line);
    if (sectionMatch !== null) {
      section = sectionMatch[2]!;
      continue;
    }
    if (line.startsWith("[")) {
      section = null;
      continue;
    }
    const hashMatch = /^trusted_hash\s*=\s*(['"])(.*)\1$/.exec(line);
    if (hashMatch !== null && section !== null) hashes.set(section, hashMatch[2]!);
  }
  return hashes;
}

/** The live hooks/list answer, flattened across the shapes 0.172/0.173 return. */
function flattenHookList(result: unknown): ObservedHook[] {
  const groups =
    isRecord(result) && Array.isArray(result.data)
      ? result.data
      : isRecord(result) && Array.isArray(result.hooks)
        ? [result]
        : [];
  const observed: ObservedHook[] = [];
  for (const group of groups) {
    if (!isRecord(group) || !Array.isArray(group.hooks)) continue;
    for (const entry of group.hooks) {
      if (!isRecord(entry)) continue;
      const key = typeof entry.key === "string" ? entry.key : "";
      const command = typeof entry.command === "string" ? entry.command : "";
      const currentHash = typeof entry.currentHash === "string" ? entry.currentHash : "";
      const errors = Array.isArray(entry.errors)
        ? entry.errors.filter((e): e is string => typeof e === "string")
        : [];
      const trust = typeof entry.trustStatus === "string" ? entry.trustStatus : "unknown";
      observed.push({
        key,
        eventName: typeof entry.eventName === "string" ? entry.eventName : "",
        command,
        currentHash,
        trustStatus: (["managed", "trusted", "untrusted", "modified"].includes(trust)
          ? trust
          : "unknown") as HookTrustStatus,
        enabled: entry.enabled !== false,
        isManaged: entry.isManaged === true,
        errors,
      });
    }
  }
  return observed;
}

export function createCodexHooks(options: CodexHooksOptions): CodexHooks {
  const { db, sourceId, stateDir, codexHome } = options;
  const now = options.now ?? (() => new Date());
  const configPath = hooksPath(codexHome);
  const tomlPath = path.join(codexHome, CONFIG_FILE);
  const backupDir = path.join(stateDir, "backups", "hooks");

  function readDocument(): { bytes: Buffer | null; doc: Record<string, unknown> } {
    let bytes: Buffer;
    try {
      bytes = readFileSync(configPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { bytes: null, doc: {} };
      throw new RsiError("hook_write_denied", "The hook configuration cannot be read.", {
        phase: "hook",
      });
    }
    try {
      const parsed: unknown = JSON.parse(bytes.toString("utf8"));
      if (!isRecord(parsed)) throw new Error("not an object");
      return { bytes, doc: parsed };
    } catch {
      throw new RsiError("hook_config_corrupted", "hooks.json is not a JSON object.", {
        phase: "hook",
      });
    }
  }

  function writeDocument(doc: Record<string, unknown>): void {
    const tmp = path.join(path.dirname(configPath), `.${HOOKS_FILE}.${process.pid}.tmp`);
    try {
      mkdirSync(path.dirname(configPath), { recursive: true });
      writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      renameSync(tmp, configPath);
    } catch (error) {
      rmSync(tmp, { force: true });
      throw new RsiError("hook_write_denied", "The hook configuration cannot be written.", {
        phase: "hook",
        details: { reason: error instanceof Error ? error.message : String(error) },
      });
    }
  }

  /** The document with this hook appended after every existing entry, or a description of why not. */
  function withHandler(
    doc: Record<string, unknown>,
    request: HookInstallRequest,
  ): { next: Record<string, unknown>; changes: string[] } {
    const handler = options.buildHandler(request.hook_id);
    const next = structuredClone(doc);
    if (!isRecord(next.hooks)) next.hooks = {};
    const hooks = next.hooks as Record<string, unknown>;
    if (hooks[request.event] === undefined) {
      hooks[request.event] = [];
    }
    if (!Array.isArray(hooks[request.event])) {
      throw new RsiError("hook_config_corrupted", `hooks.${request.event} is not an array.`, {
        phase: "hook",
      });
    }
    const groups = hooks[request.event] as unknown[];
    const appended = {
      type: "command",
      command: handler.command,
      commandWindows: handler.commandWindows,
      timeout: 30,
    };
    // A group of its own: the user's groups, their matchers and their order stay exactly as-is.
    groups.push({ hooks: [appended] });
    return {
      next,
      changes: [
        `hooks.${request.event}: append command handler marked --hook-id ${request.hook_id}`,
      ],
    };
  }

  /** Removes only this hook's handler; leaves every other byte of structure as the user left it. */
  function withoutHandler(
    doc: Record<string, unknown>,
    row: HookRow,
  ): { next: Record<string, unknown>; removed: boolean } {
    const found = findPosition(doc, row.event, row.hookId);
    if (found === null) return { next: doc, removed: false };
    const next = structuredClone(doc);
    const groups = (next.hooks as Record<string, unknown>)[row.event] as unknown[];
    const group = groups[found.position.groupIndex] as Record<string, unknown>;
    const handlers = group.hooks as unknown[];
    handlers.splice(found.position.handlerIndex, 1);
    if (handlers.length === 0) groups.splice(found.position.groupIndex, 1);
    return { next, removed: true };
  }

  async function observe(): Promise<ObservedHook[]> {
    if (options.appServer === undefined) return [];
    let client: HookLister | null = null;
    try {
      client = await options.appServer();
      if (client === null) return [];
      return flattenHookList(await client.listHooks());
    } catch {
      // A missing or failing CLI leaves status to the config file alone.
      return [];
    } finally {
      await client?.close().catch(() => undefined);
    }
  }

  /** The platform-facing status of one row, from the file, config.toml and the live list. */
  function describe(row: HookRow, observed: readonly ObservedHook[]): HookStatus {
    const delivery = {
      source_revision: 0,
      pending_count: db.queue.countPendingSpoolForHook(row.hookId),
      buffer_bytes: db.queue.queueUsage(sourceId).totalBytes,
    };
    let doc: Record<string, unknown>;
    try {
      doc = readDocument().doc;
    } catch {
      return {
        hook_id: row.hookId,
        status: "broken",
        trust_status: "unknown",
        current_hash: "",
        is_managed: false,
        installed_paths: [],
        config_backup_paths: row.backupPath === null ? [] : [row.backupPath],
        delivery,
        action_required: "Repair the hook configuration file, then retry.",
      };
    }
    const found = findPosition(doc, row.event, row.hookId);
    if (found === null) {
      return {
        hook_id: row.hookId,
        status: "not_installed",
        trust_status: "unknown",
        current_hash: "",
        is_managed: false,
        installed_paths: [],
        config_backup_paths: row.backupPath === null ? [] : [row.backupPath],
        delivery,
      };
    }

    const live = observed.find(
      (o) => o.key === row.trustKey || hasHookMarker(o.command, row.hookId),
    );
    const currentHash =
      live !== undefined && live.currentHash !== ""
        ? live.currentHash
        : sha256(JSON.stringify(found.entry));
    // The ledger's key holds this machine's real path; the RPC's key is authoritative only when
    // the ledger has none (e.g. an install that predates this process).
    const trustedHash = readTrustedHashes(tomlPath).get(row.trustKey ?? live?.key ?? "");
    const trust: HookTrustStatus =
      live?.isManaged === true
        ? "managed"
        : trustedHash !== undefined && trustedHash === currentHash
          ? "trusted"
          : live !== undefined && live.currentHash !== "" && trustedHash !== undefined
            ? "modified"
            : (live?.trustStatus ?? "untrusted");

    let status: HookRunStatus;
    let actionRequired: string | undefined;
    if (live !== undefined && (!live.enabled || live.errors.length > 0)) {
      status = "broken";
      actionRequired = "Fix or re-enable this handler in the host harness.";
    } else if (trust === "trusted" || trust === "managed") {
      status = "active";
    } else if (trust === "modified") {
      status = "pending_trust";
      actionRequired = "trust_hook";
    } else {
      status = "pending_trust";
      actionRequired = "trust_hook";
    }

    return {
      hook_id: row.hookId,
      status,
      trust_status: trust,
      current_hash: currentHash,
      ...(trustedHash !== undefined ? { trusted_hash: trustedHash } : {}),
      is_managed: live?.isManaged === true,
      installed_paths: [configPath],
      config_backup_paths: row.backupPath === null ? [] : [row.backupPath],
      delivery,
      ...(actionRequired !== undefined ? { action_required: actionRequired } : {}),
    };
  }

  /**
   * A crash between the intent row and the rename is settled here: the disk digest says whether
   * the write landed. A `pending` row whose file carries the handler becomes `installed`; one
   * whose file does not is marked `removed`, so a retry starts clean instead of reporting a
   * handler that was never written.
   */
  function reconcile(): void {
    for (const row of db.queue.listHooks(sourceId)) {
      if (row.stage !== "pending") continue;
      const at = now().toISOString();
      let bytes: Buffer | null = null;
      let doc: Record<string, unknown> | null = null;
      try {
        const read = readDocument();
        bytes = read.bytes;
        doc = read.doc;
      } catch {
        doc = null;
      }
      const landed = doc !== null && findPosition(doc, row.event, row.hookId) !== null;
      db.queue.upsertHook({
        ...row,
        stage: landed ? "installed" : "removed",
        configAfterSha256: landed && bytes !== null ? sha256(bytes) : row.configAfterSha256,
        updatedAt: at,
      });
    }
  }

  async function install(body: unknown): Promise<HookInstallResponse> {
    const request = validateHookInstallRequest(body);
    reconcile();
    const existing = db.queue.getHook(request.hook_id);
    if (existing !== null && existing.stage !== "removed") {
      if (existing.event !== request.event) {
        throw invalidRequest(`Hook ${request.hook_id} is already installed for ${existing.event}.`);
      }
      // A retried install is a no-op only while the handler is still on disk; if the user
      // removed it by hand, the same request installs it again.
      const stillThere = findPosition(readDocument().doc, existing.event, request.hook_id) !== null;
      if (stillThere) {
        return {
          changed: false,
          dry_run: request.dry_run === true,
          hook: describe(existing, await observe()),
          changes: [],
        };
      }
    }

    const { bytes, doc } = readDocument();
    const proposed = withHandler(doc, request);
    const changed = JSON.stringify(proposed.next) !== JSON.stringify(doc);
    const createdAt = existing?.createdAt ?? now().toISOString();

    if (request.dry_run === true) {
      const synthetic: HookRow = {
        hookId: request.hook_id,
        sourceId,
        event: request.event,
        configPath,
        marker: `--hook-id ${request.hook_id}`,
        trustKey: null,
        command: options.buildHandler(request.hook_id).command,
        configBeforeSha256: bytes === null ? null : sha256(bytes),
        configBeforeAbsent: bytes === null,
        configAfterSha256: null,
        backupPath: null,
        stage: changed ? "pending" : "installed",
        isManaged: false,
        createdAt,
        updatedAt: now().toISOString(),
      };
      const found = findPosition(proposed.next, request.event, request.hook_id);
      const key =
        found === null
          ? null
          : `${configPath}:${eventSnake(request.event)}:${found.position.groupIndex}:${found.position.handlerIndex}`;
      const hook = describe({ ...synthetic, trustKey: key }, await observe());
      return { changed, dry_run: true, hook, changes: proposed.changes };
    }

    if (!changed) {
      const row: HookRow = {
        hookId: request.hook_id,
        sourceId,
        event: request.event,
        configPath,
        marker: `--hook-id ${request.hook_id}`,
        trustKey: existing?.trustKey ?? null,
        command: options.buildHandler(request.hook_id).command,
        configBeforeSha256: existing?.configBeforeSha256 ?? (bytes === null ? null : sha256(bytes)),
        configBeforeAbsent: existing?.configBeforeAbsent ?? bytes === null,
        configAfterSha256: bytes === null ? null : sha256(bytes),
        backupPath: null,
        stage: "removed",
        isManaged: false,
        createdAt,
        updatedAt: now().toISOString(),
      };
      db.queue.upsertHook(row);
      return { changed: false, dry_run: false, hook: describe(row, await observe()), changes: [] };
    }

    const stamp = now().toISOString().replace(/[:.]/g, "-");
    const backupPath = path.join(backupDir, `${request.hook_id}-${stamp}.json`);
    let wroteIntent = false;
    try {
      const pendingRow: HookRow = {
        hookId: request.hook_id,
        sourceId,
        event: request.event,
        configPath,
        marker: `--hook-id ${request.hook_id}`,
        trustKey: null,
        command: options.buildHandler(request.hook_id).command,
        configBeforeSha256: bytes === null ? null : sha256(bytes),
        configBeforeAbsent: bytes === null,
        configAfterSha256: null,
        backupPath: bytes === null ? null : backupPath,
        stage: "pending",
        isManaged: false,
        createdAt,
        updatedAt: now().toISOString(),
      };
      db.queue.upsertHook(pendingRow);
      wroteIntent = true;
      if (bytes !== null) {
        mkdirSync(backupDir, { recursive: true });
        writeFileSync(backupPath, bytes, { mode: 0o600 });
      }
      writeDocument(proposed.next);
      const afterBytes = readFileSync(configPath);
      const found = findPosition(proposed.next, request.event, request.hook_id);
      const trustKey =
        found === null
          ? null
          : `${configPath}:${eventSnake(request.event)}:${found.position.groupIndex}:${found.position.handlerIndex}`;
      const installed: HookRow = {
        ...pendingRow,
        trustKey,
        configAfterSha256: sha256(afterBytes),
        stage: "installed",
        updatedAt: now().toISOString(),
      };
      db.queue.upsertHook(installed);
      return {
        changed: true,
        dry_run: false,
        hook: describe(installed, await observe()),
        changes: proposed.changes,
      };
    } catch (error) {
      if (wroteIntent && bytes !== null) {
        // The original bytes are still in memory: put them back rather than leave a half state.
        try {
          writeFileSync(configPath, bytes);
        } catch {
          // Leave the backup for manual recovery; the error below carries the reason.
        }
      }
      throw error;
    }
  }

  async function status(hookId?: string): Promise<{ hooks: HookStatus[] }> {
    reconcile();
    const observed = await observe();
    const rows = db.queue
      .listHooks(sourceId)
      .filter((row) => hookId === undefined || row.hookId === hookId);
    if (hookId !== undefined && rows.length === 0) throw hookNotFound(hookId);
    return { hooks: rows.map((row) => describe(row, observed)) };
  }

  async function remove(hookId: string, purgeBuffer: boolean): Promise<HookUninstallResponse> {
    const row = db.queue.getHook(hookId);
    if (row === null || row.sourceId !== sourceId) throw hookNotFound(hookId);
    if (row.stage === "removed") {
      return { hook_id: hookId, removed: false, purged_count: 0 };
    }

    const { bytes, doc } = readDocument();
    const currentSha = bytes === null ? null : sha256(bytes);
    const allRows = db.queue.listHooks(sourceId).filter((r) => r.hookId !== hookId);
    const sharing = allRows.filter((r) => r.configPath === row.configPath && r.stage !== "removed");
    const untouched = currentSha !== null && currentSha === row.configAfterSha256;

    // A whole-file restore would also restore every handler the backup happens to contain,
    // including hooks installed earlier and already uninstalled. Only restore when the bytes
    // belong to this hook alone.
    let backupDoc: Record<string, unknown> | null = null;
    if (row.backupPath !== null && existsSync(row.backupPath)) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(row.backupPath, "utf8"));
        backupDoc = isRecord(parsed) ? parsed : null;
      } catch {
        backupDoc = null;
      }
    }
    const backupHasOtherMarkers =
      backupDoc !== null &&
      allRows.some((other) => findPosition(backupDoc!, other.event, other.hookId) !== null);
    const canRestoreWhole = untouched && sharing.length === 0 && !backupHasOtherMarkers;

    const at = now().toISOString();
    let removed = false;
    if (canRestoreWhole && row.configBeforeAbsent) {
      rmSync(configPath, { force: true });
      removed = true;
    } else if (canRestoreWhole && row.backupPath !== null && backupDoc !== null) {
      writeFileSync(configPath, readFileSync(row.backupPath));
      removed = true;
    } else {
      const stripped = withoutHandler(doc, row);
      if (stripped.removed) {
        removed = true;
        const createdByAdapter =
          row.configBeforeAbsent ||
          allRows.some((r) => r.configPath === row.configPath && r.configBeforeAbsent);
        if (createdByAdapter && documentIsEmpty(stripped.next)) {
          rmSync(configPath, { force: true });
        } else {
          writeDocument(stripped.next);
        }
      }
    }

    db.queue.upsertHook({ ...row, stage: "removed", updatedAt: at });
    const purged = purgeBuffer ? db.queue.purgeSpoolForHook(hookId) : 0;
    return { hook_id: hookId, removed, purged_count: purged };
  }

  return { install, status, remove };
}

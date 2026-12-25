/**
 * Concurrency-safe canonical configuration file abstractions:
 * - {@link ConfigFile}: format-agnostic base class providing canonical path
 *   resolution, in-process FIFO serialization, OS-level cross-process exclusive
 *   file locking (`fs-native-extensions` `waitForLock` / `unlock`), same-directory
 *   atomic temp-file + rename, content-hash CAS retry against non-cooperating
 *   external editors, mode `0600` enforcement for secret-bearing files, and
 *   error-isolated post-commit watchers.
 * - {@link TomlConfigFile}: TOML canonical config files (`.project_config.toml`,
 *   `.vault.toml`, `org_config.toml`) preserving unknown sections.
 * - {@link YamlConfigFile}: YAML canonical config files (`system_config.yaml`)
 *   preserving comments via `yaml.parseDocument`.
 *
 * Concurrency safety does not depend on sharing a single JS object instance:
 * in-process serialization and watchers are keyed by canonicalized path, and
 * cross-process exclusion is enforced by the OS kernel on a dedicated lockfile
 * (never unlinked, auto-released on process exit or crash).
 */
import { createHash } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { parseDocument, type Document } from "yaml";
import {
  agentVaultPath,
  atomicWriteFile,
  isValidId,
  parseProjectConfigToml,
  projectConfigPath,
  projectDir,
  renderProjectConfigToml,
  systemConfigPath,
} from "@prismshadow/penguin-core";

const require = createRequire(import.meta.url);

interface NativeLockModule {
  waitForLock(fd: number): Promise<void>;
  unlock(fd: number): void;
}

let cachedLockModule: NativeLockModule | null = null;
function loadNativeLock(): NativeLockModule {
  if (cachedLockModule === null) {
    cachedLockModule = require("fs-native-extensions") as NativeLockModule;
  }
  return cachedLockModule;
}

/** Thrown when an existing configuration file cannot be parsed; writers fail closed. */
export class ConfigCorruptError extends Error {
  readonly filePath: string;
  constructor(filePath: string, detail: string) {
    super(`Corrupt configuration file ${filePath}: ${detail}`);
    this.name = "ConfigCorruptError";
    this.filePath = filePath;
  }
}

/** Thrown when repeated external modifications prevent a safe compare-and-swap commit. */
export class ConfigConflictError extends Error {
  readonly filePath: string;
  constructor(filePath: string) {
    super(`Concurrent external modification conflict while updating ${filePath}`);
    this.name = "ConfigConflictError";
    this.filePath = filePath;
  }
}

/** Thrown when a caller supplies an invalid scope identifier or invalid config payload. */
export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigValidationError";
  }
}

export interface ConfigFileOptions {
  /** POSIX file permission mode enforced on write (e.g. `0o600` for secret-bearing files). */
  mode?: number;
  /**
   * Dedicated directory for OS lockfiles (e.g. `<root>/.locks`) so lockfiles never
   * clutter project or agent folders. Falls back to `path.dirname(filePath)` when omitted.
   */
  lockDir?: string;
}

export interface TomlConfigFileOptions extends ConfigFileOptions {
  /** `"project"` uses the canonical `.project_config.toml` parser/renderer; `"toml"` uses generic TOML. */
  format?: "project" | "toml";
}

export interface TableUpdateOutcome<R> {
  table: Record<string, unknown>;
  result: R;
  changed?: boolean;
  /** When true, removes the file instead of writing an empty table (e.g. emptied `.vault.toml`). */
  deleteFile?: boolean;
}

export interface SectionUpdateOutcome<T, R = T> {
  value: T | undefined;
  result: R;
  changed?: boolean;
}

export interface YamlUpdateOutcome<R> {
  result: R;
  changed?: boolean;
}

export type ConfigFileWatcher = (event: { path: string; section: string | null }) => void;

interface WatcherEntry {
  canonicalKey: string;
  section: string | null;
  listener: ConfigFileWatcher;
}

interface GlobalCoordinatorState {
  queues: Map<string, Promise<unknown>>;
  watchers: Set<WatcherEntry>;
}

const GLOBAL_STATE_KEY = Symbol.for("penguin.setting.configFileState");
const MAX_CAS_RETRIES = 3;

function globalState(): GlobalCoordinatorState {
  const g = globalThis as Record<symbol, GlobalCoordinatorState | undefined>;
  let state = g[GLOBAL_STATE_KEY];
  if (!state) {
    state = { queues: new Map(), watchers: new Set() };
    g[GLOBAL_STATE_KEY] = state;
  }
  return state;
}

function assertValidSegment(name: string, value: string): void {
  if (typeof value !== "string" || !isValidId(value)) {
    throw new ConfigValidationError(`${name} must be a valid identifier.`);
  }
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Resolves a stable barrier key synchronously by canonicalizing the deepest existing
 * ancestor with `fs.realpathSync`, preventing duplicate queues across case aliases
 * or symlinked parent paths while preserving FIFO invocation order.
 */
function canonicalFileKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  const tail: string[] = [];
  let cursor = resolved;
  for (;;) {
    try {
      const real = fsSync.realpathSync(cursor);
      return tail.length === 0 ? real : path.join(real, ...tail.reverse());
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        return resolved;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) return resolved;
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

async function readRawIfExists(
  filePath: string,
): Promise<{ exists: true; text: string; hash: string } | { exists: false; hash: null }> {
  try {
    const text = await fs.readFile(filePath, "utf8");
    return { exists: true, text, hash: sha256(text) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { exists: false, hash: null };
    }
    throw err;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Format-agnostic canonical configuration file with in-process FIFO serialization
 * and OS-level cross-process exclusive locking.
 */
export abstract class ConfigFile {
  readonly path: string;
  protected readonly mode: number | undefined;
  protected readonly lockDir: string | undefined;

  constructor(filePath: string, options: ConfigFileOptions = {}) {
    this.path = path.resolve(filePath);
    this.mode = options.mode;
    this.lockDir = options.lockDir !== undefined ? path.resolve(options.lockDir) : undefined;
  }

  /** Subscribes to committed writes on this file (and optional section). Returns unsubscribe. */
  watch(listener: ConfigFileWatcher, section: string | null = null): () => void {
    const entry: WatcherEntry = {
      canonicalKey: canonicalFileKey(this.path),
      section,
      listener,
    };
    const { watchers } = globalState();
    watchers.add(entry);
    return () => {
      watchers.delete(entry);
    };
  }

  private lockFilePath(canonicalKey: string): string {
    if (this.lockDir !== undefined) {
      return path.join(this.lockDir, `${sha256(canonicalKey)}.lock`);
    }
    return `${this.path}.lock`;
  }

  protected notify(section: string | null): void {
    const key = canonicalFileKey(this.path);
    for (const entry of [...globalState().watchers]) {
      if (entry.canonicalKey !== key) continue;
      if (entry.section !== null && section !== null && entry.section !== section) continue;
      try {
        entry.listener({ path: this.path, section });
      } catch {
        // Watcher errors are isolated so committed writes and other listeners stand.
      }
    }
  }

  /**
   * Acquires both the process-local FIFO barrier and the OS-level exclusive lock on the
   * file's dedicated lockfile before running `work`.
   */
  protected async withExclusiveLock<T>(work: () => Promise<T>): Promise<T> {
    const key = canonicalFileKey(this.path);
    const { queues } = globalState();
    const prev = queues.get(key) ?? Promise.resolve();
    const run = prev.then(
      () => this.withOsLock(key, work),
      () => this.withOsLock(key, work),
    );
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    queues.set(key, tail);
    try {
      return await run;
    } finally {
      if (queues.get(key) === tail) {
        queues.delete(key);
      }
    }
  }

  private async withOsLock<T>(canonicalKey: string, work: () => Promise<T>): Promise<T> {
    const lockPath = this.lockFilePath(canonicalKey);
    await fs.mkdir(path.dirname(lockPath), { recursive: true });
    const fh = await fs.open(lockPath, "a+", 0o600);
    const { waitForLock, unlock } = loadNativeLock();
    let locked = false;
    try {
      await waitForLock(fh.fd);
      locked = true;
      return await work();
    } finally {
      if (locked) {
        try {
          unlock(fh.fd);
        } catch {
          // Closing the fd also releases the OS lock.
        }
      }
      await fh.close().catch(() => undefined);
    }
  }

  protected async commitAtomically(
    expectedHash: string | null,
    nextText: string | null,
  ): Promise<boolean> {
    const verify = await readRawIfExists(this.path);
    if (verify.hash !== expectedHash) {
      return false;
    }
    if (nextText === null) {
      await fs.rm(this.path, { force: true });
      return true;
    }
    await fs.mkdir(path.dirname(this.path), { recursive: true });
    await atomicWriteFile(this.path, nextText, {
      followSymlinks: true,
      ...(this.mode !== undefined ? { mode: this.mode } : {}),
    });
    return true;
  }
}

/** TOML canonical configuration file (`.project_config.toml`, `.vault.toml`, `org_config.toml`). */
export class TomlConfigFile extends ConfigFile {
  private readonly format: "project" | "toml";

  constructor(filePath: string, options: TomlConfigFileOptions = {}) {
    super(filePath, options);
    this.format = options.format ?? "toml";
  }

  private parseTable(raw: string): Record<string, unknown> {
    try {
      const parsed =
        this.format === "project" ? parseProjectConfigToml(raw) : (parseToml(raw) as unknown);
      if (!isPlainRecord(parsed)) {
        throw new Error("root value must be a table");
      }
      return parsed;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new ConfigCorruptError(this.path, detail);
    }
  }

  private renderTable(table: Record<string, unknown>): string {
    if (this.format === "project") {
      return renderProjectConfigToml(table);
    }
    const text = stringifyToml(table);
    return text.endsWith("\n") ? text : `${text}\n`;
  }

  /** Reads and parses the full TOML table. Returns null when absent; throws on corruption. */
  async readTable(): Promise<Record<string, unknown> | null> {
    const raw = await readRawIfExists(this.path);
    if (!raw.exists) return null;
    return this.parseTable(raw.text);
  }

  /** Reads one top-level section from the TOML file. */
  async readSection<T = unknown>(section: string): Promise<T | undefined> {
    const table = await this.readTable();
    return table ? (table[section] as T | undefined) : undefined;
  }

  /**
   * Performs a serialized, OS-locked, CAS-verified read-modify-write on the TOML file.
   * Unknown top-level sections preserved by `mutator` remain intact on disk.
   */
  async updateTable<R>(
    mutator: (
      current: Record<string, unknown> | null,
    ) => TableUpdateOutcome<R> | Promise<TableUpdateOutcome<R>>,
  ): Promise<R> {
    const outcome = await this.withExclusiveLock(async () => {
      for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(this.path);
        const current = before.exists ? this.parseTable(before.text) : null;
        const { table, result, changed = true, deleteFile = false } = await mutator(current);

        if (!changed) {
          return { result, committed: false };
        }
        if (!isPlainRecord(table)) {
          throw new ConfigValidationError(`TOML root for ${this.path} must be an object table.`);
        }
        const nextText = deleteFile ? null : this.renderTable(table);
        if (await this.commitAtomically(before.hash, nextText)) {
          return { result, committed: true };
        }
      }
      throw new ConfigConflictError(this.path);
    });

    if (outcome.committed) {
      this.notify(null);
    }
    return outcome.result;
  }

  /**
   * Reads and mutates a single top-level section while preserving every other section
   * (including unknown sections owned by other plugins or newer versions).
   */
  async updateSection<T, R = T>(
    section: string,
    mutator: (
      current: T | undefined,
    ) => SectionUpdateOutcome<T, R> | Promise<SectionUpdateOutcome<T, R>>,
  ): Promise<R> {
    if (!section.trim()) {
      throw new ConfigValidationError("Config section name must be non-empty.");
    }
    const outcome = await this.withExclusiveLock(async () => {
      for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(this.path);
        const table: Record<string, unknown> = before.exists
          ? { ...this.parseTable(before.text) }
          : {};
        const prevSection = table[section] as T | undefined;
        const { value, result, changed = true } = await mutator(prevSection);

        if (!changed) {
          return { result, committed: false };
        }
        if (value === undefined) {
          delete table[section];
        } else {
          table[section] = value;
        }
        const nextText = this.renderTable(table);
        if (await this.commitAtomically(before.hash, nextText)) {
          return { result, committed: true };
        }
      }
      throw new ConfigConflictError(this.path);
    });

    if (outcome.committed) {
      this.notify(section);
    }
    return outcome.result;
  }
}

/** YAML canonical configuration file (`system_config.yaml`) with comment preservation. */
export class YamlConfigFile extends ConfigFile {
  /** Reads the YAML document while preserving comments; returns null when absent. */
  async readDocument(): Promise<Document | null> {
    const raw = await readRawIfExists(this.path);
    if (!raw.exists) return null;
    const doc = parseDocument(raw.text);
    if (doc.errors.length > 0) {
      throw new ConfigCorruptError(this.path, doc.errors[0]!.message);
    }
    return doc;
  }

  /**
   * Performs a serialized, OS-locked, CAS-verified comment-preserving update on a YAML file.
   * Fails closed on parse corruption unless `allowCorruptNoop` is explicitly set.
   */
  async updateDocument<R>(
    mutator: (doc: Document | null) => YamlUpdateOutcome<R> | Promise<YamlUpdateOutcome<R>>,
    opts?: { allowCorruptNoop?: boolean },
  ): Promise<R> {
    const outcome = await this.withExclusiveLock(async () => {
      for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(this.path);
        let doc: Document | null = null;
        if (before.exists) {
          const parsed = parseDocument(before.text);
          if (parsed.errors.length > 0) {
            if (opts?.allowCorruptNoop) {
              const noop = await mutator(null);
              return { result: noop.result, committed: false };
            }
            throw new ConfigCorruptError(this.path, parsed.errors[0]!.message);
          }
          doc = parsed;
        }

        const { result, changed = true } = await mutator(doc);
        if (!changed || doc === null) {
          return { result, committed: false };
        }
        const nextText = doc.toString();
        if (await this.commitAtomically(before.hash, nextText)) {
          return { result, committed: true };
        }
      }
      throw new ConfigConflictError(this.path);
    });

    if (outcome.committed) {
      this.notify(null);
    }
    return outcome.result;
  }
}

function lockDirFor(root: string): string {
  return path.join(path.resolve(root), ".locks");
}

/** Canonical `.project_config.toml` handle for `projectId` (mode `0600`). */
export function projectConfigFile(root: string, projectId: string): TomlConfigFile {
  assertValidSegment("projectId", projectId);
  return new TomlConfigFile(projectConfigPath(root, projectId), {
    format: "project",
    mode: 0o600,
    lockDir: lockDirFor(root),
  });
}

/** Canonical Agent `system_config.yaml` handle for `projectId`/`agentId`. */
export function agentConfigFile(root: string, projectId: string, agentId: string): YamlConfigFile {
  assertValidSegment("projectId", projectId);
  assertValidSegment("agentId", agentId);
  return new YamlConfigFile(systemConfigPath(root, projectId, agentId), {
    lockDir: lockDirFor(root),
  });
}

/** Canonical Agent `.vault.toml` handle for `projectId`/`agentId` (mode `0600`). */
export function agentVaultConfigFile(
  root: string,
  projectId: string,
  agentId: string,
): TomlConfigFile {
  assertValidSegment("projectId", projectId);
  assertValidSegment("agentId", agentId);
  return new TomlConfigFile(agentVaultPath(root, projectId, agentId), {
    format: "toml",
    mode: 0o600,
    lockDir: lockDirFor(root),
  });
}

/** Canonical organization `org_config.toml` handle for `projectId`/`orgId`. */
export function orgConfigFile(root: string, projectId: string, orgId: string): TomlConfigFile {
  assertValidSegment("projectId", projectId);
  assertValidSegment("orgId", orgId);
  return new TomlConfigFile(
    path.join(projectDir(root, projectId), "orgs", orgId, "org_config.toml"),
    {
      format: "toml",
      lockDir: lockDirFor(root),
    },
  );
}

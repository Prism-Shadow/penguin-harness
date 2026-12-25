/**
 * Concurrency-safe configuration file abstractions:
 * - {@link ConfigFile}: format-agnostic base class providing canonical path
 *   resolution, in-process FIFO serialization, OS-level cross-process exclusive
 *   file locking (`fs-native-extensions` `waitForLock` / `unlock`), same-directory
 *   atomic temp-file + rename, content-hash CAS retry against non-cooperating
 *   external editors, mode `0600` enforcement for secret-bearing files, and
 *   error-isolated post-commit watchers.
 * - {@link TomlConfigFile}: TOML config file preserving unknown sections, with
 *   stat-cached synchronous key reads and OS-locked atomic updates.
 * - {@link YamlConfigFile}: YAML config file preserving comments via
 *   `yaml.parseDocument`, with stat-cached synchronous key reads and OS-locked
 *   atomic updates.
 *
 * Cooperative writers (Core, CLI, Server) are serialized by the OS lock; non-cooperating
 * external editors are checked via content-hash CAS immediately before `rename`.
 */
import { createHash, randomBytes } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { isMap, parseDocument, type Document } from "yaml";
import { resolveWriteTarget } from "./atomic-write.js";

const require = createRequire(import.meta.url);
const NATIVE_LOCK_GLOBAL = Symbol.for("penguin.nativeLock");

interface NativeLockModule {
  waitForLock(fd: number): Promise<void>;
  unlock(fd: number): void;
}

let cachedLockModule: NativeLockModule | null | undefined;

/**
 * Loads `fs-native-extensions` once, falling back to the running host entry (`process.argv[1]`)
 * and its sibling `@prismshadow/penguin-core`/`penguin-server` dependency trees when executed
 * from a hot-pushed bundle outside `node_modules`. Returns `null` only on older pre-consolidation
 * hosts that do not ship the native addon, allowing `withOsLock` to degrade cleanly to an
 * exclusive `O_CREAT|O_EXCL` lockfile instead of failing every config write.
 */
function loadNativeLock(): NativeLockModule | null {
  if (cachedLockModule !== undefined) return cachedLockModule;
  const g = globalThis as Record<symbol, NativeLockModule | undefined>;
  if (g[NATIVE_LOCK_GLOBAL] !== undefined) {
    cachedLockModule = g[NATIVE_LOCK_GLOBAL];
    return cachedLockModule;
  }
  const loaders: Array<() => NativeLockModule> = [
    () => require("fs-native-extensions") as NativeLockModule,
  ];
  if (typeof process.argv[1] === "string" && process.argv[1].length > 0) {
    const resolvedEntry = path.resolve(process.argv[1]);
    const entryCandidates = [resolvedEntry];
    try {
      const realEntry = fsSync.realpathSync(resolvedEntry);
      if (realEntry !== resolvedEntry) entryCandidates.unshift(realEntry);
    } catch {
      // Keep unresolved entry path if realpath fails.
    }
    for (const candidate of entryCandidates) {
      loaders.push(() => createRequire(candidate)("fs-native-extensions") as NativeLockModule);
      // In pnpm isolated checkouts (`pnpm penguin server`), the native addon may sit under
      // the sibling workspace package's node_modules rather than the CLI entry's.
      const pkgDir = path.resolve(path.dirname(candidate), "..");
      for (const rel of [
        path.join("node_modules", "@prismshadow", "penguin-core", "package.json"),
        path.join("node_modules", "@prismshadow", "penguin-server", "package.json"),
      ]) {
        loaders.push(
          () => createRequire(path.join(pkgDir, rel))("fs-native-extensions") as NativeLockModule,
        );
      }
    }
  }
  for (const load of loaders) {
    try {
      const mod = load();
      cachedLockModule = mod;
      g[NATIVE_LOCK_GLOBAL] = mod;
      return mod;
    } catch {
      // Try next candidate.
    }
  }
  cachedLockModule = null;
  return null;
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

/** Thrown when a caller supplies an invalid scope, key, or config payload. */
export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigValidationError";
  }
}

/** Storage backend mountable onto a `Config` scope path. */
export interface ConfigBackend {
  get(key: string): unknown;
  update(key: string, value: unknown): Promise<void>;
  watch?(listener: (key: string | null) => void): () => void;
}

export interface ConfigFileOptions {
  /** POSIX file permission mode enforced on write (e.g. `0o600` for secret-bearing files). */
  mode?: number;
  /**
   * Dedicated directory for OS lockfiles (e.g. `<root>/.locks`) so lockfiles never
   * clutter domain directories. Falls back to `<canonicalTarget>.lock` when omitted.
   */
  lockDir?: string;
  /**
   * Whether writes follow a leaf symlink to update its target (default `true`, matching
   * Core project/agent files). Set `false` for files whose symlink should be replaced in place
   * rather than mutating the symlink target (e.g. organization files).
   */
  followSymlinks?: boolean;
  /**
   * Optional parser-context discriminator included in the shared stat snapshot cache
   * (e.g. trusted origin for route migration) so changing parser context invalidates cached reads.
   */
  cacheKey?: string;
}

export interface TomlConfigFileOptions extends ConfigFileOptions {
  /** Optional custom TOML parser (defaults to `smol-toml` `parse`). */
  parse?: (raw: string) => Record<string, unknown>;
  /** Optional custom TOML serializer (defaults to `smol-toml` `stringify`). */
  render?: (table: Record<string, unknown>) => string;
}

export interface TableUpdateOutcome<R> {
  table: Record<string, unknown>;
  result: R;
  changed?: boolean;
  /** When true, removes the file instead of writing an empty table (e.g. emptied vault). */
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
  /**
   * Optional full raw YAML text to commit instead of `doc.toString()`. Allows
   * creating a new file or resetting from a freshly serialized object under the
   * same OS lock and CAS verification.
   */
  raw?: string;
}

export interface RawUpdateOutcome<R> {
  /** New raw text to commit, or `null` to delete the file. */
  text: string | null;
  result: R;
  changed?: boolean;
}

export type ConfigFileWatcher = (event: { path: string; section: string | null }) => void;

interface WatcherEntry {
  canonicalKey: string;
  section: string | null;
  listener: ConfigFileWatcher;
}

interface StatSnapshot<T> {
  mtimeMs: number;
  size: number;
  ino: number;
  cacheKey: string;
  data: T;
}

interface GlobalCoordinatorState {
  queues: Map<string, Promise<unknown>>;
  watchers: Set<WatcherEntry>;
  snapshots: Map<string, StatSnapshot<unknown>>;
}

const GLOBAL_STATE_KEY = Symbol.for("penguin.setting.configFileState");
const MAX_CAS_RETRIES = 3;
const MAX_SYMLINK_HOPS = 40;
const WIN_RENAME_RETRIES = 6;

function globalState(): GlobalCoordinatorState {
  const g = globalThis as Record<symbol, GlobalCoordinatorState | undefined>;
  let state = g[GLOBAL_STATE_KEY];
  if (!state) {
    state = { queues: new Map(), watchers: new Set(), snapshots: new Map() };
    g[GLOBAL_STATE_KEY] = state;
  } else if (!state.snapshots) {
    state.snapshots = new Map();
  }
  return state;
}

/** Shared lock directory under a PenguinHarness data root (`<root>/.locks`). */
export function configLockDir(root: string): string {
  return path.join(canonicalAncestorsSync(path.resolve(root)), ".locks");
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Canonicalizes the deepest existing ancestor synchronously via `realpathSync`. */
function canonicalAncestorsSync(filePath: string): string {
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

/**
 * Resolves a stable barrier/lock key matching the actual write target:
 * - When `followSymlinks` is `true`, follows leaf symlinks (including dangling ones) and
 *   canonicalizes ancestors so symlink aliases share one queue and one OS lockfile.
 * - When `followSymlinks` is `false`, canonicalizes only the parent directory and keeps
 *   the leaf name so replacing a symlink locks the link path rather than its target.
 */
function canonicalFileKey(filePath: string, followSymlinks: boolean): string {
  const resolved = path.resolve(filePath);
  if (!followSymlinks) {
    return path.join(canonicalAncestorsSync(path.dirname(resolved)), path.basename(resolved));
  }
  let current = resolved;
  for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop++) {
    try {
      const link = fsSync.readlinkSync(current);
      current = path.resolve(path.dirname(current), link);
    } catch {
      break;
    }
  }
  return canonicalAncestorsSync(current);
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

async function renameWithWindowsRetry(src: string, dest: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(src, dest);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (
        process.platform === "win32" &&
        (code === "EPERM" || code === "EACCES") &&
        attempt < WIN_RENAME_RETRIES
      ) {
        await new Promise((r) => setTimeout(r, 15 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseKeySegments(key: string): string[] {
  const segments = key.split(".").filter((s) => s.length > 0);
  if (
    segments.length === 0 ||
    segments.some((s) => s === "__proto__" || s === "constructor" || s === "prototype")
  ) {
    throw new ConfigValidationError(`Invalid config key: ${key}`);
  }
  return segments;
}

function getNestedValue(root: Record<string, unknown> | null, key: string): unknown {
  if (root === null) return undefined;
  const segments = parseKeySegments(key);
  let cursor: unknown = root;
  for (const segment of segments) {
    if (!isPlainRecord(cursor) || !Object.hasOwn(cursor, segment)) return undefined;
    cursor = cursor[segment];
  }
  return cursor;
}

function setNestedValue(root: Record<string, unknown>, key: string, value: unknown): void {
  const segments = parseKeySegments(key);
  if (segments.length === 1) {
    const leaf = segments[0]!;
    if (value === undefined) delete root[leaf];
    else root[leaf] = value;
    return;
  }
  let cursor: Record<string, unknown> = root;
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i]!;
    const existing = cursor[seg];
    if (existing === undefined) {
      if (value === undefined) return;
      cursor[seg] = {};
    } else if (isPlainRecord(existing)) {
      cursor[seg] = { ...existing };
    } else {
      throw new ConfigValidationError(
        `Cannot traverse non-table segment "${seg}" while updating key "${key}".`,
      );
    }
    cursor = cursor[seg] as Record<string, unknown>;
  }
  const leaf = segments[segments.length - 1]!;
  if (value === undefined) delete cursor[leaf];
  else cursor[leaf] = value;
}

/**
 * Format-agnostic canonical configuration file with in-process FIFO serialization
 * and OS-level cross-process exclusive locking.
 */
export abstract class ConfigFile implements ConfigBackend {
  readonly path: string;
  protected readonly mode: number | undefined;
  protected readonly lockDir: string | undefined;
  protected readonly followSymlinks: boolean;
  protected readonly cacheKey: string;

  constructor(filePath: string, options: ConfigFileOptions = {}) {
    this.path = path.resolve(filePath);
    this.mode = options.mode;
    this.lockDir =
      options.lockDir !== undefined
        ? canonicalAncestorsSync(path.resolve(options.lockDir))
        : undefined;
    this.followSymlinks = options.followSymlinks ?? true;
    this.cacheKey = options.cacheKey ?? "";
  }

  abstract get(key: string): unknown;
  abstract update(key: string, value: unknown): Promise<void>;

  /** Reads the raw UTF-8 file contents, or `null` when the file does not exist. */
  async readRaw(): Promise<string | null> {
    const state = await readRawIfExists(this.path);
    return state.exists ? state.text : null;
  }

  /**
   * Performs a serialized, OS-locked, CAS-verified raw text read-modify-write.
   * Useful for domains with custom serializers (e.g. `org_config.toml`, `org_chart.yaml`)
   * that still require cross-process lock coordination and watcher notifications.
   */
  async updateRaw<R>(
    mutator: (current: string | null) => RawUpdateOutcome<R> | Promise<RawUpdateOutcome<R>>,
  ): Promise<R> {
    const outcome = await this.withExclusiveLock(async () => {
      for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(this.path);
        const { text, result, changed = true } = await mutator(before.exists ? before.text : null);
        if (!changed) {
          return { result, committed: false };
        }
        if (await this.commitAtomically(before.hash, text)) {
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

  /** Subscribes to committed writes on this file (and optional section). Returns unsubscribe. */
  watch(listener: (key: string | null) => void): () => void;
  watch(listener: ConfigFileWatcher, section: string | null): () => void;
  watch(
    listener: ConfigFileWatcher | ((key: string | null) => void),
    section?: string | null,
  ): () => void {
    const wrapped: ConfigFileWatcher =
      section === undefined
        ? (ev) => (listener as (key: string | null) => void)(ev.section)
        : (listener as ConfigFileWatcher);
    const entry: WatcherEntry = {
      canonicalKey: canonicalFileKey(this.path, this.followSymlinks),
      section: section ?? null,
      listener: wrapped,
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
    return `${canonicalKey}.lock`;
  }

  protected invalidateSnapshot(): void {
    globalState().snapshots.delete(canonicalFileKey(this.path, this.followSymlinks));
  }

  protected readCachedSync<T>(parse: (raw: string) => T): T | null {
    const key = canonicalFileKey(this.path, this.followSymlinks);
    let stat: fsSync.Stats;
    try {
      stat = fsSync.statSync(this.path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        globalState().snapshots.delete(key);
        return null;
      }
      throw err;
    }
    const cached = globalState().snapshots.get(key) as StatSnapshot<T> | undefined;
    if (
      cached &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size &&
      cached.ino === stat.ino &&
      cached.cacheKey === this.cacheKey
    ) {
      return cached.data;
    }
    const raw = fsSync.readFileSync(this.path, "utf8");
    const data = parse(raw);
    globalState().snapshots.set(key, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ino: stat.ino,
      cacheKey: this.cacheKey,
      data,
    });
    return data;
  }

  protected notify(section: string | null): void {
    const key = canonicalFileKey(this.path, this.followSymlinks);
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
    const key = canonicalFileKey(this.path, this.followSymlinks);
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
    // Load the native addon BEFORE opening the lockfile so a load failure never leaks an fd.
    const nativeLock = loadNativeLock();
    const lockPath = this.lockFilePath(canonicalKey);
    await fs.mkdir(path.dirname(lockPath), { recursive: true });
    if (nativeLock === null) {
      return this.withExclusiveLockfileFallback(`${lockPath}.excl`, work);
    }
    const { waitForLock, unlock } = nativeLock;
    const fh = await fs.open(lockPath, "a+", 0o600);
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

  /**
   * Atomic `O_CREAT|O_EXCL` fallback used only when a hot-pushed bundle runs on an older
   * host that does not ship `fs-native-extensions`.
   */
  private async withExclusiveLockfileFallback<T>(
    exclPath: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const deadline = Date.now() + 5_000;
    const staleMs = 30_000;
    let fh: fs.FileHandle | null = null;
    while (fh === null) {
      try {
        fh = await fs.open(exclPath, "wx", 0o600);
        await fh.writeFile(`${process.pid}\n`, "utf8").catch(() => undefined);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        try {
          const st = await fs.stat(exclPath);
          if (Date.now() - st.mtimeMs > staleMs) {
            await fs.rm(exclPath, { force: true });
            continue;
          }
        } catch {
          // Lockfile vanished between open and stat; retry immediately.
          continue;
        }
        if (Date.now() >= deadline) {
          throw new ConfigConflictError(this.path);
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    try {
      return await work();
    } finally {
      await fh.close().catch(() => undefined);
      await fs.rm(exclPath, { force: true }).catch(() => undefined);
    }
  }

  /**
   * Stages the replacement temp file in the resolved target directory FIRST, verifies the
   * target's content hash immediately before promotion (`rename`), and cleans up on mismatch.
   * Cooperative writers are serialized by the OS lock; non-cooperating external editors are
   * detected up to the atomic `rename` boundary.
   */
  protected async commitAtomically(
    expectedHash: string | null,
    nextText: string | null,
  ): Promise<boolean> {
    const target = this.followSymlinks ? await resolveWriteTarget(this.path) : this.path;
    if (nextText === null) {
      const verify = await readRawIfExists(target);
      if (verify.hash !== expectedHash) return false;
      await fs.rm(target, { force: true });
      this.invalidateSnapshot();
      return true;
    }
    const dir = path.dirname(target);
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(
      dir,
      `.${path.basename(target)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
    );
    let fh: fs.FileHandle | null = null;
    try {
      fh = await fs.open(tmp, "wx", this.mode ?? 0o666);
      await fh.writeFile(nextText, "utf8");
      await fh.sync();
      await fh.close();
      fh = null;
      if (this.mode !== undefined && process.platform !== "win32") {
        await fs.chmod(tmp, this.mode);
      }
      const verify = await readRawIfExists(target);
      if (verify.hash !== expectedHash) {
        await fs.unlink(tmp).catch(() => undefined);
        return false;
      }
      await renameWithWindowsRetry(tmp, target);
      this.invalidateSnapshot();
      return true;
    } catch (err) {
      if (fh !== null) await fh.close().catch(() => undefined);
      await fs.unlink(tmp).catch(() => undefined);
      throw err;
    }
  }
}

/** TOML configuration file preserving unknown sections and supporting dotted key access. */
export class TomlConfigFile extends ConfigFile {
  private readonly customParse: ((raw: string) => Record<string, unknown>) | undefined;
  private readonly customRender: ((table: Record<string, unknown>) => string) | undefined;

  constructor(filePath: string, options: TomlConfigFileOptions = {}) {
    super(filePath, options);
    this.customParse = options.parse;
    this.customRender = options.render;
  }

  private parseTable(raw: string): Record<string, unknown> {
    try {
      const parsed = this.customParse ? this.customParse(raw) : (parseToml(raw) as unknown);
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
    if (this.customRender) {
      return this.customRender(table);
    }
    const text = stringifyToml(table);
    return text.endsWith("\n") ? text : `${text}\n`;
  }

  /** Stat-cached synchronous table read (returns null when absent; throws on corruption). */
  readTableSync(): Record<string, unknown> | null {
    return this.readCachedSync((raw) => this.parseTable(raw));
  }

  /** Synchronously reads a top-level or dotted key from the TOML file. */
  get(key: string): unknown {
    return getNestedValue(this.readTableSync(), key);
  }

  /** OS-locked update of a top-level or dotted key while preserving all other sections. */
  async update(key: string, value: unknown): Promise<void> {
    const segments = parseKeySegments(key);
    const outcome = await this.withExclusiveLock(async () => {
      for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(this.path);
        const table: Record<string, unknown> = before.exists
          ? { ...this.parseTable(before.text) }
          : {};
        setNestedValue(table, key, value);
        const nextText = this.renderTable(table);
        if (await this.commitAtomically(before.hash, nextText)) {
          return true;
        }
      }
      throw new ConfigConflictError(this.path);
    });
    if (outcome) {
      this.notify(segments.join("."));
    }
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

/** YAML configuration file preserving comments and supporting dotted key access. */
export class YamlConfigFile extends ConfigFile {
  private parseYamlObject(raw: string): Record<string, unknown> {
    const doc = parseDocument(raw);
    if (doc.errors.length > 0) {
      throw new ConfigCorruptError(this.path, doc.errors[0]!.message);
    }
    const js = doc.toJS() as unknown;
    return isPlainRecord(js) ? js : {};
  }

  /** Synchronously reads a top-level or dotted key from the YAML file (stat-cached). */
  get(key: string): unknown {
    const root = this.readCachedSync((raw) => this.parseYamlObject(raw));
    return getNestedValue(root, key);
  }

  /** OS-locked, comment-preserving update of a top-level or dotted YAML key. */
  async update(key: string, value: unknown): Promise<void> {
    const segments = parseKeySegments(key);
    const outcome = await this.withExclusiveLock(async () => {
      for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(this.path);
        let doc: Document;
        if (before.exists) {
          const parsed = parseDocument(before.text);
          if (parsed.errors.length > 0) {
            throw new ConfigCorruptError(this.path, parsed.errors[0]!.message);
          }
          doc = parsed;
        } else {
          if (value === undefined) return false;
          doc = parseDocument("{}\n");
        }
        for (let i = 1; i < segments.length; i++) {
          const ancestor = segments.slice(0, i);
          const existing = doc.getIn(ancestor, true);
          if (existing !== undefined && !isMap(existing)) {
            throw new ConfigValidationError(
              `Cannot traverse non-map segment "${segments[i - 1]}" while updating key "${key}".`,
            );
          }
        }
        if (value === undefined) {
          doc.deleteIn(segments);
        } else {
          doc.setIn(segments, value);
        }
        if (await this.commitAtomically(before.hash, doc.toString())) {
          return true;
        }
      }
      throw new ConfigConflictError(this.path);
    });
    if (outcome) {
      this.notify(segments.join("."));
    }
  }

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

        const { result, changed = true, raw } = await mutator(doc);
        if (!changed) {
          return { result, committed: false };
        }
        const nextText = raw !== undefined ? raw : doc !== null ? doc.toString() : null;
        if (nextText === null) {
          return { result, committed: false };
        }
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

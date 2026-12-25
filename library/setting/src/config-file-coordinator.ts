/**
 * Centralized coordinator for canonical scoped configuration files.
 *
 * Instead of letting each plugin create its own config file or perform ad-hoc
 * `readFile` / `writeFile` mutations against shared files such as
 * `.project_config.toml` or `system_config.yaml`, callers read and mutate
 * through one coordinator per data root.
 *
 * Guarantees enforced centrally for every caller:
 * - One canonical file per scope (never per-plugin files).
 * - In-process per-file serialized read-modify-write queue keyed by canonicalized
 *   disk path (safe on case-insensitive filesystems and symlinked parent paths).
 * - Cross-process safety via same-directory atomic temp-file + rename and
 *   content-hash compare-and-swap (CAS) retry so concurrent CLI/server edits
 *   never silently clobber each other.
 * - Fail-closed on parse corruption (never silently overwrites a broken file).
 * - Preserves unknown sections (and YAML comments on `system_config.yaml`).
 * - Validates mutations before touching disk and enforces mode `0600` on
 *   secret-bearing files (`.project_config.toml`, `.vault.toml`).
 * - Post-commit watcher notifications with error isolation.
 */
import { createHash } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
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

export type ConfigFileScope =
  | { kind: "project"; projectId: string }
  | { kind: "agent"; projectId: string; agentId: string }
  | { kind: "agent-vault"; projectId: string; agentId: string }
  | { kind: "org"; projectId: string; orgId: string };

export class ConfigCorruptError extends Error {
  constructor(
    readonly filePath: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`Config file ${filePath} is invalid: ${message}`, options);
    this.name = "ConfigCorruptError";
  }
}

export class ConfigConflictError extends Error {
  constructor(readonly filePath: string) {
    super(`Config file ${filePath} was modified concurrently; write aborted after retries.`);
    this.name = "ConfigConflictError";
  }
}

export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigValidationError";
  }
}

export interface TableUpdateOutcome<R> {
  table: Record<string, unknown>;
  result: R;
  /** When false, nothing is written to disk and watchers are not notified. */
  changed?: boolean;
  /** When true, removes the canonical file (e.g. an emptied `.vault.toml`). */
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

export type ConfigFileWatcher = (event: { scope: ConfigFileScope; section: string | null }) => void;

const MAX_CAS_RETRIES = 3;

function assertValidSegment(name: string, value: string): void {
  if (typeof value !== "string" || !isValidId(value)) {
    throw new ConfigValidationError(`${name} must be a valid identifier.`);
  }
}

function scopeKeyOf(scope: ConfigFileScope): string {
  switch (scope.kind) {
    case "project":
      return `project:${scope.projectId}`;
    case "agent":
      return `agent:${scope.projectId}/${scope.agentId}`;
    case "agent-vault":
      return `agent-vault:${scope.projectId}/${scope.agentId}`;
    case "org":
      return `org:${scope.projectId}/${scope.orgId}`;
  }
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Resolves a stable barrier key by canonicalizing the deepest existing ancestor
 * with `fs.realpath`, preventing duplicate in-process queues across case aliases
 * or symlinked parent paths.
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

export class ConfigFileCoordinator {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly watchers = new Set<{
    scopeKey: string | null;
    section: string | null;
    listener: ConfigFileWatcher;
  }>();

  constructor(private readonly root: string) {}

  /** Resolves and validates the canonical on-disk path for `scope`. */
  resolvePath(scope: ConfigFileScope): string {
    switch (scope.kind) {
      case "project":
        assertValidSegment("projectId", scope.projectId);
        return projectConfigPath(this.root, scope.projectId);
      case "agent":
        assertValidSegment("projectId", scope.projectId);
        assertValidSegment("agentId", scope.agentId);
        return systemConfigPath(this.root, scope.projectId, scope.agentId);
      case "agent-vault":
        assertValidSegment("projectId", scope.projectId);
        assertValidSegment("agentId", scope.agentId);
        return agentVaultPath(this.root, scope.projectId, scope.agentId);
      case "org":
        assertValidSegment("projectId", scope.projectId);
        assertValidSegment("orgId", scope.orgId);
        return path.join(
          projectDir(this.root, scope.projectId),
          "orgs",
          scope.orgId,
          "org_config.toml",
        );
    }
  }

  private modeFor(scope: ConfigFileScope): number | undefined {
    return scope.kind === "project" || scope.kind === "agent-vault" ? 0o600 : undefined;
  }

  private parseTable(
    scope: ConfigFileScope,
    filePath: string,
    raw: string,
  ): Record<string, unknown> {
    try {
      const parsed =
        scope.kind === "project" ? parseProjectConfigToml(raw) : (parseToml(raw) as unknown);
      if (!isPlainRecord(parsed)) {
        throw new Error("root value must be a table");
      }
      return parsed;
    } catch (err) {
      throw new ConfigCorruptError(filePath, err instanceof Error ? err.message : String(err), {
        cause: err,
      });
    }
  }

  private renderTable(scope: ConfigFileScope, table: Record<string, unknown>): string {
    if (scope.kind === "project") {
      return renderProjectConfigToml(table);
    }
    const text = stringifyToml(table);
    return text.endsWith("\n") ? text : `${text}\n`;
  }

  /** Serializes all read-modify-write mutations targeting the same physical file. */
  private async serialize<T>(filePath: string, work: () => Promise<T>): Promise<T> {
    const key = canonicalFileKey(filePath);
    const prev = this.queues.get(key) ?? Promise.resolve();
    const run = prev.then(work, work);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(key, tail);
    try {
      return await run;
    } finally {
      if (this.queues.get(key) === tail) {
        this.queues.delete(key);
      }
    }
  }

  private notify(scope: ConfigFileScope, section: string | null): void {
    const key = scopeKeyOf(scope);
    for (const entry of [...this.watchers]) {
      if (entry.scopeKey !== null && entry.scopeKey !== key) continue;
      if (entry.section !== null && section !== null && entry.section !== section) continue;
      try {
        entry.listener({ scope, section });
      } catch {
        // Watcher errors are isolated so committed writes and other listeners stand.
      }
    }
  }

  /**
   * Subscribes to committed writes for a scope (or all scopes when `scope` is null)
   * and an optional section filter. Returns the unsubscribe callback.
   */
  watch(
    scope: ConfigFileScope | null,
    section: string | null,
    listener: ConfigFileWatcher,
  ): () => void {
    const entry = {
      scopeKey: scope === null ? null : scopeKeyOf(scope),
      section,
      listener,
    };
    this.watchers.add(entry);
    return () => {
      this.watchers.delete(entry);
    };
  }

  /**
   * Reads a TOML-backed canonical config file as a plain table.
   * Returns `null` when absent (no write side effect); throws {@link ConfigCorruptError} on syntax errors.
   */
  async readTable(
    scope: Exclude<ConfigFileScope, { kind: "agent" }>,
  ): Promise<Record<string, unknown> | null> {
    const filePath = this.resolvePath(scope);
    const snap = await readRawIfExists(filePath);
    if (!snap.exists) return null;
    return this.parseTable(scope, filePath, snap.text);
  }

  /** Reads a single top-level section from a TOML-backed canonical config file. */
  async readSection<T = unknown>(
    scope: Exclude<ConfigFileScope, { kind: "agent" }>,
    section: string,
    opts?: { defaultValue?: T; validate?: (raw: unknown) => T },
  ): Promise<T | null> {
    const table = await this.readTable(scope);
    const raw = table?.[section];
    if (raw === undefined) {
      return opts?.defaultValue !== undefined ? opts.defaultValue : null;
    }
    return opts?.validate ? opts.validate(raw) : (raw as T);
  }

  /**
   * Serialized, CAS-protected read-modify-write over a whole TOML-backed canonical file.
   * Preserves unknown sections and validates before touching disk.
   */
  async updateTable<R>(
    scope: Exclude<ConfigFileScope, { kind: "agent" }>,
    mutator: (
      table: Record<string, unknown> | null,
    ) => TableUpdateOutcome<R> | Promise<TableUpdateOutcome<R>>,
    opts?: { createIfMissing?: boolean; section?: string | null },
  ): Promise<R> {
    const filePath = this.resolvePath(scope);
    return this.serialize(filePath, async () => {
      for (let attempt = 0; attempt <= MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(filePath);
        if (!before.exists && opts?.createIfMissing === false) {
          const outcome = await mutator(null);
          return outcome.result;
        }
        const current = before.exists ? this.parseTable(scope, filePath, before.text) : null;
        const outcome = await mutator(current);
        if (outcome.changed === false) {
          return outcome.result;
        }
        const rendered = outcome.deleteFile ? null : this.renderTable(scope, outcome.table);
        // Re-check fingerprint immediately before atomic swap to catch concurrent external edits.
        const check = await readRawIfExists(filePath);
        if (check.hash !== before.hash) {
          if (attempt < MAX_CAS_RETRIES) continue;
          throw new ConfigConflictError(filePath);
        }
        if (rendered === null) {
          await fs.rm(filePath, { force: true });
        } else {
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await atomicWriteFile(filePath, rendered, {
            mode: this.modeFor(scope),
            followSymlinks: true,
          });
        }
        this.notify(scope, opts?.section ?? null);
        return outcome.result;
      }
      throw new ConfigConflictError(filePath);
    });
  }

  /**
   * Serialized, CAS-protected read-modify-write scoped to a single top-level section.
   * Untouched sections in the canonical file are preserved verbatim.
   */
  async updateSection<T, R = T>(
    scope: Exclude<ConfigFileScope, { kind: "agent" }>,
    section: string,
    mutator: (
      current: T | undefined,
    ) => SectionUpdateOutcome<T, R> | Promise<SectionUpdateOutcome<T, R>>,
    opts?: { createIfMissing?: boolean; validate?: (next: T) => T },
  ): Promise<R> {
    return this.updateTable(
      scope,
      async (table) => {
        const nextTable: Record<string, unknown> = table ? { ...table } : {};
        const current = nextTable[section] as T | undefined;
        const outcome = await mutator(current);
        if (outcome.changed === false) {
          return { table: nextTable, result: outcome.result, changed: false };
        }
        if (outcome.value === undefined) {
          delete nextTable[section];
        } else {
          nextTable[section] = opts?.validate ? opts.validate(outcome.value) : outcome.value;
        }
        return { table: nextTable, result: outcome.result, changed: true };
      },
      { createIfMissing: opts?.createIfMissing, section },
    );
  }

  /**
   * Reads an Agent `system_config.yaml` as a comment-preserving YAML `Document`.
   * Returns `null` when absent; throws {@link ConfigCorruptError} on YAML syntax errors.
   */
  async readYamlDocument(
    scope: Extract<ConfigFileScope, { kind: "agent" }>,
  ): Promise<Document | null> {
    const filePath = this.resolvePath(scope);
    const snap = await readRawIfExists(filePath);
    if (!snap.exists) return null;
    const doc = parseDocument(snap.text);
    if (doc.errors.length > 0) {
      throw new ConfigCorruptError(filePath, doc.errors[0]!.message);
    }
    return doc;
  }

  /**
   * Serialized, CAS-protected read-modify-write over an Agent `system_config.yaml`
   * preserving comments and untouched sections via `yaml`'s document AST.
   */
  async updateYamlDocument<R>(
    scope: Extract<ConfigFileScope, { kind: "agent" }>,
    mutator: (doc: Document | null) => YamlUpdateOutcome<R> | Promise<YamlUpdateOutcome<R>>,
    opts?: { allowCorruptNoop?: boolean },
  ): Promise<R> {
    const filePath = this.resolvePath(scope);
    return this.serialize(filePath, async () => {
      for (let attempt = 0; attempt <= MAX_CAS_RETRIES; attempt++) {
        const before = await readRawIfExists(filePath);
        let doc: Document | null = null;
        if (before.exists) {
          doc = parseDocument(before.text);
          if (doc.errors.length > 0) {
            if (opts?.allowCorruptNoop) {
              const outcome = await mutator(null);
              return outcome.result;
            }
            throw new ConfigCorruptError(filePath, doc.errors[0]!.message);
          }
        }
        const outcome = await mutator(doc);
        if (outcome.changed === false || doc === null) {
          return outcome.result;
        }
        const rendered = doc.toString();
        const check = await readRawIfExists(filePath);
        if (check.hash !== before.hash) {
          if (attempt < MAX_CAS_RETRIES) continue;
          throw new ConfigConflictError(filePath);
        }
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await atomicWriteFile(filePath, rendered, { followSymlinks: true });
        this.notify(scope, null);
        return outcome.result;
      }
      throw new ConfigConflictError(filePath);
    });
  }
}

const COORDINATORS_GLOBAL = Symbol.for("penguin.config.fileCoordinators");

/**
 * Returns the shared {@link ConfigFileCoordinator} for `root` in this process so
 * boot-time writers (before the module tree exists) and `ConfigService` inside
 * the tree share one per-file serialization queue.
 */
export function sharedConfigFileCoordinator(root: string): ConfigFileCoordinator {
  const key = path.resolve(root);
  const g = globalThis as Record<symbol, Map<string, ConfigFileCoordinator> | undefined>;
  let map = g[COORDINATORS_GLOBAL];
  if (!map) {
    map = new Map();
    g[COORDINATORS_GLOBAL] = map;
  }
  let coord = map.get(key);
  if (!coord) {
    coord = new ConfigFileCoordinator(key);
    map.set(key, coord);
  }
  return coord;
}

/**
 * Per-Project `[plugins]` table parsing, merging, and TOML serialization.
 *
 * Kept free of model/provider/command-policy config machinery and TOML parser imports so the
 * plugin host and loader can read `[plugins]` tables without pulling the full SDK state barrel.
 */
import { NPM_PACKAGE_NAME } from "../plugin/package-json.js";
import { isValidFeatureIdent } from "../plugin/feature-ident.js";

/** A TOML table: a plain object, not an array (smol-toml's dates are objects too, but never tables here). */
function isTable(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)
  );
}

/** What a Project asks of one plugin. `version` absent (or `"*"` in the file) means whatever the deployment ships. */
export interface PluginRequirement {
  version?: string;
  /** User-selected non-built-in additive/config features (PRFC-0027). */
  features?: string[];
}

/** A plugin table: package name → what is asked of it, in the file's order. */
export type PluginTable = Record<string, PluginRequirement>;

/**
 * The whole `[plugins]` key: the table every machine runs, and each machine's own table.
 *
 *   [plugins]
 *   "@scope/everywhere" = "*"
 *
 *   [plugins.Xk3v9Qa_bT2mLp0z]
 *   "@scope/only-there" = "*"
 *   "@scope/everywhere" = "1.2.3"   # this machine's entry wins over the shared one
 *
 * A machine table is keyed by the machine's OWN id — the 16 characters its server mints on
 * first boot — never by an ssh alias, which a rename or a repointed host would silently move.
 * What a machine runs is `effectivePluginTable(tables, itsId)`: the shared table, plus its own
 * table, its own entry winning for a name both carry. A plugin listed only in a machine table
 * runs, and is installed, on that machine alone.
 */
export interface PluginTables {
  all: PluginTable;
  machines: Record<string, PluginTable>;
}

/** A machine's own id: 12 random bytes as base64url (the machines repo mints it). */
export const PLUGIN_MACHINE_ID = /^[A-Za-z0-9_-]{16}$/;

/**
 * Whether an outer `[plugins]` member is a per-machine `[plugins.<machineId>]` sub-table rather
 * than a shared plugin requirement:
 * - A non-npm 16-char machine id (e.g. containing uppercase letters or starting with `_`) is
 *   always a machine sub-table.
 * - For an all-lowercase 16-char key, a table carrying a string `version` or an array `features`
 *   is a shared requirement (preserving base compatibility including any ignored legacy fields);
 *   everything else (including machine tables whose `version`/`features` plugins are written in
 *   object form by `pluginTablesToToml`) is a machine sub-table.
 */
export function isMachineTable(key: string, value: unknown): boolean {
  if (!PLUGIN_MACHINE_ID.test(key) || !isTable(value)) {
    return false;
  }
  if (!NPM_PACKAGE_NAME.test(key)) return true;
  if (Object.hasOwn(value, "version") && typeof value.version === "string") return false;
  if (
    Object.hasOwn(value, "features") &&
    Array.isArray(value.features) &&
    Object.keys(value).every((k) => k === "version" || k === "features")
  ) {
    return false;
  }
  return true;
}

function parsePluginTableInner(
  value: unknown,
  skipMachineTables: boolean,
): PluginTable | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: PluginTable = {};
  for (const [rawName, spec] of Object.entries(value as Record<string, unknown>)) {
    const name = rawName.trim();
    if (name === "" || (skipMachineTables && isMachineTable(name, spec))) continue;
    if (typeof spec === "string") {
      const version = spec.trim();
      out[name] = version === "" || version === "*" ? {} : { version };
      continue;
    }
    if (!isTable(spec)) continue;
    const raw = spec as { version?: unknown; features?: unknown };
    const version = raw.version;
    if (version !== undefined && typeof version !== "string") continue;
    let features: string[] | undefined;
    if (Array.isArray(raw.features)) {
      const cleaned = [
        ...new Set(
          raw.features
            .filter((f): f is string => typeof f === "string")
            .map((f) => f.trim())
            .filter((f) => isValidFeatureIdent(f)),
        ),
      ];
      if (cleaned.length > 0) features = cleaned;
    }
    const req: PluginRequirement = {};
    if (version !== undefined && version.trim() !== "" && version.trim() !== "*") {
      req.version = version.trim();
    }
    if (features !== undefined) req.features = features;
    out[name] = req;
  }
  return out;
}

/**
 * Leniently parses one plugin table. An entry's value is a version requirement string
 * (`"*"` for any) or a table with an optional `version` and optional `features`; an entry of any
 * other shape is dropped rather than failing the load.
 */
export function parsePluginTable(value: unknown): PluginTable | undefined {
  return parsePluginTableInner(value, true);
}

/** Parses the whole `[plugins]` key, the shared table and every machine's; undefined when it is not a table. */
export function parsePluginTables(value: unknown): PluginTables | undefined {
  const all = parsePluginTableInner(value, true);
  if (all === undefined) return undefined;
  const machines: Record<string, PluginTable> = {};
  for (const [rawKey, spec] of Object.entries(value as Record<string, unknown>)) {
    if (isMachineTable(rawKey, spec)) {
      machines[rawKey] = parsePluginTableInner(spec, false) ?? {};
    }
  }
  return { all, machines };
}

/**
 * What one machine runs: the shared table, then that machine's own entries — its requirement
 * replacing the shared one for a name both list. `machineId` null means a machine whose id is
 * not known (a machine no server has started on yet): the shared table alone.
 */
export function effectivePluginTable(tables: PluginTables, machineId: string | null): PluginTable {
  const own = machineId === null ? undefined : tables.machines[machineId];
  return own === undefined ? { ...tables.all } : { ...tables.all, ...own };
}

function serializePluginTable(
  table: PluginTable,
  inMachineTable: boolean,
): Record<string, string | { version?: string; features?: string[] }> {
  return Object.fromEntries(
    Object.entries(table).map(([name, req]) => {
      if (req.features && req.features.length > 0) {
        return [name, { version: req.version ?? "*", features: req.features }];
      }
      // Inside a machine table, package names that match requirement fields (`version` /
      // `features`) are written in table form so `isMachineTable` never mistakes the
      // machine sub-table for a shared requirement on a package named after the machine id.
      if (inMachineTable && (name === "version" || name === "features")) {
        return [name, { version: req.version ?? "*" }];
      }
      return [name, req.version ?? "*"];
    }),
  );
}

/** A plugin table as it is written: the string form wherever only a version is asked. */
export function pluginTableToToml(
  table: PluginTable,
): Record<string, string | { version?: string; features?: string[] }> {
  return serializePluginTable(table, false);
}

/**
 * The whole `[plugins]` key as it is written: the shared entries, then one sub-table per
 * machine. A machine table left empty is dropped — "this machine adds nothing" is what its
 * absence already says.
 */
export function pluginTablesToToml(tables: PluginTables): Record<string, unknown> {
  const out: Record<string, unknown> = serializePluginTable(tables.all, false);
  for (const [machineId, table] of Object.entries(tables.machines)) {
    if (Object.keys(table).length === 0) continue;
    if (Object.hasOwn(out, machineId)) {
      throw new Error(
        `[plugins] key collision: machine table '${machineId}' conflicts with shared plugin '${machineId}'`,
      );
    }
    out[machineId] = serializePluginTable(table, true);
  }
  return out;
}

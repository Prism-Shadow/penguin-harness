/**
 * Where the data root keeps secrets: the one table the backup takes them out by (PRFC-0049). A
 * secret is a value the API masks or never returns at all (05 «Vault»'s masking rule). Each one is
 * removed from the copy under `data/` — the file left out, the field deleted, the column emptied —
 * and kept only in `secrets.enc`, encrypted under the user's passphrase, or not at all.
 *
 * **A new place that stores a secret must be added here**, or the backup carries it in plain text
 * to wherever the user keeps backups. Each masking rule points back to this file.
 *
 * Hashed values are not secrets and stay in web.db as they are: account passwords (scrypt), Agent
 * API keys (SHA-256), browser extension pairing tokens (SHA-256).
 *
 * Traces are not searched: what a model or a user wrote into a conversation is the user's own copy,
 * as the backup is (unlike an Agent zip, which goes to someone else).
 */
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { DbSecretRecord } from "@prismshadow/penguin-core/backup";

/** A whole file that is a secret. */
export const VAULT_FILE = ".vault.toml";
/** Under the data root: `machines/ssh-passwords/<alias as hex>`, one password per file. */
export const SSH_PASSWORDS_DIR = ["machines", "ssh-passwords"] as const;

/**
 * The key of every secret string in `.project_config.toml`: a model group's
 * `[providers.<id>].api_key` and a model row's own `api_key` (an OAuth sign-in writes its token
 * there too). Matched at any depth, so a new table that stores a key under this name is covered.
 */
export const PROJECT_CONFIG_SECRET_KEY = "api_key";

/** The secret strings inside a JSON column of web.db, by table. */
interface JsonColumnSecret {
  table: string;
  column: string;
  key: readonly string[];
  fields: readonly string[];
  /** How the place reads in the list of secrets to type in again. */
  describe(row: Record<string, unknown>, field: string): string;
}

interface ColumnSecret {
  table: string;
  column: string;
  key: readonly string[];
  describe(row: Record<string, unknown>): string;
}

/** Messaging bots' credentials (library/messaging's channel specs: each channel's stored secret). */
const JSON_SECRETS: readonly JsonColumnSecret[] = [
  {
    table: "messaging_bindings",
    column: "config_json",
    key: ["session_id", "channel"],
    fields: ["appSecret", "botToken"],
    describe: (row, field) =>
      `messaging bot (${String(row.channel)}) of conversation ${String(row.session_id)}: ${field}`,
  },
  {
    // WeChat's per-chat context token, a handle that sends as the bot.
    table: "messaging_conversations",
    column: "state_json",
    key: ["channel", "account_id", "chat_id"],
    fields: ["contextToken"],
    describe: (row) =>
      `messaging bot (${String(row.channel)}) chat ${String(row.chat_id)}: context`,
  },
];

/** Whole columns that are secrets. */
const COLUMN_SECRETS: readonly ColumnSecret[] = [
  {
    // A model group's OAuth refresh token: never returned to any page.
    table: "model_provider_auth_tokens",
    column: "refresh_token",
    key: ["project_id", "provider"],
    describe: (row) =>
      `model sign-in (${String(row.provider)}) of Project ${String(row.project_id)}: refresh token`,
  },
];

/**
 * A plugin's settings fields declared `secret` (library/plugin's config.ts masks them), by settings
 * group. The server half answers from the host's configuration store; `penguin backup` reads the
 * declarations of the plugins installed in the data root (pluginSecretFieldsFromPrefix).
 */
export type PluginSecretFields = (group: string) => readonly string[];

function hasTable(db: DatabaseSync, table: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    undefined
  );
}

function keyOf(
  row: Record<string, unknown>,
  columns: readonly string[],
): Record<string, string | number> {
  const key: Record<string, string | number> = {};
  for (const c of columns) key[c] = row[c] as string | number;
  return key;
}

/** What the database step found: the values taken out, and where they were. */
export interface DbSecrets {
  records: DbSecretRecord[];
  places: string[];
}

/**
 * Takes every secret out of the snapshot `db` (a copy the backup owns): each value is recorded
 * and its place emptied — a JSON field deleted, a column set to `''`. With `look`, only finds them
 * (a read-only connection to the live database, for the manifest written before the copy).
 */
export function takeDbSecrets(
  db: DatabaseSync,
  pluginSecretFields: PluginSecretFields,
  look = false,
): DbSecrets {
  const updater = (sql: string) => {
    if (look) return { run: (..._: unknown[]) => undefined };
    const statement = db.prepare(sql);
    return { run: (...args: Array<string | number>) => statement.run(...args) };
  };
  const records: DbSecretRecord[] = [];
  const places: string[] = [];
  for (const s of JSON_SECRETS) {
    if (!hasTable(db, s.table)) continue;
    const rows = db.prepare(`SELECT rowid AS _rowid, * FROM ${s.table}`).all() as Record<
      string,
      unknown
    >[];
    const update = updater(`UPDATE ${s.table} SET ${s.column} = ? WHERE rowid = ?`);
    for (const row of rows) {
      const raw = row[s.column];
      if (typeof raw !== "string") continue;
      let doc: Record<string, unknown>;
      try {
        doc = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (doc === null || typeof doc !== "object" || Array.isArray(doc)) continue;
      let changed = false;
      for (const field of s.fields) {
        const value = doc[field];
        if (typeof value !== "string" || value === "") continue;
        records.push({
          kind: "db",
          table: s.table,
          key: keyOf(row, s.key),
          column: s.column,
          field,
          value,
        });
        places.push(s.describe(row, field));
        delete doc[field];
        changed = true;
      }
      if (changed) update.run(JSON.stringify(doc), row._rowid as number);
    }
  }
  for (const s of COLUMN_SECRETS) {
    if (!hasTable(db, s.table)) continue;
    const rows = db.prepare(`SELECT rowid AS _rowid, * FROM ${s.table}`).all() as Record<
      string,
      unknown
    >[];
    const update = updater(`UPDATE ${s.table} SET ${s.column} = '' WHERE rowid = ?`);
    for (const row of rows) {
      const value = row[s.column];
      if (typeof value !== "string" || value === "") continue;
      records.push({ kind: "db", table: s.table, key: keyOf(row, s.key), column: s.column, value });
      places.push(s.describe(row));
      update.run(row._rowid as number);
    }
  }
  if (hasTable(db, "server_settings")) {
    const rows = db
      .prepare("SELECT key, value FROM server_settings WHERE key LIKE 'plugin-config:%'")
      .all() as { key: string; value: string }[];
    const update = updater("UPDATE server_settings SET value = ? WHERE key = ?");
    for (const row of rows) {
      const group = row.key.slice("plugin-config:".length);
      const fields = pluginSecretFields(group);
      if (fields.length === 0) continue;
      let doc: Record<string, unknown>;
      try {
        doc = JSON.parse(row.value) as Record<string, unknown>;
      } catch {
        continue;
      }
      let changed = false;
      for (const field of fields) {
        const value = doc[field];
        if (typeof value !== "string" || value === "") continue;
        records.push({
          kind: "db",
          table: "server_settings",
          key: { key: row.key },
          column: "value",
          field,
          value,
        });
        places.push(`plugin settings ${group}: ${field}`);
        delete doc[field];
        changed = true;
      }
      if (changed) update.run(JSON.stringify(doc), row.key);
    }
  }
  return { records, places };
}

/** The settings groups' secret fields as the installed plugins' generated manifests declare them. */
function declaredSecretFields(manifest: unknown, into: Map<string, string[]>): void {
  const modules = (
    manifest as { modules?: Record<string, { contributes?: Record<string, unknown> }> }
  )?.modules;
  if (modules === undefined || modules === null || typeof modules !== "object") return;
  for (const m of Object.values(modules)) {
    const groups = m?.contributes?.["PluginConfigProvider.groups"];
    if (!Array.isArray(groups)) continue;
    for (const g of groups as Array<{
      id?: unknown;
      properties?: Record<string, { type?: unknown }>;
    }>) {
      if (typeof g?.id !== "string" || g.properties === undefined) continue;
      const secret = Object.entries(g.properties)
        .filter(([, f]) => f?.type === "secret")
        .map(([name]) => name);
      if (secret.length > 0) into.set(g.id, [...(into.get(g.id) ?? []), ...secret]);
    }
  }
}

/**
 * The secret settings fields of the plugins installed in the prefix at `prefix`: each package's
 * `ifaces.json` (its declarations, written by its build). The plugins the app ships declare none
 * today; the server half asks the host, which knows every loaded plugin's.
 */
export function pluginSecretFieldsFromPrefix(prefix: string): PluginSecretFields {
  const fields = new Map<string, string[]>();
  const modules = path.join(prefix, "node_modules");
  const packages: string[] = [];
  try {
    for (const entry of fs.readdirSync(modules, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("@")) {
        for (const sub of fs.readdirSync(path.join(modules, entry.name))) {
          packages.push(path.join(modules, entry.name, sub));
        }
      } else if (!entry.name.startsWith(".")) {
        packages.push(path.join(modules, entry.name));
      }
    }
  } catch {
    // No plugins installed.
  }
  for (const dir of packages) {
    try {
      declaredSecretFields(
        JSON.parse(fs.readFileSync(path.join(dir, "ifaces.json"), "utf8")),
        fields,
      );
    } catch {
      // A package without a manifest declares nothing.
    }
  }
  return (group) => fields.get(group) ?? [];
}

/**
 * Step 4: putting the secrets back. With the passphrase, `secrets.enc` is opened and each value
 * goes back where the backup took it from: a whole file (an Agent's `.vault.toml`, an SSH
 * password) written 0600, a string in a TOML file (a model API key in `.project_config.toml`) set
 * at its key, and a web.db value handed to the database step (paths.ts) with the store. Without
 * it — the user chose to skip them, or the backup carries none — the staged files stay without
 * their secrets, and the report lists what to type in again.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import { openSecrets, BackupSecretsError } from "../../format/secrets.js";
import type { DbSecretRecord, SecretRecord } from "../../format/secrets.js";
import { RestoreError } from "../error.js";
import { entrySegments } from "../names.js";

/** Opens `bytes` with `passphrase`, as a restore error a person reads. */
export async function openBackupSecrets(
  bytes: Uint8Array,
  passphrase: string,
): Promise<SecretRecord[]> {
  try {
    return (await openSecrets(bytes, passphrase)).records;
  } catch (err) {
    if (err instanceof BackupSecretsError && err.code === "wrong_passphrase") {
      throw new RestoreError(
        "wrong_passphrase",
        "The passphrase does not open this backup's secrets. Nothing of the data root was " +
          "changed: try again with the passphrase set when the backup was made, or skip the " +
          "secrets and type them in again after the restore.",
      );
    }
    throw new RestoreError(
      "damaged",
      `The backup's secrets cannot be read (${(err as Error).message}). Restore again and skip ` +
        `the secrets: everything else is intact.`,
    );
  }
}

type TomlDoc = Record<string, unknown>;

function setAt(doc: TomlDoc, key: ReadonlyArray<string | number>, value: string): boolean {
  let at: unknown = doc;
  for (const k of key.slice(0, -1)) {
    if (at === null || typeof at !== "object") return false;
    at = (at as Record<string | number, unknown>)[k];
  }
  if (at === null || typeof at !== "object") return false;
  (at as Record<string | number, unknown>)[key[key.length - 1]!] = value;
  return true;
}

/**
 * Writes the file and TOML records into the staged root; answers the web.db ones for the database
 * step. A record whose place is gone (a file the backup no longer holds) is passed over.
 */
export async function fillFileSecrets(
  staging: string,
  records: readonly SecretRecord[],
): Promise<DbSecretRecord[]> {
  const db: DbSecretRecord[] = [];
  const toml = new Map<string, Extract<SecretRecord, { kind: "toml" }>[]>();
  for (const record of records) {
    if (record.kind === "db") {
      db.push(record);
    } else if (record.kind === "file") {
      const file = path.join(staging, ...entrySegments(record.path));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, Buffer.from(record.value, "base64"), {
        mode: record.mode ?? 0o600,
      });
      await fs.chmod(file, record.mode ?? 0o600).catch(() => {});
    } else if (record.kind === "toml") {
      const list = toml.get(record.path) ?? [];
      list.push(record);
      toml.set(record.path, list);
    }
  }
  for (const [rel, list] of toml) {
    const file = path.join(staging, ...entrySegments(rel));
    let text: string;
    let mode: number;
    try {
      [text, mode] = await Promise.all([
        fs.readFile(file, "utf8"),
        fs.stat(file).then((s) => s.mode & 0o777),
      ]);
    } catch {
      continue;
    }
    const doc = parseToml(text) as TomlDoc;
    let changed = false;
    for (const record of list) changed = setAt(doc, record.key, record.value) || changed;
    if (!changed) continue;
    await fs.writeFile(file, stringifyToml(doc), { mode });
  }
  return db;
}

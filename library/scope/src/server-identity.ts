/**
 * Exposes the server's physical 48-bit Base58 serverId owned authoritatively by
 * `<root>/server-id` (BASE-01), with `scope_server_identity` in `web.db` recording the
 * last observed identity for recovery detection.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import type { DataRoot } from "./data-root.js";
import { encodeServerId, generateServerId, isValidServerIdText } from "./server-id.js";

export function serverIdPath(root: string): string {
  return path.join(root, "server-id");
}

type FileIdentityState =
  | { readonly kind: "missing" }
  | { readonly kind: "valid"; readonly serverId: string }
  | { readonly kind: "malformed" }
  | { readonly kind: "unreadable"; readonly error: unknown };

function readServerIdFile(filePath: string): FileIdentityState {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "missing" };
    }
    return { kind: "unreadable", error: err };
  }
  const id = raw.trim();
  return isValidServerIdText(id) ? { kind: "valid", serverId: id } : { kind: "malformed" };
}

/**
 * Atomically creates `<root>/server-id` ONLY if it does not yet exist.
 * Returns `true` when this call created the file, or `false` if a concurrent process
 * created it first (`EEXIST`).
 */
function createServerIdFileExclusive(root: string, id: string): boolean {
  fs.mkdirSync(root, { recursive: true });
  const target = serverIdPath(root);
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmp, `${id}\n`, "utf8");
    try {
      fs.linkSync(tmp, target);
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EEXIST") return false;
      if (code === "EXDEV" || code === "EPERM" || code === "ENOSYS") {
        fs.writeFileSync(target, `${id}\n`, { encoding: "utf8", flag: "wx" });
        return true;
      }
      throw err;
    }
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // Best-effort temp cleanup.
    }
  }
}

function readDbMarker(db: Db): { serverId: string | null; raw: unknown } {
  const row = db
    .prepare("SELECT server_id FROM scope_server_identity WHERE singleton = 1")
    .get() as { server_id: unknown } | undefined;
  if (row === undefined) return { serverId: null, raw: undefined };
  const valid =
    typeof row.server_id === "string" && isValidServerIdText(row.server_id) ? row.server_id : null;
  return { serverId: valid, raw: row.server_id };
}

function hasExistingScopeData(db: Db): boolean {
  return db.prepare("SELECT 1 FROM scope_inodes WHERE uid != 'root' LIMIT 1").get() !== undefined;
}

function recordDbMarker(db: Db, serverId: string): void {
  db.prepare(
    `INSERT INTO scope_server_identity (singleton, server_id, created_at)
     VALUES (1, ?, ?)
     ON CONFLICT(singleton) DO UPDATE SET server_id = excluded.server_id`,
  ).run(serverId, new Date().toISOString());
}

function resolveServerIdentity(db: Db, root: string): string {
  const filePath = serverIdPath(root);
  const file = readServerIdFile(filePath);

  if (file.kind === "malformed") {
    throw new Error(
      `ServerIdentityModule: malformed server-id file at ${filePath} (refusing to overwrite or mint a replacement)`,
    );
  }
  if (file.kind === "unreadable") {
    const detail = file.error instanceof Error ? file.error.message : String(file.error);
    throw new Error(`ServerIdentityModule: unreadable server-id file at ${filePath}: ${detail}`, {
      cause: file.error,
    });
  }

  const marker = readDbMarker(db);

  // BASE-01: `<root>/server-id` owns the physical root identity. A restored or copied web.db
  // never transfers or overrides the destination root's physical identity.
  if (file.kind === "valid") {
    if (marker.raw !== undefined && marker.serverId !== file.serverId) {
      console.warn(
        `[scope] keeping physical root server-id ${file.serverId} from ${filePath}; updating web.db marker (was ${String(marker.raw)})`,
      );
      recordDbMarker(db, file.serverId);
    } else if (marker.raw === undefined) {
      recordDbMarker(db, file.serverId);
    }
    return file.serverId;
  }

  // `<root>/server-id` is missing (ENOENT). Distinguish fresh root initialization from recovery:
  // never silently mint a replacement identity on an already-initialized root.
  if (marker.raw !== undefined || hasExistingScopeData(db)) {
    const evidence =
      marker.raw !== undefined
        ? `web.db records prior server_id=${String(marker.raw)}`
        : "web.db already contains scope_inodes";
    throw new Error(
      `ServerIdentityModule: missing server-id file at ${filePath} on an already-initialized root (${evidence}); restore ${filePath} rather than minting a replacement`,
    );
  }

  const minted = encodeServerId(generateServerId());
  if (!createServerIdFileExclusive(root, minted)) {
    // Another process created `<root>/server-id` concurrently; re-validate the winning file.
    return resolveServerIdentity(db, root);
  }
  recordDbMarker(db, minted);
  return minted;
}

@Interface()
export abstract class ServerIdentity {
  abstract readonly serverId: string;
}

/**
 * Provides {@link ServerIdentity} backed authoritatively by `<dataRoot.root>/server-id`
 * and recorded in `scope_server_identity` on the shared {@link Db}.
 */
@Module()
export class ServerIdentityModule {
  @Use() private readonly db!: Db;
  @Use() private readonly dataRoot!: DataRoot;
  @Provide() identity!: ServerIdentity;

  setup() {
    this.identity = { serverId: resolveServerIdentity(this.db, this.dataRoot.root) };
  }
}

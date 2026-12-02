/**
 * The server identity's persistence (PRFC-0029, "Two node identities"): where the data root
 * keeps its own 48-bit `serverId` — the `<root>/server-id` file, one line, the 9-character
 * Base58 encoding. Minted the first time a root is used, stable ever after: the scope every
 * address carries and the Qids minted under it key on this id, so a root that changed its
 * id would be a different server to everything that ever pointed at it.
 *
 * The file is an IDENTITY, not a credential: it authorizes nothing (PRFC-0026's
 * authorization lives above scopes), so it takes ordinary file permissions, no rotation,
 * and reading it discloses nothing beyond "this root has existed since some earlier boot".
 *
 * Minting follows the install-id rule: only an ABSENT file counts as a new root; any other
 * read failure returns null instead of minting, because minting over a root that still has
 * its id would re-key every stored reference. A file that exists but holds junk is
 * re-minted: tmp + rename means this writer cannot produce a torn one, so junk is external
 * tampering with a file we own, and re-minting is the only outcome that leaves the root
 * usable afterwards.
 */
import fs from "node:fs";
import path from "node:path";
import { Interface } from "@prismshadow/penguin-core/kernel";
import { encodeServerId, generateServerId, isValidServerIdText } from "./server-id.js";

/** `<root>/server-id` — the data root's own record of its 48-bit serverId. */
export function serverIdPath(root: string): string {
  return path.join(root, "server-id");
}

/** The stored id, or null when the file holds nothing usable. Deliberately strict: whatever comes back keys every scope address. */
function parseStoredServerId(raw: string): string | null {
  const id = (raw.split("\n", 1)[0] ?? "").trim();
  return isValidServerIdText(id) ? id : null;
}

/** Mints and persists a fresh serverId. tmp + rename so a concurrent reader never sees a partial write. */
function mintServerId(root: string): string | null {
  const id = encodeServerId(generateServerId());
  try {
    fs.mkdirSync(root, { recursive: true });
    const target = serverIdPath(root);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${id}\n`);
    fs.renameSync(tmp, target);
    return id;
  } catch {
    return null;
  }
}

/** The stored serverId without ever minting one; null when absent or unusable (diagnostics). */
export function readStoredServerId(root: string): string | null {
  try {
    return parseStoredServerId(fs.readFileSync(serverIdPath(root), "utf8"));
  } catch {
    return null;
  }
}

/**
 * This root's serverId, minting one when the root has none yet. Null means "identity
 * unknown", which every caller must treat as "change nothing": the tree answers no root
 * scope rather than guess, and a scope the caller cannot address it stays unaddressed.
 */
export function ensureServerId(root: string): string | null {
  let raw: string;
  try {
    raw = fs.readFileSync(serverIdPath(root), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") return null;
    return mintServerId(root);
  }
  return parseStoredServerId(raw) ?? mintServerId(root);
}

/**
 * The server identity as the tree reads it (PRFC-0029): the data root's own 48-bit
 * `serverId`, in its canonical 9-character Base58 form. The server assembly provides it —
 * where the id is stored is that assembly's decision, not this package's — and the
 * ScopeModule reads it to answer the server's own bare scope.
 */
@Interface()
export abstract class ServerIdentity {
  /** The server's id; empty when the root's record could not be read or written. */
  abstract readonly serverId: string;
}

/**
 * The data root the server keeps its files under, as the scope domain reads it: the bare
 * server root's layout answers with this folder. The server's own `Paths` capability
 * satisfies it structurally.
 */
@Interface()
export abstract class ServerDataRoot {
  /** The data root. */
  abstract readonly root: string;
}

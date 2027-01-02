/**
 * Server-authoritative `scopeId <-> machineId` table backed directly by `ScopeNodes`
 * (`scope_inodes` / `scope_dentries` in `web.db`, SQLite WAL).
 *
 * Every server (this server's own `machineId` and every known remote machine's `machineId`)
 * lives under `/machines/<machineId>`. Because `ScopeNodes` queries SQLite WAL directly
 * without an in-process dcache, integer `scopeId` values never drift across restarts or hot
 * swaps.
 */
import {
  Directory,
  type DirectoryWriter,
  type ScopeNodes,
} from "@prismshadow/penguin-library-scope";

const MACHINES = "machines";
const machinesDirectory = new Directory();
const SQLITE_BUSY_RETRIES = 4;

export interface ResolvedMachineScope {
  readonly scopeId: number;
  /** Remote machine id, or `null` when `local` is true. */
  readonly machineId: string | null;
  readonly local: boolean;
}

function isValidScopeSegment(name: string): boolean {
  return (
    name.length > 0 &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(name)
  );
}

function isSqliteBusyError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const errcode = (err as { errcode?: unknown }).errcode;
  // SQLITE_BUSY = 5; extended codes such as SQLITE_BUSY_SNAPSHOT (517) share low byte 5.
  if (typeof errcode === "number" && (errcode & 0xff) === 5) return true;
  const code = (err as { errstr?: unknown; code?: unknown }).errstr ?? (err as { code?: unknown }).code;
  return /SQLITE_BUSY|database(?: table)? is locked/i.test(`${typeof code === "string" ? code : ""} ${err.message}`);
}

function retryBusy<T>(op: () => T): T {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= SQLITE_BUSY_RETRIES; attempt += 1) {
    try {
      return op();
    } catch (err) {
      if (!isSqliteBusyError(err) || attempt === SQLITE_BUSY_RETRIES) throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

export class MachineScopes {
  readonly #scopeNodes: ScopeNodes;
  readonly #ownMachineId: string;
  readonly #dir: DirectoryWriter;

  constructor(
    scopeNodes: ScopeNodes,
    ownMachineId: string,
    existingMachineIds: readonly string[] = [],
  ) {
    this.#scopeNodes = scopeNodes;
    this.#ownMachineId = ownMachineId;
    this.#dir = retryBusy(() => scopeNodes.register(MACHINES, machinesDirectory));
    this.scopeIdForMachine(null);
    for (const id of existingMachineIds) {
      if (isValidScopeSegment(id)) this.scopeIdForMachine(id);
    }
  }

  localScopeId(): number {
    return this.scopeIdForMachine(null);
  }

  scopeIdForMachine(machineId: string | null): number {
    const key =
      machineId === null || machineId === this.#ownMachineId ? this.#ownMachineId : machineId;
    return this.#dir.walk([key])?.id ?? retryBusy(() => this.#dir.create(key)).id;
  }

  resolveScopeId(scopeId: number): ResolvedMachineScope | null {
    if (!Number.isInteger(scopeId) || scopeId <= 0) return null;
    const segments = this.#scopeNodes.path(scopeId);
    if (segments === null || segments.length !== 2 || segments[0] !== MACHINES) return null;
    const segment = segments[1]!;
    return segment === this.#ownMachineId
      ? { scopeId, machineId: null, local: true }
      : { scopeId, machineId: segment, local: false };
  }
}

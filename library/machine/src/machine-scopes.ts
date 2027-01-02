/**
 * `scopeId <-> machineId` addressing over `ScopeNodes` (`/machines/<machineId>` in `web.db`).
 *
 * `ScopeNodes` queries SQLite WAL directly (no in-process dcache), so integer `scopeId`
 * values remain stable across restarts and hot swaps.
 */
import {
  Directory,
  type DirectoryWriter,
  type ScopeNodes,
} from "@prismshadow/penguin-library-scope";

const MACHINES = "machines";
const machinesDirectory = new Directory();

export interface ResolvedMachineScope {
  readonly scopeId: number;
  /** Remote machine id, or `null` when `local` is true. */
  readonly machineId: string | null;
  readonly local: boolean;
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
    this.#dir = scopeNodes.register(MACHINES, machinesDirectory);
    this.scopeIdForMachine(null);
    for (const id of existingMachineIds) this.scopeIdForMachine(id);
  }

  localScopeId(): number {
    return this.scopeIdForMachine(null);
  }

  scopeIdForMachine(machineId: string | null): number {
    const key =
      machineId === null || machineId === this.#ownMachineId ? this.#ownMachineId : machineId;
    return this.#dir.walk([key])?.id ?? this.#dir.create(key).id;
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

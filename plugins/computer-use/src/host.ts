/**
 * What this plugin's server module requires of the host, matched structurally by the kernel so
 * this package never imports `@prismshadow/penguin-server`.
 */
import { Interface } from "@prismshadow/penguin-core/plugin";

/** Structural view of `PluginTables` (shared `[plugins]` + per-machine `[plugins.<id>]`). */
export interface ComputerUsePluginTables {
  all: Record<string, unknown>;
  machines: Record<string, Record<string, unknown>>;
}

/** What this module requires of plugin configuration: to read groups, and hear their saves. */
@Interface()
export abstract class ComputerUseConfigReader {
  abstract get(name: string): Record<string, unknown>;
  abstract watch(name: string, cb: (values: Record<string, unknown>) => void): () => void;
}

/** What it requires of the server's configuration: where the data root is. */
@Interface()
export abstract class ComputerUseServerConfig {
  abstract root: string;
  abstract dbPath: string;
}

@Interface()
export abstract class ComputerUseProjectAccess {
  abstract canAccess(userId: string, projectId: string): boolean;
  abstract requireProjectAccess(userId: string, projectId: string): void;
}

@Interface()
export abstract class ComputerUseProjectConfig {
  abstract getPluginTables(projectId: string): Promise<ComputerUsePluginTables>;
}

@Interface()
export abstract class ComputerUseMachineId {
  abstract ownId(): string;
}

@Interface()
export abstract class ComputerUseSessionLookup {
  abstract findById(
    sessionId: string,
  ): { sessionId: string; projectId: string; agentId: string } | null;
}

@Interface()
export abstract class ComputerUseSessionDrivers {
  abstract runDriverOf(sessionId: string): string | null;
}

@Interface()
export abstract class ComputerUseUsers {
  abstract findById(userId: string): { userId: string; isAdmin: boolean } | null;
}

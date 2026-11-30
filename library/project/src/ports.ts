/**
 * The ports the projects domain's services need from the server's assembly. The server binds
 * them to its own mechanisms (see the Providers in packages/server); the package defines the
 * shapes so it never imports the server.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { ChannelEvent } from "@prismshadow/penguin-library-session";

/** Where the harness root is. The server's `Paths` capability satisfies this structurally. */
@Interface()
export abstract class ProjectPaths {
  abstract root: string;
}

/** The preinstalled built-in modules a new Project lists (PRFC-0030). The server's `PluginModules` satisfies this structurally. */
@Interface()
export abstract class ProjectPreinstall {
  /** Lists the Project's preinstalled built-in modules in its own plugin table, which may re-assemble the App. */
  abstract preinstall(projectId: string): Promise<void>;
}

/** The seeds built-in plugins ship for their system apps' data, written once at creation. The server's `AppSeeds` satisfies this structurally. */
@Interface()
export abstract class ProjectAppSeeds {
  abstract seedProject(projectId: string): Promise<void>;
}

/**
 * The record of the one-time migrations of a Project's files this server has run. A Project this
 * build creates is recorded already migrated at its creation, so the startup migration never
 * touches it. The server's binding wraps its `ProjectDataMigrations` ledger and keeps the
 * migration's name on its side.
 */
@Interface()
export abstract class ProjectDataMigrationLedger {
  /** Records that the Project's data is already in the current shape, as of `at`. */
  abstract recordMigrated(projectId: string, at: string): void;
}

/**
 * One user's open user-channel stream, as the notifier publishes to it — the same surface
 * the server's hub hands out (server `Channel`).
 */
export interface ProjectChannel {
  publish(data: unknown, event?: string): ChannelEvent;
}

/**
 * The user channels, as the Project events notifier reaches them: one open stream per user
 * key, peeked at — never opened — so publishing reaches only a user who has the event stream
 * open (the server's `Channels` hub satisfies it).
 */
@Interface()
export abstract class ProjectChannels {
  /** The user's open user-channel stream, or undefined when none is open. */
  abstract peekUser(userId: string): ProjectChannel | undefined;
}

/**
 * RSI store cleanup on Project destruction: drops the Project's `rsi_*` rows and deletes
 * unreferenced snapshot blobs from disk without coupling `library/project` to `library/rsi`.
 */
@Interface()
export abstract class ProjectRsiCleanup {
  /** Drops the Project's RSI rows and returns blob digests no remaining revision references. */
  abstract deleteProjectRows(projectId: string): string[];
  /** Deletes blob files no remaining revision references. */
  abstract deleteUnreferencedBlobs(digests: readonly string[]): Promise<void>;
}

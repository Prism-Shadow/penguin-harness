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

/** One line at a time, as the id-suggestion kinds and route log their findings (the server's `Log` satisfies this structurally; the assembly binds it). */
@Interface()
export abstract class IdSuggestLog {
  abstract line(text: string): void;
}

/**
 * One dead end of an id proposal, for the log and the errors panel. The observability domain's
 * `Errors` mechanism satisfies this structurally (its record takes the wider
 * `ErrorRecordArgs`: any error source, any context keys); this package sits below that domain
 * in the DAG, so the route names the slice it files, and the assembly binds the mechanism.
 */
@Interface()
export abstract class IdSuggestErrors {
  abstract record(args: {
    source: "id_suggest";
    code: string;
    kind: "expected" | "unexpected";
    ctx?: { projectId: string };
    err: unknown;
    status?: number;
  }): void;
}

/**
 * The organization service's suggestion half, as the suggest-id route reaches it: the
 * organization domain sits above this package in the DAG, so the route takes the shape, and
 * the server's `OrgService` satisfies it structurally (the assembly binds it).
 */
@Interface()
export abstract class IdSuggestOrgService {
  abstract suggestId(
    projectId: string,
    req: { name: string; kind: "org" | "channel"; taken?: string[] },
  ): Promise<{ id: string; source: "model" | "fallback" | "placeholder"; reason?: string }>;
}

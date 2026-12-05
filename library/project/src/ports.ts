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

/**
 * The desktop shell's frames, as the project-admin port carries them: the last frame in, a
 * way to send one out (the server's `ShellFrames` satisfies this structurally). Carried only
 * so the port's two-method shape matches the one Desktop capability — a bare `current()` would
 * also match other services that carry that method.
 */
export interface ProjectAdminShellFrames {
  /** The last `host-commands` frame, exactly as the shell sent it. Unparsed on purpose. */
  hostCommands: unknown;
  /** Sends one frame to the shell; null when this process has no shell port. */
  post: ((frame: unknown) => void) | null;
}

/**
 * The desktop shell's service member the member routes gate on. Presence alone matters: the
 * desktop app is single-user, so a non-null service closes the member-management surface, and
 * nothing else about the service is reached. The full shape stays the setting domain's
 * (`@prismshadow/penguin-library-setting/desktop-service`), which this package does not
 * depend on — the member-free shape keeps this package's declarations (and its cold DTS
 * build) independent of that package.
 */
@Interface()
export abstract class ProjectAdminDesktopService {}

/**
 * The desktop shell's service, as the project-admin component reaches it (the server's
 * `Desktop` capability satisfies this structurally; the assembly binds it). Null `current()`
 * means this server was not started by the desktop shell. Both methods, so no other service
 * matches.
 */
@Interface()
export abstract class ProjectAdminDesktop {
  abstract current(): ProjectAdminDesktopService | null;
  /** The host's message port as state: the last frame in, a way to send one out. */
  abstract shell(): ProjectAdminShellFrames;
}

/**
 * The machines this Project uses, as the rename and command-policy saves reach them: the one
 * member they ask is that every machine's copy of the Project's config follows the save
 * (machines/service.ts). The server's `Machines` satisfies this structurally (the assembly
 * binds it); the member's name is its own, so no other provider matches.
 */
@Interface()
export abstract class ProjectMachines {
  abstract syncConfigEverywhere(projectId: string): Promise<void>;
}

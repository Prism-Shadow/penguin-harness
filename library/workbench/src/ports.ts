/**
 * The workbench domain's ports: the narrow shapes the workbench service and its routes need
 * from the server's assembly, declared here so this package never imports the server — the
 * server's own mechanisms satisfy each one structurally at boot (the kernel's method-set
 * check), the way `@prismshadow/penguin-library-http/host-ports` and the plugin domain's
 * ports do. The server binds the two non-DI platform facts (the platform's own interface
 * table, and the Session-creation path) through {@link bindWorkbenchPlatformPorts} at its
 * import paths.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { HmrHost } from "@prismshadow/penguin-hmr";
import type { SessionStatus } from "@prismshadow/penguin-library-session";
import type { IfaceTable, Opaque } from "@prismshadow/penguin-core/kernel";
import type { PageSource } from "@prismshadow/amsp/records";
import type { ChannelEvent } from "@prismshadow/penguin-library-http/host-ports";
import type { WorkbenchInfo } from "./workbench.js";

// ---------------------------------------------------------------------------
// The platform facts the service reads outside the module tree
// ---------------------------------------------------------------------------

/**
 * The server's own platform facts the workbench service reads: the platform's interface
 * table (`ifaces.json`), which every booted workbench tree is checked against, and the
 * Session-creation path (`server.sessions.createSession`), the one call the tree's Session
 * opener makes outside the module tree. The server binds these once at its import paths
 * (the plugin domain's `pluginPlatformPorts` pattern); the package reads them through
 * {@link workbenchPlatformPorts}.
 */
export interface WorkbenchPlatformPorts {
  /** The platform's own interface table (`packages/server`'s `ifaces.json`). */
  platformIfaceTable: IfaceTable;
  /**
   * Opens a Session of an Agent of this Project, unattended: `allow-all` unless the caller
   * passes `deny-all`, and `source` names the workbench page that asked (the Session's
   * `PageSource`), so its Sessions are told apart from another page's. The server's
   * `SessionService.createSession` satisfies this.
   */
  createSession(args: {
    projectId: string;
    agentId: string;
    /** Upstream id of the session's model; always paired with `provider`, never inferred. */
    modelId?: string;
    /** The provider group for `modelId`; always paired with `modelId`. */
    provider?: string;
    approvalMode?: "allow-all" | "deny-all";
    /** The opening page's id, so the Sessions one page opened are told apart. */
    source?: "workbench" | PageSource;
    client?: "workbench";
  }): Promise<{ sessionId: string }>;
}

let platformPorts: WorkbenchPlatformPorts | null = null;

/** Binds the server's platform facts; the server's import paths call this before anything loads. */
export function bindWorkbenchPlatformPorts(next: WorkbenchPlatformPorts): void {
  platformPorts = next;
}

/** The bound platform facts; throws when nothing bound them (a server import path always has). */
export function workbenchPlatformPorts(): WorkbenchPlatformPorts {
  if (platformPorts === null) {
    throw new Error(
      "the workbench platform ports are not bound: import the server's workbench service path first",
    );
  }
  return platformPorts;
}

// ---------------------------------------------------------------------------
// Structural ports the module tree satisfies
// ---------------------------------------------------------------------------

/** The hot-update host, as far as the workbench service reads it (the server's `Hmr` satisfies this structurally). */
@Interface()
export abstract class WorkbenchHmr {
  /** The pushed bundle's assets directory, null when this process was not pushed. */
  abstract assetsDir(): string | null;
  /** Where the served web files live when pushed; null when this process serves from its checkout. */
  abstract resolveWebSource(): Opaque<
    "WebSource",
    NonNullable<ReturnType<HmrHost["resolveWebSource"]>>
  > | null;
}

/** A Project's members, as far as the workbench service reads them (the server's `Members` satisfies this structurally). */
@Interface()
export abstract class WorkbenchMembers {
  /** Every member of the Project (the owner is not in the table). */
  abstract list(projectId: string): { projectId: string; userId: string; createdAt: string }[];
}

/** A Project, as far as the workbench service reads it (the server's `Projects` satisfies this structurally). */
@Interface()
export abstract class WorkbenchProjects {
  /** One Project by id; null when there is none. */
  abstract findById(projectId: string): {
    projectId: string;
    ownerUserId: string;
    createdAt: string;
  } | null;
}

/** An Agent index, as far as the workbench service reads it (the server's `AgentIndex` satisfies this structurally). */
@Interface()
export abstract class WorkbenchAgentIndex {
  /** Whether the Agent exists in the Project. */
  abstract exists(projectId: string, agentId: string): boolean;
  /** The Agents of the Project, index order. */
  abstract list(projectId: string): {
    projectId: string;
    agentId: string;
    createdAt: string;
  }[];
}

/** Project access, as far as the workbench routes read it (the server's `Access` satisfies this structurally). */
@Interface()
export abstract class WorkbenchAccess {
  /** One membership row: the Project with the user's role in it, null when they are no member. */
  abstract find(
    userId: string,
    projectId: string,
  ):
    | ({ projectId: string; ownerUserId: string; createdAt: string } & {
        role: "owner" | "member";
      })
    | null;
  /** Throws unless the user may read the Project. */
  abstract requireProjectAccess(
    userId: string,
    projectId: string,
  ): { projectId: string; ownerUserId: string; createdAt: string } & { role: "owner" | "member" };
  /** Whether the user may read the Project. */
  abstract canAccess(userId: string, projectId: string): boolean;
  /** Throws unless the user owns the Project. */
  abstract requireProjectOwner(
    userId: string,
    projectId: string,
  ): {
    projectId: string;
    ownerUserId: string;
    createdAt: string;
  };
}

/** The scheduled-task runner, as far as a workbench's Session opener reads it (the server's `ScheduleTaskRunner` satisfies this structurally). */
@Interface()
export abstract class WorkbenchTaskRunner {
  /** `idle` / `running` / … of a Session. */
  abstract statusOf(sessionId: string): SessionStatus;
  /**
   * Starts one turn, taking it as a queued follow-up when the Session is busy. Mirrors the
   * server's `ScheduleTaskRunner` (whose `input` is a list of `[scheduled_task]`-free user
   * records) — the service only reads `statusOf`, the pair keeps the port unambiguous
   * against the other runners the platform exports.
   */
  abstract startTask(
    sessionId: string,
    input: AmspRecord[],
    opts?: { queueIfBusy?: boolean; driver?: string },
  ): Promise<{ sessionId: string; queued: boolean }>;
}

/** One live channel of the hub, as far as the service's announcements read it (the server's `ChannelApi` satisfies this structurally). */
@Interface()
export abstract class WorkbenchChannel {
  /** Publishes one record to the channel's subscribers. */
  abstract publish(data: unknown, event?: string): ChannelEvent;
}

/** The channel hub, as far as the service reads it: one user's live channel, by user id (the server composes it over its own hub). */
@Interface()
export abstract class WorkbenchChannels {
  /** The channel without opening one; undefined when nobody holds it. */
  abstract peek(key: string): WorkbenchChannel | undefined;
}

// ---------------------------------------------------------------------------
// Vocabulary shared with the server, declared here as data
// ---------------------------------------------------------------------------

/** The records a workbench subscription follows: AMSP records, nothing shaped like a server event. */
export function isAmspRecord(evt: ChannelEvent): boolean {
  return evt.event === undefined;
}

/** The per-user channel key: the server composes its channel keys as `user:<id>` (its userChannelKey). */
export function userChannelKey(userId: string): string {
  return `user:${userId}`;
}

/**
 * The server events the workbench service publishes into the Project's members' streams.
 * The server's `ServerEvent` union carries these three members among the rest of the app's;
 * this is the workbench-shaped slice of it, typed locally so the service needs no import
 * from the Project's package.
 */
export type WorkbenchServerEvent =
  /** A load of a workbench's files has started (the watcher saw an edit, or a list or reload asked for it). */
  | { type: "workbench_building"; projectId: string; agentId: string; workbenchId: string }
  /**
   * A workbench of the Agent was (re)loaded — its folder changed, a reload was requested, or
   * a version was restored — or switched on or off, by its own switch or the Agent's.
   */
  | { type: "workbench_updated"; projectId: string; agentId: string; workbench: WorkbenchInfo }
  /** A workbench's folder is gone — removed from the Web App or deleted on disk. */
  | { type: "workbench_removed"; projectId: string; agentId: string; workbenchId: string };

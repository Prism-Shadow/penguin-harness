/**
 * The ports the directory routes need from the server's assembly. The server binds them to
 * its own mechanisms (its `Access` component, the desktop shell's service node); the package
 * defines the shapes so it never imports the server. The member sets are deliberately whole
 * rather than narrowed to the one call a route makes: a bare `@Use` field resolves by
 * structural match over every visible provider, and a narrower port than the mechanism it
 * wants (a one-method `Access`, say) would also match other services that carry that method.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { DesktopFolderAccessResult } from "@prismshadow/penguin-library-setting/types";
/** Project row shape returned by DirsAccess (structurally matches DirsProjectRow in library/project). */
export interface DirsProjectRow {
  projectId: string;
  ownerUserId: string;
  createdAt: string;
}

/** Project membership role (same union as ProjectRole in library/project). */
export type DirsProjectRole = "owner" | "member";

/** Project summary returned by DirsAccess.listProjects (structurally matches ProjectSummary). */
export interface DirsProjectSummary extends DirsProjectRow {
  name?: string;
  role: DirsProjectRole;
}

/** Project access checks (the server's `Access` mechanism satisfies this structurally; the assembly binds it). */
@Interface()
export abstract class DirsAccess {
  abstract find(
    userId: string,
    projectId: string,
  ): (DirsProjectRow & { role: DirsProjectRole }) | null;
  abstract requireProjectAccess(
    userId: string,
    projectId: string,
  ): DirsProjectRow & { role: DirsProjectRole };
  abstract canAccess(userId: string, projectId: string): boolean;
  abstract requireProjectOwner(userId: string, projectId: string): DirsProjectRow;
  abstract accessibleProjectIds(userId: string): string[];
  abstract listProjects(userId: string): Promise<DirsProjectSummary[]>;
}

/**
 * The frames the desktop shell sent, unread, and a way to send one back (the server's
 * `ShellFrames` satisfies this structurally). What a frame means stays the platform's.
 */
export interface DirsShellFrames {
  /** The last `host-commands` frame, exactly as the shell sent it. Unparsed on purpose. */
  hostCommands: unknown;
  /** Sends one frame to the shell; null when this process has no shell port. */
  post: ((frame: unknown) => void) | null;
}

/**
 * The desktop shell's service member the access route asks (the server's `DesktopApi`
 * carries this beside its other members; the offering side may carry more, never less).
 */
export interface DirsDesktopApi {
  /**
   * Has the shell read `path` in the app's own name. Null when no desktop shell is linked;
   * the promise resolves null when the shell does not answer in time.
   */
  requestFolderAccess(path: string): Promise<DesktopFolderAccessResult | null> | null;
}

/**
 * The desktop shell's service, as the directory routes reach it (the server's `Desktop`
 * capability satisfies this structurally; both methods, so no other service matches). Null
 * current() only on a layer older than the desktop link outside its desktop mode.
 */
@Interface()
export abstract class DirsDesktop {
  abstract current(): DirsDesktopApi | null;
  /** The host's message port as state: the last frame in, a way to send one out. */
  abstract shell(): DirsShellFrames;
}

/**
 * Opening a path in the machine's file manager, as the workspace-files reveal route reaches
 * it (the server's `FileReveal` mechanism satisfies this structurally; the assembly binds it).
 * Nothing else about the mechanism is reached — the route resolves the path itself and only
 * asks for the window beside the file.
 */
export interface WorkspaceFileReveal {
  reveal(filePath: string): Promise<void>;
}

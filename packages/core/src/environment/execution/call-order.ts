/**
 * The order kept between the calls of one turn.
 *
 * The engine starts a turn's calls one after another and lets them run side by side. An edit
 * takes a few milliseconds, and the calls the model wrote after it count on it: a read of the
 * file, another edit of it, a command that builds or tests with it. So a call starts after the
 * earlier, unfinished calls whose file work it can see:
 *
 *   a call that …                 starts after every earlier call that …
 *   writes a file                 reads or writes that file through a file tool
 *   reads a file                  writes that file through a file tool
 *   may touch any file            writes a file through a file tool
 *
 * Nothing waits for a command. It may take minutes, and which files it touches is unknown, so a
 * file write behind it would pay its whole time, and a command that waits for a file the next
 * call writes would never see it. A command that rewrites a file while an edit is at work on it
 * can therefore still lose the edit; the edit does not lose the command's (see edit-file.ts).
 *
 * Every call waits for earlier ones only, so waits never form a circle, and each ends with the
 * call it waits for or with the waiting call's own abort.
 *
 * It orders one Session's calls by the path they name. That two Sessions never write one file
 * at the same moment, whatever names they use for it, is the file lock's job (internal/file-lock.ts).
 */
import path from "node:path";

/** What a call does to files, as far as its arguments tell. */
export type FileAccess =
  /** A file tool's call: it touches the file its path argument names (absolute). */
  | { reads: string }
  | { writes: string }
  /** It may touch any file: a command, a server's tool, a child. */
  | "any"
  | "none";

/** The access of a file tool: the file its `file_path` names, the way the tool resolves it. */
export function pathAccess(
  kind: "reads" | "writes",
  args: Record<string, unknown>,
  workspaceDir: string,
): FileAccess {
  const file = args["file_path"];
  if (typeof file !== "string") return "none";
  const target = path.resolve(workspaceDir, file);
  return kind === "reads" ? { reads: target } : { writes: target };
}

function mustFollow(later: FileAccess, earlier: FileAccess): boolean {
  if (typeof earlier === "string" || later === "none") return false;
  if (later === "any") return "writes" in earlier;
  if ("reads" in later) return "writes" in earlier && earlier.writes === later.reads;
  return ("writes" in earlier ? earlier.writes : earlier.reads) === later.writes;
}

/** One call's place among the calls that are not finished. */
export interface CallPlace {
  /** Settles when every call this one must follow has left; null when there is none. */
  readonly turn: Promise<unknown> | null;
  /** The call is over; those behind it may start. Idempotent. */
  leave(): void;
}

export class CallOrder {
  private readonly open = new Set<{ access: FileAccess; left: Promise<void> }>();

  /** Takes the next place. Places are given in the order of these calls, so nothing may be awaited before this one. */
  enter(access: FileAccess): CallPlace {
    const ahead = [...this.open].filter((call) => mustFollow(access, call.access));
    let leave: () => void = () => undefined;
    const left = new Promise<void>((resolve) => (leave = resolve));
    const call = { access, left };
    this.open.add(call);
    return {
      turn: ahead.length === 0 ? null : Promise.all(ahead.map((earlier) => earlier.left)),
      leave: () => {
        this.open.delete(call);
        leave();
      },
    };
  }
}

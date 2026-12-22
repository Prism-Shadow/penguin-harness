/**
 * The order kept between the calls of one turn.
 *
 * The engine starts a turn's calls one after another and lets them run side by side. Most of
 * them can: commands, reads and children keep out of each other's way, or the model said so by
 * asking for them together. A file write cannot. An edit reads a file and writes it back whole;
 * a formatter started before it does the same, and whichever writes last undoes the other,
 * while both report success. So file writes, and only they, keep the place the model gave them:
 *
 *   a call that …            starts after every earlier, unfinished call that …
 *   writes a file            may write any file, or touches that file through a file tool
 *   reads a file             writes that file through a file tool
 *   may touch any file       writes a file through a file tool
 *
 * This costs a turn next to nothing: the next request waits for all its calls anyway, and a
 * file write takes milliseconds. Every call waits for earlier ones only, so waits never form a
 * circle, and each ends with the call it waits for or with the waiting call's own abort.
 *
 * It orders one Session's calls by the path they name. That two Sessions never write one file
 * at the same moment, whatever names they use for it, is the file lock's job (internal/file-lock.ts).
 */
import path from "node:path";

/** What a call does to files, as far as its arguments tell. */
export type FileAccess =
  /** Touches files only through the file tools' own path argument (absolute). */
  | { reads: string }
  | { writes: string }
  /** May read any file; what it writes is nobody's to wait for (a child works beside its parent by design). */
  | "reads-any"
  /** May read and write any file: a command, a server's tool. */
  | "writes-any"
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
  if (earlier === "none" || earlier === "reads-any" || later === "none") return false;
  if (earlier === "writes-any") return typeof later === "object" && "writes" in later;
  if (typeof later !== "object") return "writes" in earlier;
  if ("writes" in earlier)
    return earlier.writes === ("writes" in later ? later.writes : later.reads);
  return "writes" in later && later.writes === earlier.reads;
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

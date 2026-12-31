/**
 * Whether the folder a Session works in can be used, and if not, which of three things is wrong.
 * They read the same to a program (no file of it opens) and mean different things to the person:
 * a deleted folder is not coming back, one without permission is still there with everything in it,
 * and one on a drive that isn't connected comes back with the drive.
 */
import { constants, promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * `missing`: deleted, moved, or no folder any more. `locked`: there, and not to be read by this
 * account. `unplugged`: on a drive, or a share, that isn't connected or doesn't answer.
 */
export type WorkspaceTrouble = "missing" | "locked" | "unplugged";

/** What keeps a Session from working with the files in `dir`; null when nothing does. */
export async function workspaceTrouble(dir: string): Promise<WorkspaceTrouble | null> {
  const at = path.resolve(dir);
  try {
    if (!(await fs.stat(at)).isDirectory()) return "missing";
    await fs.access(at, constants.R_OK | constants.X_OK);
    return null;
  } catch (error) {
    if (driveFailed(error)) return "unplugged";
    switch ((error as NodeJS.ErrnoException).code) {
      case "EACCES":
      case "EPERM":
        return "locked";
      case "ENOENT":
      case "ENOTDIR":
        return (await driveIsAway(await throughLinks(at))) ? "unplugged" : "missing";
      // Links that lead in a circle, and a name that no folder can have.
      case "ELOOP":
      case "ENAMETOOLONG":
        return "missing";
      // Windows' answer for a share that isn't found and a drive that isn't ready, among others.
      case "UNKNOWN":
        return (await driveIsAway(at)) ? "unplugged" : null;
      // A failure of this process (EMFILE), or one nobody knows: it says nothing of the folder.
      default:
        return null;
    }
  }
}

/** What a drive or a share says that is gone or doesn't answer. */
const DRIVE_FAILURES: ReadonlySet<string> = new Set([
  "ENXIO",
  "ENODEV",
  "EIO",
  "ETIMEDOUT",
  "EHOSTDOWN",
  "EHOSTUNREACH",
  "ENETDOWN",
  "ENETUNREACH",
  "ENOTCONN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ECONNABORTED",
]);

function driveFailed(error: unknown): boolean {
  const { code, errno } = error as NodeJS.ErrnoException;
  // Node has no name for a stale network folder.
  return DRIVE_FAILURES.has(code ?? "") || errno === -os.constants.errno.ESTALE;
}

/**
 * Where a path that isn't there leads: a link to a drive that isn't connected names the drive only
 * in its target. The nearest link on the way up is followed, and what is found there again.
 */
async function throughLinks(at: string, hops = 40): Promise<string> {
  for (let near = at; hops > 0 && near !== path.dirname(near); near = path.dirname(near)) {
    try {
      const target = await fs.readlink(near);
      const from = await fs.realpath(path.dirname(near));
      return await throughLinks(path.resolve(from, target, path.relative(near, at)), hops - 1);
    } catch {
      // Not there, or no link: the folder above it may be one.
    }
  }
  return at;
}

/** Where systems mount drives, one folder for each; the drive's letter on Windows. */
const DRIVE = /^\/(?:Volumes|media\/[^/]+|run\/media\/[^/]+)\/[^/]+(?=\/|$)/;

async function driveIsAway(at: string): Promise<boolean> {
  const drive = process.platform === "win32" ? path.parse(at).root : DRIVE.exec(at)?.[0];
  if (drive === undefined || drive === at) return drive !== undefined;
  return fs.stat(drive).then(
    () => false,
    (error: NodeJS.ErrnoException) =>
      driveFailed(error) || ["ENOENT", "ENOTDIR", "UNKNOWN"].includes(error.code ?? ""),
  );
}

const TROUBLE: Record<WorkspaceTrouble, string> = {
  missing: "Workspace no longer exists",
  locked: "Workspace can't be read (permission denied)",
  unplugged: "Workspace is on a drive that isn't connected",
};

/** Nothing resumes a Session whose folder can't be reached: it is never created again. */
export class WorkspaceMissingError extends Error {
  override name = "WorkspaceMissingError";
  constructor(
    dir: string,
    readonly trouble: WorkspaceTrouble,
  ) {
    super(`The original Session's ${TROUBLE[trouble]}: ${dir}; cannot resume.`);
  }
}

/**
 * Refuses a folder that a Session can't go on in. One that is there but may not be read is taken:
 * the conversation goes on, and what needs a file in it says so by itself.
 */
export async function assertWorkspace(dir: string): Promise<void> {
  const trouble = await workspaceTrouble(dir);
  if (trouble === null || (trouble === "locked" && (await isDirectory(dir)))) return;
  throw new WorkspaceMissingError(dir, trouble);
}

const isDirectory = (dir: string): Promise<boolean> =>
  fs.stat(dir).then(
    (stat) => stat.isDirectory(),
    () => false,
  );

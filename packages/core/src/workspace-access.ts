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
    const { code = "" } = error as NodeJS.ErrnoException;
    if (code === "EACCES" || code === "EPERM") return "locked";
    // Links that lead in a circle, and a name that no folder can have.
    if (code === "ELOOP" || code === "ENAMETOOLONG") return "missing";
    // UNKNOWN is Windows' answer for a share that isn't found, among others. Any other failure is
    // this process's (EMFILE), and says nothing of the folder.
    if (!NOT_THERE.has(code) && code !== "UNKNOWN") return null;
    if (await driveIsAway(at)) return "unplugged";
    return code === "UNKNOWN" ? null : "missing";
  }
}

const NOT_THERE: ReadonlySet<string> = new Set(["ENOENT", "ENOTDIR"]);

/** What a drive or a share says that is gone or doesn't answer; Node has no name for ESTALE. */
function driveFailed(error: unknown): boolean {
  const { code = "", errno } = error as NodeJS.ErrnoException;
  return (
    /^(?:ENXIO|ENODEV|EIO|ETIMEDOUT|ENOTCONN|E(?:HOST|NET)(?:DOWN|UNREACH)|ECONN\w+)$/.test(code) ||
    errno === -os.constants.errno.ESTALE
  );
}

/** Where systems mount drives, one folder for each; the drive's letter on Windows. */
const DRIVE = /^\/(?:Volumes|media\/[^/]+|run\/media\/[^/]+)\/[^/]+(?=\/|$)/;

/** Whether a folder that isn't there is on a drive that isn't either, itself or as a link. */
async function driveIsAway(dir: string): Promise<boolean> {
  const target = await fs.readlink(dir).catch(() => "");
  const at = path.resolve(path.dirname(dir), target || dir);
  const drive = process.platform === "win32" ? path.parse(at).root : DRIVE.exec(at)?.[0];
  if (drive === undefined || drive === at) return drive !== undefined;
  return fs.stat(drive).then(
    () => false,
    (error: NodeJS.ErrnoException) =>
      driveFailed(error) || NOT_THERE.has(error.code ?? "") || error.code === "UNKNOWN",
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
  if (trouble === null) return;
  if (trouble === "locked" && (await fs.stat(dir).catch(() => null)) !== null) return;
  throw new WorkspaceMissingError(dir, trouble);
}

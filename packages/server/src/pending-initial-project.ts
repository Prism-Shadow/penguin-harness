/**
 * Durable pending initial-Project handoff marker written by `CorePlatformModule` when
 * `AuthService.seedAdmin()` runs before `ProjectsModule` is mounted.
 *
 * Stores only the seeded admin's minimal identity (no password, no hash, no token, and no
 * fabricated Project row or directory) so full `PlatformModule` can provision `default_project`
 * loudly once mounted and distinguish an interrupted Core-seeded first launch from an older
 * Home whose `projects` table happens to be empty.
 */
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "@prismshadow/penguin-core";

/** Filename under the data root recording the seeded admin pending initial Project creation. */
export const PENDING_INITIAL_PROJECT_FILE = "pending-initial-project.json";

/** Durable identity written by Core when `seedAdmin()` runs before `ProjectsModule` is mounted. */
export interface PendingInitialProject {
  readonly version: 1;
  readonly userId: string;
  readonly isAdmin: true;
  readonly createdAt: string;
}

/** Path to the durable pending initial-Project handoff marker under `root`. */
export function pendingInitialProjectPath(root: string): string {
  return path.join(root, PENDING_INITIAL_PROJECT_FILE);
}

/**
 * Atomically persists the seeded admin identity for deferred initial Project creation.
 * Refuses non-admin or blank user IDs, and throws on I/O failure so `AuthService.seedAdmin()`
 * rolls back the inserted user row.
 */
export async function writePendingInitialProject(
  root: string,
  user: { readonly userId: string; readonly createdAt: string },
  isAdmin: boolean,
): Promise<void> {
  if (!isAdmin) {
    throw new Error(
      "Core cannot defer initial Project creation for a non-admin user before ProjectsModule is mounted",
    );
  }
  if (typeof user.userId !== "string" || user.userId.trim() === "") {
    throw new Error("Pending initial Project requires a non-empty admin userId");
  }
  if (typeof user.createdAt !== "string" || user.createdAt.trim() === "") {
    throw new Error("Pending initial Project requires a non-empty admin createdAt timestamp");
  }
  const payload: PendingInitialProject = {
    version: 1,
    userId: user.userId,
    isAdmin: true,
    createdAt: user.createdAt,
  };
  await mkdir(root, { recursive: true });
  await atomicWriteFile(pendingInitialProjectPath(root), `${JSON.stringify(payload, null, 2)}\n`, {
    mode: 0o600,
  });
}

/**
 * Reads and validates `<root>/pending-initial-project.json`.
 * Returns `null` only when the file does not exist (`ENOENT`); malformed or unexpected
 * contents throw loudly so a broken handoff is never ignored silently.
 */
export async function readPendingInitialProject(
  root: string,
): Promise<PendingInitialProject | null> {
  const file = pendingInitialProjectPath(root);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    parsed.version !== 1 ||
    parsed.isAdmin !== true ||
    typeof parsed.userId !== "string" ||
    parsed.userId.trim() === "" ||
    typeof parsed.createdAt !== "string" ||
    parsed.createdAt.trim() === ""
  ) {
    throw new Error(`Invalid pending initial Project marker at ${file}`);
  }
  return {
    version: 1,
    userId: parsed.userId,
    isAdmin: true,
    createdAt: parsed.createdAt,
  };
}

/** Removes `<root>/pending-initial-project.json` once initial Project provisioning has succeeded. */
export async function clearPendingInitialProject(root: string): Promise<void> {
  await rm(pendingInitialProjectPath(root), { force: true });
}

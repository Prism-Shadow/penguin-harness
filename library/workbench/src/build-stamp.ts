/**
 * When a workbench's compiled output is loaded again instead of compiled again.
 *
 * `.build/<revision>/stamp` is a hash of that output and of what it was made with: this server,
 * the types it was checked against, the source's revision. It is written last, once the output
 * has loaded, so a build cut short has none; after an update, or with a damaged file, it differs.
 *
 * It finds stale output and is no guard against the Agent: whoever can write here can write
 * `index.ts`, which the server loads by itself and runs unconfined.
 */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILD_COMMIT, VERSION } from "@prismshadow/penguin-core";
import { BUILD_DIR, HARNESS_DIR } from "./compile.js";
import type { WorkbenchFolder } from "./store.js";

const digest = (body: string | Uint8Array): string =>
  createHash("sha256").update(body).digest("hex");

/**
 * This server's code: the one file it is bundled into, read as it starts, because an update can
 * replace it under the running code. Run from sources, a stamp holds for this process only.
 */
const ownFile = fileURLToPath(import.meta.url);
const ownCode: Promise<string> = ownFile.endsWith(".js")
  ? fs.readFile(ownFile).then(digest, () => randomUUID())
  : Promise.resolve(randomUUID());

const inBuild = ({ dir, revision }: WorkbenchFolder, name: string): string =>
  path.join(dir, BUILD_DIR, revision, name);
export const buildEntry = (folder: WorkbenchFolder): string => inBuild(folder, "index.js");
export const stampFile = (folder: WorkbenchFolder): string => inBuild(folder, "stamp");

async function stampOf(folder: WorkbenchFolder, madeWith: readonly unknown[]): Promise<string> {
  const stamp = stampFile(folder);
  const files: string[] = [];
  for (const dir of [path.join(folder.dir, HARNESS_DIR), path.dirname(stamp)]) {
    for (const entry of await fs.readdir(dir, { recursive: true, withFileTypes: true })) {
      if (entry.isFile()) files.push(path.join(entry.parentPath, entry.name));
    }
  }
  const covered: unknown[] = [VERSION, BUILD_COMMIT, await ownCode, folder.revision, madeWith];
  for (const file of files.sort()) {
    if (file !== stamp) {
      covered.push([path.relative(folder.dir, file), digest(await fs.readFile(file))]);
    }
  }
  return digest(JSON.stringify(covered));
}

/** Whether the output of `folder` is there, whole, and what compiling would give now. */
export async function isStamped(
  folder: WorkbenchFolder,
  madeWith: readonly unknown[],
): Promise<boolean> {
  try {
    return (await fs.readFile(stampFile(folder), "utf8")) === (await stampOf(folder, madeWith));
  } catch {
    return false;
  }
}

export async function writeStamp(
  folder: WorkbenchFolder,
  madeWith: readonly unknown[],
): Promise<void> {
  await fs.writeFile(stampFile(folder), await stampOf(folder, madeWith));
}

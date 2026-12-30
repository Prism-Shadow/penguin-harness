/**
 * Skills read from a directory the user picked, rather than from the built-in library. Core's
 * `scanSkills` finds them and holds the rules for what counts as one; a Session's Workspace is
 * read by the same scan. This module adds what an install needs: the icon and the other files.
 *
 * The other files are as untrusted as `SKILL.md`, so they take the archive import's caps
 * (@prismshadow/penguin-library-http/skill-import-limits), and only regular files are read: a link
 * cannot pull in a file from outside the Skill directory. They are read for the names actually
 * picked (`resolveDirectorySkills`), never for a listing.
 */
import fs from "node:fs/promises";
import path from "node:path";
import {
  isIconFileName,
  PLUGIN_NAME_PATTERN,
  readInstalledIcon,
  readSkillMd,
  scanSkills,
} from "@prismshadow/penguin-core";
import type { IconImage, ScannedSkill } from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http";
import {
  MAX_ARCHIVE_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  skillTooLarge,
} from "@prismshadow/penguin-library-http/skill-import-limits";

/** A Skill found on disk: library-shaped, so `installSkill` takes it unchanged. */
export interface DirectorySkill extends Omit<ScannedSkill, "abs"> {
  content: string;
  icon?: IconImage;
  files?: Record<string, string>;
}

/**
 * What discovery returns: everything a picker needs, plus the resolved directory so an install
 * can go back for the payload. Never serialized — the route projects through `toMetadataItem`.
 */
export interface DirectorySkillEntry extends ScannedSkill {
  icon?: IconImage;
}

/**
 * Mirrors core's `assertSafeSkillFile`, so a path the writer would reject is passed over here
 * rather than becoming a bare `Error` — a 500 — inside `installSkill`, after the Agent directory
 * already exists. A backslash in a filename is legal on Linux and common in trees copied from
 * Windows, so this is reachable without anything hostile.
 */
function isSafeSkillFilePath(rel: string): boolean {
  return (
    rel.length > 0 &&
    !path.isAbsolute(rel) &&
    !rel.includes("\\") &&
    !rel.split("/").some((segment) => segment === "..")
  );
}

/**
 * Auxiliary files a SKILL.md ships alongside it (`reference/API.md` and the like), with the
 * archive caps applied across the whole Skill. `SKILL.md` and the icon are handled by the caller
 * and excluded here so they are not written twice.
 */
async function readAuxiliaryFiles(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  let count = 0;
  let total = 0;
  const walk = async (abs: string, rel: string): Promise<void> => {
    for (const entry of await fs.readdir(abs, { withFileTypes: true })) {
      const relChild = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(abs, entry.name), relChild);
        continue;
      }
      // Non-regular entries are skipped, symlinks included: a link is how a file outside the
      // Skill directory would otherwise be read.
      if (!entry.isFile()) continue;
      if (relChild === "SKILL.md" || isIconFileName(relChild)) continue;
      if (!isSafeSkillFilePath(relChild)) continue;
      const child = path.join(abs, entry.name);
      // The caps come off the stat, so an oversized file never reaches the heap.
      const size = (await fs.stat(child)).size;
      count += 1;
      total += size;
      if (count > MAX_ARCHIVE_FILES || size > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) {
        throw skillTooLarge();
      }
      files[relChild] = await fs.readFile(child, "utf8");
    }
  };
  await walk(dir, "");
  return files;
}

/** Every installable Skill under `dir`, name-sorted, each with its own icon. */
export async function discoverDirectorySkills(dir: string): Promise<DirectorySkillEntry[]> {
  return Promise.all(
    (await scanSkills(dir)).map(async (skill) => {
      const icon = await readInstalledIcon(skill.abs);
      return icon === undefined ? skill : { ...skill, icon };
    }),
  );
}

/**
 * One discovered Skill's icon, by the discovery's rules (the same roots in the same precedence,
 * the same names), or undefined when it has none or is not an installable Skill there.
 */
export async function directorySkillIcon(
  dir: string,
  name: string,
): Promise<IconImage | undefined> {
  if (!PLUGIN_NAME_PATTERN.test(name)) return undefined;
  const found = (await discoverDirectorySkills(dir)).find((skill) => skill.name === name);
  return found?.icon;
}

/**
 * Resolves picked names against a directory, in the order given — the same
 * everything-before-anything-is-written contract as `resolveLibrarySkills`, so a name that is no
 * longer there fails before the Agent exists rather than leaving it half-seeded. The auxiliary
 * files are read here and only here: they are the installable payload, and a listing must not
 * cost the payload of every Skill in the checkout.
 */
export async function resolveDirectorySkills(
  dir: string,
  names: readonly string[],
): Promise<DirectorySkill[]> {
  if (names.length === 0) return [];
  const found = new Map((await discoverDirectorySkills(dir)).map((s) => [s.name, s]));
  const picked = names.map((name) => {
    const skill = found.get(name);
    if (!skill) {
      throw new HttpError(404, "unknown_skill", `Skill is not in ${dir}: ${name}`);
    }
    return skill;
  });
  return Promise.all(
    picked.map(async ({ abs, ...skill }) => {
      const content = await readSkillMd(abs);
      if (content === null) {
        throw new HttpError(404, "unknown_skill", `Skill is not in ${dir}: ${skill.name}`);
      }
      const files = await readAuxiliaryFiles(abs);
      return { ...skill, content, ...(Object.keys(files).length > 0 ? { files } : {}) };
    }),
  );
}

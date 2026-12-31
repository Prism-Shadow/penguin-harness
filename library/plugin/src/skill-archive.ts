/**
 * An installed Skill as a zip: its export, and what a plugin's installation needs to take the
 * place of a Skill the Agent already has: whether that one was edited, and a copy that stays.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { zipSync } from "fflate";
import { skillsDir, snapshotsDir } from "@prismshadow/penguin-core";
import {
  MAX_ARCHIVE_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  skillTooLarge,
} from "@prismshadow/penguin-library-http/skill-import-limits";

/**
 * Recursively collects an installed skill directory as zip entries under a single
 * top-level `<name>/` directory (subpaths preserved, "/" separators), so the export
 * round-trips through the POST archive route unchanged. Symlinks and other non-regular
 * entries are skipped (nothing outside the directory can leak). The import caps apply on
 * the way out too — a directory exceeding them couldn't be re-imported anyway.
 */
export async function collectSkillArchive(
  dir: string,
  name: string,
): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  let count = 0;
  let total = 0;
  const walk = async (abs: string, rel: string): Promise<void> => {
    for (const entry of await fs.readdir(abs, { withFileTypes: true })) {
      const absChild = path.join(abs, entry.name);
      const relChild = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(absChild, relChild);
        continue;
      }
      if (!entry.isFile()) continue;
      count += 1;
      const data = new Uint8Array(await fs.readFile(absChild));
      total += data.byteLength;
      if (
        count > MAX_ARCHIVE_FILES ||
        data.byteLength > MAX_FILE_BYTES ||
        total > MAX_TOTAL_BYTES
      ) {
        throw skillTooLarge();
      }
      out[relChild] = data;
    }
  };
  await walk(dir, name);
  return out;
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The frontmatter is written anew by every install, so it says nothing about the text. */
const withoutFrontmatter = (md: string) =>
  md
    .replaceAll("\r\n", "\n")
    .replace(/^---\n[\s\S]*?\n---(\n|$)/, "")
    .trim();

/**
 * One value for what a Skill says, 16 hex digits: its Markdown files, SKILL.md below its
 * frontmatter. Two copies of one release have the same, one with edited words has not. A script
 * beside them can be written by a build, and then differs from one build of a release to the next.
 */
export function skillDigest(files: Record<string, Uint8Array>): string {
  const lines = Object.keys(files)
    .filter((rel) => rel.endsWith(".md"))
    .sort()
    .map((rel) => {
      const data = files[rel]!;
      return `${rel} ${sha256(rel === "SKILL.md" ? withoutFrontmatter(new TextDecoder().decode(data)) : data)}\n`;
    });
  return sha256(lines.join("")).slice(0, 16);
}

/** The digest of the Agent's copy of a Skill; null when it has none. */
export async function installedSkillDigest(
  root: string,
  projectId: string,
  agentId: string,
  name: string,
): Promise<string | null> {
  const files = await installedFiles(root, projectId, agentId, name);
  if (files === null) return null;
  return skillDigest(
    Object.fromEntries(
      Object.entries(files).map(([rel, data]) => [rel.slice(name.length + 1), data]),
    ),
  );
}

/** The Skill's files under `<name>/`, as its export carries them; null when it is not installed. */
async function installedFiles(root: string, projectId: string, agentId: string, name: string) {
  const dir = path.join(skillsDir(root, projectId, agentId), name);
  const present = await fs.access(path.join(dir, "SKILL.md")).then(
    () => true,
    () => false,
  );
  return present ? collectSkillArchive(dir, name) : null;
}

/**
 * Saves the Agent's copy of a Skill as the zip its export gives, which the import takes back:
 * `snapshots/skill-<name>-<date>-<random>.zip` in the Agent's directory. Answers that path below
 * the Agent's directory; null when the Agent does not have the Skill.
 */
export async function saveSkill(
  root: string,
  projectId: string,
  agentId: string,
  name: string,
  now = new Date(),
): Promise<string | null> {
  const files = await installedFiles(root, projectId, agentId, name);
  if (files === null) return null;
  const day = now.toISOString().slice(0, 10);
  const file = `skill-${name}-${day}-${randomBytes(3).toString("hex")}.zip`;
  const dir = snapshotsDir(root, projectId, agentId);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, file), zipSync(files));
  return `${path.basename(dir)}/${file}`;
}

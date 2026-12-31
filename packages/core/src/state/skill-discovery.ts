/**
 * Skills found in a directory rather than installed on an Agent: the one scan behind both the
 * import from a folder (library/workspace) and the Skills a Session finds in its Workspace.
 *
 * A directory is untrusted input, a cloned repository above all: its text reaches the prompt and
 * the API. So a Skill counts only when its folder's name is a Skill name and `SKILL.md` is a
 * regular file within the cap; inside `.agents/skills` and `.claude/skills` no link is followed.
 * These two may be links themselves, to anywhere: many repositories link one to the other. What
 * fails the rules is passed over, so one bad Skill does not hide the rest.
 */
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { modelVisiblePath } from "../internal/model-visible-path.js";
import { PLUGIN_NAME_PATTERN } from "../plugin/package-json.js";
import { parseSkillFrontmatter, type SkillMetadata } from "../plugin/skill-frontmatter.js";
import { listInstalledSkillsFrom, type AvailableSkill } from "./agent-state.js";
import { mainWorktreePath } from "./git-worktree.js";
import { skillsDirFrom } from "./paths.js";
import type { ProjectConfig } from "./project-config.js";

/** The two layouts a coding agent writes, in precedence order: `.agents` wins a name collision. */
const SKILL_SOURCE_DIRS = [".agents/skills", ".claude/skills"] as const;

type SkillSourceDir = (typeof SKILL_SOURCE_DIRS)[number];

/** Largest file a Skill from outside the library may hold. */
export const MAX_SKILL_FILE_BYTES = 5 * 1024 * 1024;

/**
 * How much of a `SKILL.md` a scan reads. Frontmatter that does not end within it is not parsed: the
 * YAML parser's time grows with the square of the number of keys, and it blocks the process.
 */
const FRONTMATTER_BYTES = 4 * 1024;

/** Longest description of a Workspace Skill, whose author the user may not know, in the prompt. */
const MAX_DESCRIPTION_CHARS = 1024;

export interface ScannedSkill extends SkillMetadata {
  source: SkillSourceDir;
  /** Absolute path of the Skill's own directory. */
  abs: string;
}

/** The first `bytes` of the `SKILL.md` in `dir`; null when it is missing or not to be read. */
export async function readSkillMd(
  dir: string,
  bytes = MAX_SKILL_FILE_BYTES,
): Promise<string | null> {
  const file = path.join(dir, "SKILL.md");
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_SKILL_FILE_BYTES) return null;
    let text = "";
    for await (const part of createReadStream(file, { encoding: "utf8", end: bytes - 1 }))
      text += part;
    return text;
  } catch {
    return null;
  }
}

/** Every Skill in `dir`'s two layouts, name-sorted; empty when it has none. */
export async function scanSkills(dir: string): Promise<ScannedSkill[]> {
  const byName = new Map<string, ScannedSkill>();
  for (const source of SKILL_SOURCE_DIRS) {
    // Resolved because `.claude` is often a link to `.agents`: its Skills then lose to themselves.
    const root = await fs.realpath(path.join(dir, source)).catch(() => null);
    if (root === null) continue;
    for (const entry of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
      // A linked Skill directory is not a directory to Dirent, so it is skipped too.
      if (!entry.isDirectory() || !PLUGIN_NAME_PATTERN.test(entry.name)) continue;
      if (byName.has(entry.name)) continue;
      const abs = path.join(root, entry.name);
      const head = await readSkillMd(abs, FRONTMATTER_BYTES);
      const metadata = head === null ? null : parseSkillFrontmatter(head);
      if (metadata === null) continue;
      // The directory name is the Skill's identity, whatever its frontmatter says.
      byName.set(entry.name, { ...metadata, name: entry.name, source, abs });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** `cwd` and the directories above it up to the Git root, that one first; outside Git, `cwd` alone. */
async function projectDirectories(cwd: string): Promise<string[]> {
  const dirs: string[] = [];
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    dirs.unshift(dir);
    // A file in a worktree and in a submodule, a directory elsewhere.
    if (await fs.stat(path.join(dir, ".git")).catch(() => null)) return dirs;
    if (dir === path.dirname(dir)) return [cwd];
  }
}

/** The key of a Workspace in `workspace_trust`: its Git root, a linked worktree's the main checkout. */
export async function workspaceRoot(workspaceDir: string): Promise<string> {
  const workspace = await fs.realpath(workspaceDir).catch(() => workspaceDir);
  return mainWorktreePath((await projectDirectories(workspace))[0]!);
}

/**
 * The Skills in a Workspace and each directory above it up to the Git root, whether or not a
 * person agreed to them. The nearest copy of a name wins.
 */
export async function listWorkspaceSkills(workspaceDir: string): Promise<AvailableSkill[]> {
  const byName = new Map<string, AvailableSkill>();
  // The Git root is looked for above the real directory, not above a link to it.
  const workspace = await fs.realpath(workspaceDir).catch(() => workspaceDir);
  for (const dir of await projectDirectories(workspace)) {
    for (const { source: _source, abs, ...metadata } of await scanSkills(dir)) {
      // The path goes into the prompt between backticks, on one line.
      if (/[\p{Cc}\u2028\u2029`]/u.test(abs)) continue;
      const line = metadata.description.replace(/[\s\p{Cc}]+/gu, " ").trim();
      byName.set(metadata.name, {
        ...metadata,
        description: [...line].slice(0, MAX_DESCRIPTION_CHARS).join(""),
        workspaceFile: path.join(abs, "SKILL.md"),
      });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The Skills a Session can use: those installed on its Agent, and its Workspace's own once a
 * person agreed to them (`trust`), which win a name over an installed one.
 */
export async function listAvailableSkills(
  agentDirPath: string,
  workspaceDir: string,
  trust: ProjectConfig["workspace_trust"],
): Promise<AvailableSkill[]> {
  const installed = await listInstalledSkillsFrom(agentDirPath);
  if (trust?.[await workspaceRoot(workspaceDir)] !== true) return installed;
  const own = await listWorkspaceSkills(workspaceDir);
  return [...installed.filter((s) => !own.some((o) => o.name === s.name)), ...own].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

/**
 * Where the Skills selected by a `[use_skills]` block are, for the model to read; null when all
 * are installed ones the system prompt already lists.
 */
export async function selectedSkillsNote(
  agentDirPath: string,
  workspaceDir: string,
  names: readonly string[],
  trust: ProjectConfig["workspace_trust"],
): Promise<string | null> {
  const selected = (await listAvailableSkills(agentDirPath, workspaceDir, trust)).filter((s) =>
    names.includes(s.name),
  );
  if (!selected.some((s) => s.workspaceFile !== undefined || s.disableModelInvocation)) return null;
  return [
    "Resolved [use_skills] paths (use each absolute path directly for SKILL.md; resolve bundled files inside the skill's directory):",
    ...selected.map((s) => {
      const file = s.workspaceFile ?? path.join(skillsDirFrom(agentDirPath), s.name, "SKILL.md");
      return `- \`${s.name}\`: \`${modelVisiblePath(file)}\``;
    }),
  ].join("\n");
}

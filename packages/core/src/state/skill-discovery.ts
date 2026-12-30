/**
 * Skills found in a directory rather than installed on an Agent: the one scan behind both the
 * import from a folder (library/workspace) and the Skills a Session finds in its Workspace.
 *
 * A directory is untrusted input, a cloned repository above all: its text reaches the prompt and
 * the API. So a Skill counts only when its folder's name is a Skill name, and `SKILL.md` is read
 * only as a regular file within the cap: a link cannot pull in a file from elsewhere, a FIFO
 * cannot block the read. What fails that is passed over, so one bad Skill does not hide the rest.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { modelVisiblePath } from "../internal/model-visible-path.js";
import { projectDirectories } from "../internal/project-directories.js";
import { PLUGIN_NAME_PATTERN } from "../plugin/package-json.js";
import { parseSkillFrontmatter, type SkillMetadata } from "../plugin/skill-frontmatter.js";
import { listInstalledSkillsFrom, type AvailableSkill } from "./agent-state.js";
import { skillsDirFrom } from "./paths.js";

/** The two layouts a coding agent writes, in precedence order: `.agents` wins a name collision. */
const SKILL_SOURCE_DIRS = [".agents/skills", ".claude/skills"] as const;

type SkillSourceDir = (typeof SKILL_SOURCE_DIRS)[number];

/** Largest file a Skill from outside the library may hold. */
export const MAX_SKILL_FILE_BYTES = 5 * 1024 * 1024;

export interface ScannedSkill extends SkillMetadata {
  content: string;
  source: SkillSourceDir;
  /** Absolute path of the Skill's own directory. */
  abs: string;
}

async function readSkillFile(file: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_SKILL_FILE_BYTES) return null;
    return await fs.readFile(file, "utf8");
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
      const content = await readSkillFile(path.join(abs, "SKILL.md"));
      const metadata = content === null ? null : parseSkillFrontmatter(content);
      if (content === null || metadata === null) continue;
      // The directory name is the Skill's identity, whatever its frontmatter says.
      byName.set(entry.name, { ...metadata, name: entry.name, content, source, abs });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The Skills a Session can use: those installed on its Agent, and those in its Workspace and each
 * directory above it up to the Git root. The nearest copy of a name wins, an installed one last.
 */
export async function listAvailableSkills(
  agentDirPath: string,
  workspaceDir: string,
): Promise<AvailableSkill[]> {
  const byName = new Map<string, AvailableSkill>();
  for (const skill of await listInstalledSkillsFrom(agentDirPath)) byName.set(skill.name, skill);
  // The Git root is looked for above the real directory, not above a link to it.
  const workspace = await fs.realpath(workspaceDir).catch(() => workspaceDir);
  for (const dir of await projectDirectories(workspace)) {
    for (const { content: _content, source: _source, abs, ...metadata } of await scanSkills(dir)) {
      byName.set(metadata.name, { ...metadata, workspaceFile: path.join(abs, "SKILL.md") });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Where the Skills selected by a `[use_skills]` block are, for the model to read; null when all
 * are installed ones the system prompt already lists.
 */
export async function selectedSkillsNote(
  agentDirPath: string,
  workspaceDir: string,
  names: readonly string[],
): Promise<string | null> {
  const selected = (await listAvailableSkills(agentDirPath, workspaceDir)).filter((s) =>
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

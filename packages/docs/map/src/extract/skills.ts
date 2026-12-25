/** The Skills in the repository, and the folders at its root. */
import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter } from "../../../../skills/src/vendor/vercel-skills/frontmatter";

export interface FoundSkill {
  /** The plugin's directory, or `.agents` for the Skills of people's own coding agents. */
  owner: string;
  name: string;
  /** Repository path of its folder. */
  dir: string;
  description: string;
}

export function readSkills(repo: string): FoundSkill[] {
  return fs
    .globSync(["plugins/*/skills/*/SKILL.md", ".agents/skills/*/SKILL.md"], { cwd: repo })
    .map((file) => file.split(path.sep).join("/"))
    .sort()
    .map((file) => {
      const dir = path.posix.dirname(file);
      const { data } = parseFrontmatter(fs.readFileSync(path.join(repo, file), "utf8"));
      return {
        owner: file.startsWith("plugins/") ? file.split("/")[1]! : ".agents",
        name: path.posix.basename(dir),
        dir,
        description: String(data.description ?? ""),
      };
    });
}

/** Folders of the repository root. Links and what a checkout leaves behind are not part of it. */
export function readFolders(repo: string): string[] {
  const ignored = new Set(["node_modules", "dist", "coverage", "cache"]);
  return fs
    .readdirSync(repo, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !ignored.has(entry.name) &&
        (!entry.name.startsWith(".") || [".agents", ".github"].includes(entry.name)),
    )
    .map((entry) => entry.name)
    .sort();
}

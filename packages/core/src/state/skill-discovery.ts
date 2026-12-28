import fs from "node:fs/promises";
import path from "node:path";
import { modelVisiblePath } from "../internal/model-visible-path.js";
import { projectDirectories } from "../internal/project-directories.js";
import { parseSkillFrontmatter } from "../plugin/skill-frontmatter.js";
import { listInstalledSkillsFrom, type InstalledSkill } from "./agent-state.js";
import { assertValidId } from "./ids.js";
import { isTemporaryWorkspaceFrom } from "./memory.js";
import {
  agentDir,
  DEFAULT_AGENT_ID,
  DEFAULT_PROJECT_ID,
  resolveRoot,
  skillsDirFrom,
} from "./paths.js";

export type SkillSource = "project" | "user" | "installed";

export interface DiscoveredSkill extends InstalledSkill {
  source: SkillSource;
  dir: string;
  skillFile: string;
}

export interface DiscoverSkillsOptions {
  root?: string;
  projectId?: string;
  agentId?: string;
  workspaceDir?: string;
  userHomeDir?: string;
}

export interface DiscoverSkillsFromOptions {
  /** Resolved Agent directory holding the installed Skills. */
  agentDir: string;
  workspaceDir?: string;
  userHomeDir?: string;
  /** Project coordinates, when known: a sibling Agent's temporary Workspace is recognized too. */
  legacyScope?: { root: string; projectId: string };
}

/** {@link discoverSkillsFrom} for an Agent named by its data-root coordinates. */
export async function discoverSkills(opts: DiscoverSkillsOptions = {}): Promise<DiscoveredSkill[]> {
  const root = opts.root ?? resolveRoot();
  const projectId = opts.projectId ?? DEFAULT_PROJECT_ID;
  const agentId = opts.agentId ?? DEFAULT_AGENT_ID;
  assertValidId("project_id", projectId);
  assertValidId("agent_id", agentId);
  return discoverSkillsFrom({
    agentDir: agentDir(root, projectId, agentId),
    ...(opts.workspaceDir !== undefined ? { workspaceDir: opts.workspaceDir } : {}),
    ...(opts.userHomeDir !== undefined ? { userHomeDir: opts.userHomeDir } : {}),
    legacyScope: { root, projectId },
  });
}

/** Discovers Skills (nearest project > explicit user home > installed), deduplicated and sorted. */
export async function discoverSkillsFrom(
  opts: DiscoverSkillsFromOptions,
): Promise<DiscoveredSkill[]> {
  const roots: Array<{ dir: string; source: Exclude<SkillSource, "installed"> }> = [];
  const rawWorkspace = opts.workspaceDir?.trim();
  if (rawWorkspace) {
    const ws = path.resolve(rawWorkspace);
    const wsStat = await fs.stat(ws).catch(() => null);
    const temporary = () =>
      isTemporaryWorkspaceFrom({
        agentDir: opts.agentDir,
        workspaceDir: ws,
        ...(opts.legacyScope !== undefined ? { legacyScope: opts.legacyScope } : {}),
      });
    if (wsStat?.isDirectory() && !(await temporary())) {
      for (const dir of (await projectDirectories(ws)).reverse()) {
        roots.push(
          { dir: path.join(dir, ".agents", "skills"), source: "project" },
          { dir: path.join(dir, ".claude", "skills"), source: "project" },
        );
      }
    }
  }
  const rawHome = opts.userHomeDir?.trim();
  if (rawHome) {
    roots.push({ dir: path.join(path.resolve(rawHome), ".agents", "skills"), source: "user" });
  }

  const byName = new Map<string, DiscoveredSkill>();
  const seenRoots = new Set<string>();
  const seenDirs = new Set<string>();

  for (const { dir: rootDir, source } of roots) {
    const realRoot = await fs.realpath(rootDir).catch(() => null);
    if (!realRoot || seenRoots.has(realRoot)) continue;
    const entries = await fs.readdir(realRoot, { withFileTypes: true }).catch(() => null);
    if (!entries) continue;
    seenRoots.add(realRoot);
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.name.startsWith(".") || byName.has(entry.name)) continue;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const realDir = await fs.realpath(path.join(realRoot, entry.name)).catch(() => null);
      if (!realDir || seenDirs.has(realDir)) continue;
      const skillFile = path.join(realDir, "SKILL.md");
      // Require a regular file before reading so FIFOs or special files never block.
      const st = await fs.stat(skillFile).catch(() => null);
      if (!st?.isFile()) continue;
      const raw = await fs.readFile(skillFile, "utf8").catch(() => null);
      if (raw === null) continue;
      seenDirs.add(realDir);
      byName.set(entry.name, {
        ...(parseSkillFrontmatter(raw, entry.name) ?? { description: "", version: "" }),
        name: entry.name,
        source,
        dir: realDir,
        skillFile,
      });
    }
  }

  const installedRoot = skillsDirFrom(opts.agentDir);
  for (const skill of await listInstalledSkillsFrom(opts.agentDir)) {
    if (byName.has(skill.name)) continue;
    const skillDir = path.join(installedRoot, skill.name);
    const dir = await fs.realpath(skillDir).catch(() => path.resolve(skillDir));
    if (seenDirs.has(dir)) continue;
    seenDirs.add(dir);
    byName.set(skill.name, {
      ...skill,
      source: "installed",
      dir,
      skillFile: path.join(dir, "SKILL.md"),
    });
  }

  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function selectDiscoveredSkills(
  skills: readonly DiscoveredSkill[],
  names: readonly string[],
): DiscoveredSkill[] {
  if (names.length === 0 || skills.length === 0) return [];
  const byName = new Map(skills.map((s) => [s.name, s]));
  const selected: DiscoveredSkill[] = [];
  for (const name of new Set(names)) {
    const skill = byName.get(name);
    if (skill) selected.push(skill);
  }
  return selected;
}

export function formatExplicitSkillsResolution(
  selected: readonly DiscoveredSkill[],
): string | null {
  if (!selected.some((s) => s.source !== "installed" || s.disableModelInvocation === true)) {
    return null;
  }
  return [
    "Resolved [use_skills] paths (use each absolute path directly for SKILL.md; resolve bundled files inside the skill's directory):",
    ...selected.map((s) => `- \`${s.name}\`: \`${modelVisiblePath(s.skillFile)}\``),
  ].join("\n");
}

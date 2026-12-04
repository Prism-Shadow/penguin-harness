/**
 * Skill discovery in a picked directory:
 * GET /api/projects/:p/dir-skills?path=<absolute>.
 * GET /api/projects/:p/dir-skills/icon?path=<absolute>&name=<skill>  # a listed Skill's icon, as an image
 *
 * Answers "what would importing this directory install", so Agent creation can offer the Skills a
 * checkout carries next to the built-in library ones. Reads `<path>/.agents/skills` and
 * `<path>/.claude/skills` only — it never lists or descends anything else, so it is strictly
 * narrower than the directory browsing this sits beside.
 *
 * Authorization and path handling are the `dirs` route's, deliberately: `projectId` is the anchor
 * and the caller must have access to it, the path must be absolute, and it is resolved through
 * realpath before anything is read (`requireProjectDir`, shared with that route and with the
 * create route's `skillsDirectory`). A directory carrying no Skills answers with an empty list
 * rather than an error — pointing at one is a normal thing to do.
 */
import { Hono } from "hono";
import type { IconImage, SkillMetadata } from "@prismshadow/penguin-core";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { requireProjectDir, requireValidId } from "@prismshadow/penguin-library-http/validate";

/** What this route group reaches — bound by the server's platform module. */
export interface DirectorySkillsRouteDeps {
  access: DirsAccess;
}
import { iconRef, iconResponse } from "@prismshadow/penguin-library-http/icon-response";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  directorySkillIcon,
  discoverDirectorySkills,
} from "./directory-skills.js";
import type { DirsAccess } from "./ports.js";

/**
 * One Skill found in a picked directory: metadata plus which of the two layouts it came from.
 * The response vocabulary lives with the route that serves it (the server's api/types.ts keeps
 * its own copy for the API's readers; the shapes are the same).
 */
export interface DirectorySkillItem extends SkillMetadataItem {
  /** `.agents/skills` or `.claude/skills` — shown so the origin of an offered Skill is visible. */
  source: string;
}

export interface DirectorySkillsResponse {
  /** Absolute path that was scanned (realpath). */
  path: string;
  /** Installable Skills found under the directory's Skill layouts; empty when it carries none. */
  skills: DirectorySkillItem[];
}

/** Where a directory Skill's icon is served: the listing's own path, and the Skill's name. */
const iconRoute = (projectId: string, dir: string, name: string): string =>
  `/api/projects/${encodeURIComponent(projectId)}/dir-skills/icon` +
  `?path=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`;

/**
 * A skill as the API describes it — the directory side carries these fields, and its icon
 * travels, by URL, when the caller names the route serving it. A verbatim copy of the plugin
 * library's `toSkillItem` (@prismshadow/penguin-library-plugin/plugin-library): importing that
 * package from here would close a cycle (workspace → plugin → session → workspace), so the
 * copy stands in until `toSkillItem` lands somewhere the workspace can import without one.
 */
function toSkillItem(
  skill: SkillMetadata & { icon?: IconImage },
  iconRoute?: string,
): SkillMetadataItem {
  return {
    name: skill.name,
    description: skill.description,
    ...(skill.shortDescription !== undefined ? { shortDescription: skill.shortDescription } : {}),
    ...(skill.shortDescriptionZh !== undefined
      ? { shortDescriptionZh: skill.shortDescriptionZh }
      : {}),
    ...(skill.icon !== undefined && iconRoute !== undefined
      ? { icon: iconRef(iconRoute, skill.icon) }
      : {}),
    version: skill.version,
  };
}

export function directorySkillsRoutes(deps: DirectorySkillsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);

    const real = await requireProjectDir(c.req.query("path"));

    const skills = await discoverDirectorySkills(real);
    return c.json({
      path: real,
      // The picker needs a description, not a payload: the body and the resolved server-side
      // path are projected away by the shared allowlist, and creation re-reads the Skill from
      // disk, so a megabyte of SKILL bodies never crosses the wire and the install can never be
      // driven by a body the client made up.
      skills: skills.map((skill) => ({
        ...toSkillItem(skill, iconRoute(projectId, real, skill.name)),
        source: skill.source,
      })),
    } satisfies DirectorySkillsResponse);
  });

  // A listed Skill's icon, under the listing's checks: the same access, the same realpath, the
  // same discovery; `?rev=` is only the listing's cache key.
  app.get("/icon", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const real = await requireProjectDir(c.req.query("path"));
    const name = c.req.query("name");
    if (name === undefined || name === "")
      throw new HttpError(400, "bad_request", "name is required");
    return iconResponse(await directorySkillIcon(real, name));
  });

  return app;
}

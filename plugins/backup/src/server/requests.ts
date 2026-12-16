/**
 * The restore routes' request bodies, read and checked: each answer of a bad one is a 400 that
 * says which field is wrong. The checks are about shape; what a value means here is the part's
 * (../parts/).
 */
import { isValidId } from "@prismshadow/penguin-core/plugin";
import { badRequest } from "@prismshadow/penguin-server/plugin";
import type {
  BackedUpAgent,
  BackedUpPlugin,
  BackedUpProject,
  RestoreAgentRequest,
  RestorePlanRequest,
  RestoreProjectRequest,
  RestoreTracesRequest,
} from "../types.js";

/** Items one plan request may name, per part. */
const PLAN_ITEMS_MAX = 100_000;
/** The longest Project config a restore takes. */
const CONFIG_MAX = 4 * 1024 * 1024;

type Body = Record<string, unknown>;

const isBody = (v: unknown): v is Body => v !== null && typeof v === "object" && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && isValidId(v);
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");

function list(body: Body, key: string): Body[] | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > PLAN_ITEMS_MAX || !value.every(isBody)) {
    throw badRequest(`${key} must be a list of at most ${PLAN_ITEMS_MAX} items.`);
  }
  return value;
}

function project(v: unknown, where: string): BackedUpProject {
  if (
    !isBody(v) ||
    typeof v.id !== "string" ||
    v.id === "" ||
    typeof v.name !== "string" ||
    typeof v.ownerId !== "string"
  ) {
    throw badRequest(`${where} must name a Project: id, name and ownerId.`);
  }
  return { id: v.id, name: v.name, ownerId: v.ownerId, keys: strings(v.keys) ? v.keys : [] };
}

function plugin(v: Body): BackedUpPlugin {
  const source = v.source;
  if (
    typeof v.name !== "string" ||
    typeof v.version !== "string" ||
    (source !== "registry" && source !== "archive" && source !== "link") ||
    !strings(v.projects) ||
    (v.url !== undefined && typeof v.url !== "string")
  ) {
    throw badRequest("plugins must list packages: name, version, source and projects.");
  }
  return {
    name: v.name,
    version: v.version,
    source,
    ...(typeof v.url === "string" ? { url: v.url } : {}),
    projects: v.projects,
  };
}

function agent(v: unknown, where: string): BackedUpAgent {
  if (!isBody(v) || !isId(v.projectId) || !isId(v.agentId) || typeof v.name !== "string") {
    throw badRequest(`${where} must name an Agent: projectId, agentId and name.`);
  }
  return {
    projectId: v.projectId,
    agentId: v.agentId,
    name: v.name,
    vaultKeys: strings(v.vaultKeys) ? v.vaultKeys : [],
  };
}

export function parsePlanRequest(body: Body): RestorePlanRequest {
  const out: RestorePlanRequest = {};
  const projects = list(body, "projects");
  if (projects !== undefined) out.projects = projects.map((p) => project(p, "projects"));
  const plugins = list(body, "plugins");
  if (plugins !== undefined) out.plugins = plugins.map(plugin);
  const agents = list(body, "agents");
  if (agents !== undefined) out.agents = agents.map((a) => agent(a, "agents"));
  const traces = list(body, "traces");
  if (traces !== undefined) {
    out.traces = traces.map((t) => {
      if (!isId(t.projectId) || !isId(t.agentId) || !strings(t.sessions)) {
        throw badRequest("traces must list projectId, agentId and sessions.");
      }
      return { projectId: t.projectId, agentId: t.agentId, sessions: t.sessions };
    });
  }
  return out;
}

export function parseProjectRequest(body: Body): RestoreProjectRequest {
  const p = project(body.project, "project");
  if (!isValidId(p.id)) throw badRequest("project.id is not an id.");
  if (typeof body.config !== "string" || body.config.length > CONFIG_MAX) {
    throw badRequest("config must be the Project's config.toml.");
  }
  return { project: p, config: body.config };
}

export function parseAgentRequest(body: Body): RestoreAgentRequest {
  const a = agent(body.agent, "agent");
  if (typeof body.dataBase64 !== "string" || body.dataBase64 === "") {
    throw badRequest("dataBase64 must hold the Agent's package.");
  }
  if (body.replace !== undefined && typeof body.replace !== "boolean") {
    throw badRequest("replace must be true or false.");
  }
  return { agent: a, dataBase64: body.dataBase64, replace: body.replace === true };
}

export function parseTracesRequest(body: Body): RestoreTracesRequest {
  if (typeof body.projectId !== "string" || typeof body.agentId !== "string") {
    throw badRequest("projectId and agentId must name an Agent.");
  }
  if (!Array.isArray(body.sessions)) throw badRequest("sessions must be a list.");
  return {
    projectId: body.projectId,
    agentId: body.agentId,
    sessions: body.sessions as RestoreTracesRequest["sessions"],
  };
}

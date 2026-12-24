/**
 * Backup & move's wire types: the backup file's JSON entries, and the restore's plan and outcome
 * routes (`/api/admin/backup/restore/*`). The backup plugin's `./types` entry: its server, web and
 * CLI halves and the component gallery's mock speak them.
 *
 * A backup holds one part, several or all four, in this order, which is also the order a restore
 * writes them in: a Project before the plugins it lists, an Agent after its Project, a conversation after
 * its Agent.
 */

/** One part of a backup: its id in routes, commands, the manifest and the file's top folders. */
export type BackupPart = "projects" | "plugins" | "agent-state" | "traces";

/** The four parts in their write order, which is also the restore order. */
export const BACKUP_PARTS: readonly BackupPart[] = ["projects", "plugins", "agent-state", "traces"];

/** What a restore names, and a command: one part, or everything in one file. */
export type BackupScope = BackupPart | "all";

export const BACKUP_SCOPES: readonly BackupScope[] = [...BACKUP_PARTS, "all"];

/** The name of a choice of parts in the download's address: `all`, or the parts in their order, `projects,traces`. */
export function choiceName(parts: readonly BackupPart[]): string {
  const chosen = BACKUP_PARTS.filter((part) => parts.includes(part));
  return chosen.length === BACKUP_PARTS.length ? "all" : chosen.join(",");
}

/** The parts such a name stands for, in their order; null when one of them does not exist. */
export function partsOfChoice(name: string): BackupPart[] | null {
  if (name === "all") return [...BACKUP_PARTS];
  const named = name.split(",");
  if (!named.every((part) => (BACKUP_PARTS as readonly string[]).includes(part))) return null;
  return BACKUP_PARTS.filter((part) => named.includes(part));
}

/** `backup.json`, the file's first entry. */
export interface BackupManifest {
  /** The layout's version; a reader refuses a newer one. */
  format: number;
  parts: BackupPart[];
  /** When the backup began (ISO). */
  createdAt: string;
  app: { version: string };
  /** `process.platform` and `process.arch` of the server that wrote it. */
  source: { os: string; arch: string };
}

/** `projects/<projectId>/project.json`. */
export interface BackedUpProject {
  id: string;
  name: string;
  ownerId: string;
  /**
   * Where an API key was taken out, as the Models page names it: a provider group's id, or
   * `<provider> › <model_id>` for a model's own key.
   */
  keys: string[];
}

/** `plugins/plugins.json`. */
export interface BackedUpPlugins {
  packages: BackedUpPlugin[];
}

/** One package of the server's plugin folder. */
export interface BackedUpPlugin {
  name: string;
  version: string;
  /**
   * How the server got it: the registry (or a git or https link, `url`), a file someone
   * uploaded, or a folder linked on that computer.
   */
  source: "registry" | "archive" | "link";
  /** The git or https link npm fetched it from, when it came from one: a restore installs from it. */
  url?: string;
  /** The Projects whose plugin tables listed it. */
  projects: string[];
}

/** `agent-state/<projectId>/<agentId>.json`, beside the Agent's package (`<agentId>.zip`). */
export interface BackedUpAgent {
  projectId: string;
  agentId: string;
  name: string;
  /** The names of the vault's keys; their values are never in a backup. */
  vaultKeys: string[];
}

/** Why something was left out of a backup. */
export type LeftOutReason = "too_large" | "config_unreadable" | "unreadable";

/** `summary.json`, the file's last entry: a file without it did not finish. */
export interface BackupSummary {
  counts: { projects?: number; plugins?: number; agents?: number; sessions?: number };
  leftOut: Array<{
    part: BackupPart;
    projectId?: string;
    agentId?: string;
    reason: LeftOutReason;
  }>;
}

// ------------------------------------------------------------------ restore

/** POST /api/admin/backup/restore/plan: what the client's first pass over a file found. */
export interface RestorePlanRequest {
  projects?: Array<Pick<BackedUpProject, "id" | "name" | "ownerId">>;
  plugins?: BackedUpPlugin[];
  agents?: Array<Pick<BackedUpAgent, "projectId" | "agentId" | "name">>;
  traces?: Array<{ projectId: string; agentId: string; sessions: string[] }>;
}

/**
 * What one item would do here: `add` what is missing, `replace` what is already here (acted on
 * only when the person chose Replace; kept otherwise), or `skip` it, saying why.
 */
export type PlanAction = "add" | "replace" | "skip";

export interface PlannedProject {
  id: string;
  name: string;
  action: PlanAction;
  /** `other_owner`: a member's Project, which an admin cannot create; its owner creates it first. */
  reason?: "other_owner" | "invalid_id";
}

export interface PlannedPlugin {
  name: string;
  version: string;
  action: "add" | "skip";
  reason?: "present" | "other_version" | "needs_file" | "linked" | "projects_missing";
  /** The version installed here, when another one is. */
  installedVersion?: string;
  /** The host installs to make: one per Project to install it through. */
  installs: Array<{ projectId: string; specifier: string }>;
}

export interface PlannedAgent {
  projectId: string;
  agentId: string;
  name: string;
  action: PlanAction;
  reason?: "project_missing";
}

export interface PlannedTraces {
  projectId: string;
  agentId: string;
  action: "add" | "skip";
  reason?: "agent_missing";
  /** Session ids already in this install: the client does not send them. */
  present: string[];
}

/** The plan route's answer: each item of the request, as it would go here. */
export interface RestorePlan {
  projects?: PlannedProject[];
  plugins?: PlannedPlugin[];
  agents?: PlannedAgent[];
  traces?: PlannedTraces[];
}

/** What is left to the person after one item was restored. */
export type RestoreTodo =
  | { kind: "api_keys"; projectId: string; keys: string[] }
  | { kind: "default_workspace"; projectId: string }
  | { kind: "vault"; projectId: string; agentId: string; keys: string[] }
  | { kind: "schedules_off"; projectId: string; agentId: string; count: number };

/** POST /api/admin/backup/restore/projects and …/agent-state. */
export interface RestoreOutcome {
  result: "added" | "replaced" | "skipped";
  reason?: string;
  todo: RestoreTodo[];
}

/** POST /api/admin/backup/restore/projects. */
export interface RestoreProjectRequest {
  project: BackedUpProject;
  /** `projects/<id>/config.toml` as the file holds it. */
  config: string;
}

/** POST /api/admin/backup/restore/agent-state. */
export interface RestoreAgentRequest {
  agent: BackedUpAgent;
  /** `agent-state/<projectId>/<agentId>.zip`, in base64. */
  dataBase64: string;
  /** Replace the State of an Agent that is already here (a snapshot of it is taken first). */
  replace: boolean;
}

/** One Trace file of a restored Session. */
export interface RestoredTraceFile {
  date: string;
  index: number;
  body: string;
}

/** POST /api/admin/backup/restore/traces. */
export interface RestoreTracesRequest {
  projectId: string;
  agentId: string;
  sessions: Array<{ sessionId: string; files: RestoredTraceFile[] }>;
}

/** The traces route's answer: how many Sessions landed, and those already here. */
export interface RestoreTracesOutcome {
  imported: number;
  skipped: string[];
}

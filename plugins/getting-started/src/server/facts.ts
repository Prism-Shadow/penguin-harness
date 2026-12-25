/**
 * The facts a step is ticked from, each read from what the server already keeps. Nothing here
 * knows whether the guide's button was pressed.
 *
 * What a person did is told by who a Session acts for (`SessionDrivers`): whoever last started a
 * run in it, else its Project's owner. Apps and self-evolution records carry no person, so any in
 * a Project the user may open counts.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type {
  Access,
  AgentConfig,
  DataLayout,
  PluginLibrary,
  ProjectModels,
  SessionActivity,
  SessionDrivers,
  SessionIndex,
  SessionRow,
  MessagingBindings,
  Workbenches,
} from "@prismshadow/penguin-server/plugin";
import type { EvolveOutcome } from "../types.js";
import { outcomeOf } from "./state.js";

export interface FactSources {
  access: Pick<Access, "accessibleProjectIds" | "find">;
  models: Pick<ProjectModels, "getModels">;
  sessions: Pick<SessionIndex, "listByProject" | "findById">;
  drivers: Pick<SessionDrivers, "driverOf">;
  activity: Pick<SessionActivity, "sessionInUse">;
  bindings: Pick<MessagingBindings, "listAll">;
  workbenches: Pick<Workbenches, "appCenter">;
  library: Pick<PluginLibrary, "get" | "list" | "preinstalled" | "defaultInstalled">;
  agentConfig: Pick<AgentConfig, "isBuiltinAgent">;
  layout: Pick<DataLayout, "agentsDir" | "agentDir" | "agentStateDir" | "snapshotsDir">;
}

/** An app of a Project's App Center, and what it is to this guide. */
export interface AppFact {
  projectId: string;
  agentId: string;
  workbenchId: string;
  title: string;
  titleZh?: string;
  plugin?: string;
  /**
   * `shipped`: the product put it there; `installed`: a person chose it; `made`: an Agent or a
   * person wrote it.
   */
  origin: "shipped" | "installed" | "made";
}

/** The Projects the user owns: the ones whose models and messaging they may set. */
export function ownedProjects(sources: FactSources, userId: string): string[] {
  return sources.access
    .accessibleProjectIds(userId)
    .filter((projectId) => sources.access.find(userId, projectId)?.role === "owner");
}

/** Whether one of the user's own Projects has a default chat model with a key behind it. */
export async function hasUsableModel(sources: FactSources, userId: string): Promise<boolean> {
  for (const projectId of ownedProjects(sources, userId)) {
    const { defaultModel, models } = await sources.models.getModels(projectId);
    if (defaultModel === undefined) continue;
    const row = models.find(
      (m) => m.provider === defaultModel.provider && m.modelId === defaultModel.modelId,
    );
    if (row === undefined) continue;
    if (
      row.credential?.apiKeyMasked ||
      row.envKeyMasked ||
      (row.effective !== undefined && row.effective.apiKeySource !== "none")
    ) {
      return true;
    }
  }
  return false;
}

/** The support Agent comes with this plugin, which no other Agent is given. */
export const SUPPORT_PLUGIN = "penguin-support";

/** A conversation a person has: not an API run's, an organization's or an app's. */
const isConversation = (row: SessionRow): boolean =>
  row.hasTrace === true && (row.client == null || row.client === "web" || row.client === "cli");

/** Whether the user has sent a message in some conversation. */
export function hasSentMessage(sources: FactSources, userId: string): boolean {
  return sources.access
    .accessibleProjectIds(userId)
    .some((projectId) =>
      sources.sessions
        .listByProject(projectId)
        .some((row) => isConversation(row) && sources.drivers.driverOf(row.sessionId) === userId),
    );
}

/** The user's latest conversation in a Project, the one a messaging app would be bound to. */
export function latestConversation(
  sources: FactSources,
  userId: string,
  projectId: string,
): string | null {
  const rows = sources.sessions
    .listByProject(projectId)
    .filter((row) => isConversation(row) && !row.archivedAt)
    .sort((a, b) => (a.lastActiveAt < b.lastActiveAt ? 1 : -1));
  return rows.find((row) => sources.drivers.driverOf(row.sessionId) === userId)?.sessionId ?? null;
}

/** Whether a messaging app is connected to a conversation of a Project the user owns. */
export function hasMessaging(sources: FactSources, userId: string): boolean {
  const owned = new Set(ownedProjects(sources, userId));
  return sources.bindings
    .listAll()
    .some(
      (binding) =>
        binding.enabled && owned.has(sources.sessions.findById(binding.sessionId)?.projectId ?? ""),
    );
}

async function subfolders(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
}

/** The record a finished self-evolution run leaves beside its Agent's snapshots. */
const EVOLVE_RECORD = /^evolve-.+\.json$/;

/**
 * The user's most recently finished self-evolution run, whatever it came to: its outcome, or null
 * for a record that names none this version knows. Undefined when none has finished.
 */
export async function finishedEvolution(
  sources: FactSources,
  userId: string,
): Promise<EvolveOutcome | null | undefined> {
  let latest: { at: number; outcome: EvolveOutcome | null } | undefined;
  for (const projectId of sources.access.accessibleProjectIds(userId)) {
    for (const agentId of await subfolders(sources.layout.agentsDir(projectId))) {
      const dir = sources.layout.snapshotsDir(projectId, agentId);
      for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
        if (!EVOLVE_RECORD.test(name)) continue;
        const file = path.join(dir, name);
        try {
          const at = (await fs.stat(file)).mtimeMs;
          if (latest !== undefined && at <= latest.at) continue;
          const record: unknown = JSON.parse(await fs.readFile(file, "utf8"));
          latest = { at, outcome: outcomeOf((record as { outcome?: unknown } | null)?.outcome) };
        } catch {
          // A record being written right now is read whole the next time.
        }
      }
    }
  }
  return latest?.outcome;
}

/** What a run holds its Agent with, naming its Session; gone once the run is over. */
const EVOLVE_LOCK = "evolve.lock";

/**
 * The conversation a self-evolution run is going on in. One whose Session is no longer at work (a
 * crash, a stop) left its lock behind and is not running.
 */
export async function runningEvolution(
  sources: FactSources,
  userId: string,
): Promise<string | null> {
  for (const projectId of sources.access.accessibleProjectIds(userId)) {
    for (const agentId of await subfolders(sources.layout.agentsDir(projectId))) {
      const lock: unknown = await fs
        .readFile(path.join(sources.layout.agentDir(projectId, agentId), EVOLVE_LOCK), "utf8")
        .then((raw) => JSON.parse(raw) as unknown)
        .catch(() => null);
      const session = (lock as { session?: unknown } | null)?.session;
      if (typeof session === "string" && sources.activity.sessionInUse(session)) return session;
    }
  }
  return null;
}

/** Every app of the user's Projects, the ones kept off the App Center included. */
export async function appsOf(sources: FactSources, userId: string): Promise<AppFact[]> {
  const preinstalled = new Set(sources.library.preinstalled().map((p) => p.name));
  const everywhere = new Set(sources.library.defaultInstalled().map((p) => p.name));
  const apps: AppFact[] = [];
  for (const projectId of sources.access.accessibleProjectIds(userId)) {
    const shortcuts = [
      ...(await sources.workbenches.appCenter(projectId)),
      ...(await sources.workbenches.appCenter(projectId, true)),
    ];
    for (const { agentId, workbenchId, title, titleZh, plugin } of shortcuts) {
      const shipped =
        plugin !== undefined &&
        (everywhere.has(plugin) ||
          // On the support Agent of the first Project, which is no built-in one.
          plugin === SUPPORT_PLUGIN ||
          (preinstalled.has(plugin) &&
            (await sources.agentConfig.isBuiltinAgent(projectId, agentId))));
      apps.push({
        projectId,
        agentId,
        workbenchId,
        title,
        ...(titleZh !== undefined ? { titleZh } : {}),
        ...(plugin !== undefined ? { plugin } : {}),
        origin: plugin === undefined ? "made" : shipped ? "shipped" : "installed",
      });
    }
  }
  return apps;
}

/** Keys of an app's package.json the server rewrites itself, so they say nothing of a person's change. */
function withoutServerKeys(source: string): string {
  try {
    const pkg = JSON.parse(source) as { penguin?: { version?: unknown; appCenter?: unknown } };
    if (pkg.penguin !== undefined) {
      delete pkg.penguin.version;
      const { appCenter } = pkg.penguin;
      if (appCenter !== null && typeof appCenter === "object") {
        delete (appCenter as { show?: unknown }).show;
        // The switch adds the whole key to an app that declares none.
        if (Object.keys(appCenter).length === 0) delete pkg.penguin.appCenter;
      }
    }
    return JSON.stringify(pkg);
  } catch {
    return source;
  }
}

/**
 * Whether an app a plugin put on an Agent was changed there: some source file no longer reads as
 * the plugin's. Told only while the library still has the version that was installed; against
 * another version, a difference would be the update's.
 */
export async function wasChanged(sources: FactSources, app: AppFact): Promise<boolean> {
  if (app.plugin === undefined) return false;
  const plugin = sources.library.get(app.plugin);
  const shipped = plugin?.workbenches?.find((w) => w.name === app.workbenchId);
  if (plugin === undefined || shipped === undefined) return false;
  const dir = path.join(
    sources.layout.agentStateDir(app.projectId, app.agentId),
    "workbenches",
    app.workbenchId,
  );
  const receipt = await fs
    .readFile(path.join(dir, ".plugin.json"), "utf8")
    .then((raw) => JSON.parse(raw) as { version?: unknown; pluginVersion?: unknown })
    .catch(() => null);
  if (receipt?.version !== shipped.version || receipt.pluginVersion !== plugin.version)
    return false;
  for (const [rel, source] of Object.entries(shipped.files)) {
    const now = await fs.readFile(path.join(dir, rel), "utf8").catch(() => null);
    if (now === null) return true;
    if (now === source) continue;
    if (rel === "package.json" && withoutServerKeys(now) === withoutServerKeys(source)) continue;
    return true;
  }
  return false;
}

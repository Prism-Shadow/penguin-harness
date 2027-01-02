/**
 * The facts a step is ticked from, each read from what the server already keeps. Nothing here
 * knows whether the guide's button was pressed.
 *
 * What a person did is told by who a Session acts for (`SessionDrivers`): whoever last started a
 * run in it, else its Project's owner. Apps carry no person, so any in a Project the user may open
 * counts.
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
  layout: Pick<DataLayout, "agentDir" | "agentStateDir">;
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

/** The Self-Evolution Workbench, known by its plugin's name alone. */
export const EVOLVE_PLUGIN = "rsi-workbench";

/** The tasks that score an Agent, and that improve it, as the Workbench records them. */
const EVOLVE_KINDS: readonly unknown[] = ["evaluate", "optimize"];

/** What the Workbench's own state document lists of the tasks started from it. */
async function workbenchTasks(
  sources: FactSources,
  app: AppFact,
): Promise<{ sessionId: string; kind: string }[]> {
  const file = path.join(
    sources.layout.agentStateDir(app.projectId, app.agentId),
    "workbenches",
    app.workbenchId,
    "state.json",
  );
  const state = await fs
    .readFile(file, "utf8")
    .then((raw) => JSON.parse(raw) as { tasks?: unknown } | null)
    .catch(() => null);
  return Array.isArray(state?.tasks)
    ? state.tasks.filter(
        (task: { sessionId?: unknown; kind?: unknown } | null) =>
          typeof task?.sessionId === "string" && EVOLVE_KINDS.includes(task.kind),
      )
    : [];
}

/**
 * The self-evolution the user started in the Workbench: `running` is the conversation an
 * evaluation or optimization is going on in; `done` says an optimization has come to rest with
 * none at work, whatever it scored. An evaluation alone improves nothing and is not done.
 */
export async function selfEvolution(
  sources: FactSources,
  userId: string,
  apps: readonly AppFact[],
): Promise<{ done: boolean; running?: string }> {
  let done = false;
  for (const app of apps.filter((a) => a.plugin === EVOLVE_PLUGIN)) {
    for (const { sessionId, kind } of await workbenchTasks(sources, app)) {
      if (sources.drivers.driverOf(sessionId) !== userId) continue;
      if (sources.activity.sessionInUse(sessionId)) return { done: false, running: sessionId };
      if (kind === "optimize" && sources.sessions.findById(sessionId)?.hasTrace) done = true;
    }
  }
  return { done };
}

/** The Benchmark the Workbench brings to try it with. */
const EXAMPLE_BENCHMARK = "example-benchmark";

/**
 * The example's address inside the Workbench, or undefined once the user removed it. The
 * Workbench writes it the first time it opens, so its absence counts only after that.
 */
export async function exampleBenchmark(
  sources: FactSources,
  app: AppFact,
): Promise<string | undefined> {
  const data = path.join(
    sources.layout.agentDir(app.projectId, app.agentId),
    "app",
    "data",
    app.workbenchId,
  );
  const there = (name: string) =>
    fs.stat(path.join(data, name)).then(
      () => true,
      () => false,
    );
  return (await there(EXAMPLE_BENCHMARK)) || !(await there(".seeded"))
    ? `/${EXAMPLE_BENCHMARK}`
    : undefined;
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

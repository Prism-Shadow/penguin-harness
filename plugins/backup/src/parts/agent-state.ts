/**
 * The Agent State part: each Agent's package as the host's own export makes it (`exportAgent`,
 * scheduled tasks included, no conversations): its instructions, Skills, hooks, Memory, apps with
 * their data, and scheduled tasks. The vault's values never travel; its key names do, beside the
 * package, so the restore can say what to enter again. The system Agent is skipped (the host
 * refuses to export or overwrite it). An Agent past the host's package caps cannot go through the
 * host's import, so it is left out and named in the summary.
 *
 * The restore swaps the package in through the host's doors, as the host's import route does:
 * - a free id: `AgentLifecycle.createAgent` with the package, listed at once;
 * - a taken id, only when the person chose Replace: the snapshot import, which first saves the
 *   State it replaces as a snapshot and keeps the Agent's conversations, vault and API keys,
 *   while the Agent's apps let go of their folders.
 * Either way its scheduled tasks arrive switched off (./schedules-off.ts).
 */
import { HttpError, isHttpError } from "@prismshadow/penguin-server/plugin";
import type {
  AgentConfig,
  AgentLifecycle,
  DataLayout,
  Projects,
  SessionIndex,
  Snapshots,
  TraceIndex,
  TraceIndexStore,
  Workbenches,
} from "@prismshadow/penguin-server/plugin";
import { exportAgent } from "@prismshadow/penguin-library-agent/agent-export";
import { MAX_PACKAGE_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";
import { ensureWorkbenchLinkTarget } from "@prismshadow/penguin-library-workbench/migrate-state";
import type {
  BackedUpAgent,
  BackupSummary,
  PlannedAgent,
  RestoreAgentRequest,
  RestoreOutcome,
  RestorePlanRequest,
  RestoreTodo,
} from "../types.js";
import { entryName } from "../format/format.js";
import type { TarGzWriter } from "../format/tar-write.js";
import { schedulesOff } from "./schedules-off.js";

export interface AgentStatePartDeps {
  layout: Pick<DataLayout, "root" | "agentDir">;
  projects: Pick<Projects, "listAll" | "findById">;
  agents: Pick<AgentLifecycle, "listAgents" | "takenAgentIds" | "createAgent">;
  agentConfig: Pick<AgentConfig, "isSystemAgent" | "getVault" | "requireExists">;
  snapshots: Snapshots;
  workbenches: Pick<Workbenches, "whileReleased">;
  traceIndex: TraceIndex;
  traceStore: TraceIndexStore;
  sessions: SessionIndex;
  log: (line: string) => void;
}

export async function writeAgentState(
  deps: AgentStatePartDeps,
  tar: TarGzWriter,
  summary: BackupSummary,
): Promise<void> {
  const exportDeps = {
    root: deps.layout.root(),
    traceIndex: deps.traceIndex,
    traceStore: deps.traceStore,
    sessions: deps.sessions,
  };
  let count = 0;
  const projectIds = deps.projects
    .listAll()
    .map((row) => row.projectId)
    .sort();
  for (const projectId of projectIds) {
    // The host's list moves an Agent's workbenches into its State first, as its export route does.
    const agents = await deps.agents.listAgents(projectId).catch(() => []);
    for (const { agentId, name } of agents) {
      if (await deps.agentConfig.isSystemAgent(projectId, agentId).catch(() => true)) continue;
      let zip: Uint8Array;
      try {
        zip = await exportAgent(exportDeps, projectId, agentId, { schedules: "1" });
      } catch (err) {
        const reason = isHttpError(err) && err.status === 413 ? "too_large" : "unreadable";
        if (reason === "unreadable") {
          deps.log(`[backup] ${projectId}/${agentId} could not be read: ${String(err)}`);
        }
        summary.leftOut.push({ part: "agent-state", projectId, agentId, reason });
        continue;
      }
      const vaultKeys = await deps.agentConfig
        .getVault(projectId, agentId)
        .then((vault) => vault.entries.map((entry) => entry.key))
        .catch(() => []);
      const agent: BackedUpAgent = { projectId, agentId, name: name ?? agentId, vaultKeys };
      await tar.addJson(entryName.agent(projectId, agentId), agent);
      await tar.addBuffer(entryName.agentPackage(projectId, agentId), zip);
      count += 1;
    }
  }
  summary.counts.agents = count;
}

/**
 * What each Agent would do here. `createdProjects` are the Projects an earlier part of the same
 * restore creates: their Agents count as `add`.
 */
export async function planAgents(
  deps: AgentStatePartDeps,
  wanted: NonNullable<RestorePlanRequest["agents"]>,
  createdProjects: ReadonlySet<string>,
): Promise<PlannedAgent[]> {
  const taken = new Map<string, Set<string>>();
  const takenIn = async (projectId: string) => {
    let ids = taken.get(projectId);
    if (ids === undefined) {
      ids = new Set(await deps.agents.takenAgentIds(projectId).catch(() => []));
      taken.set(projectId, ids);
    }
    return ids;
  };
  const out: PlannedAgent[] = [];
  for (const { projectId, agentId, name } of wanted) {
    const item = { projectId, agentId, name };
    if (deps.projects.findById(projectId) !== null) {
      const action = (await takenIn(projectId)).has(agentId) ? "replace" : "add";
      out.push({ ...item, action });
    } else if (createdProjects.has(projectId)) {
      out.push({ ...item, action: "add" });
    } else {
      out.push({ ...item, action: "skip", reason: "project_missing" });
    }
  }
  return out;
}

export async function restoreAgent(
  deps: AgentStatePartDeps,
  req: RestoreAgentRequest,
): Promise<RestoreOutcome> {
  const { projectId, agentId } = req.agent;
  if (deps.projects.findById(projectId) === null) {
    return { result: "skipped", reason: "project_missing", todo: [] };
  }
  const raw = Buffer.from(req.dataBase64, "base64");
  if (raw.byteLength === 0) throw new HttpError(400, "bad_request", "The Agent package is empty.");
  if (raw.byteLength > MAX_PACKAGE_BYTES) {
    throw new HttpError(413, "archive_too_large", "The Agent package is past the import's cap.");
  }
  const { bytes, count } = schedulesOff(raw, agentId);
  const pkg = { bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  let result: RestoreOutcome["result"];
  if (!(await deps.agents.takenAgentIds(projectId)).includes(agentId)) {
    await deps.agents.createAgent(projectId, agentId, { archive: pkg });
    result = "added";
  } else if (!req.replace) {
    return { result: "skipped", reason: "present", todo: [] };
  } else {
    await deps.agentConfig.requireExists(projectId, agentId);
    if (await deps.agentConfig.isSystemAgent(projectId, agentId)) {
      return { result: "skipped", reason: "system_agent", todo: [] };
    }
    // The host's list moves workbenches still in an older layout into the State first, so the
    // snapshot taken before the swap holds them.
    await deps.agents.listAgents(projectId);
    await deps.workbenches.whileReleased(projectId, agentId, async () => {
      await deps.snapshots.importArchive(projectId, agentId, pkg, { preSnapshot: true });
      // A State without workbenches would leave the old place's link leading nowhere.
      await ensureWorkbenchLinkTarget(deps.layout.agentDir(projectId, agentId));
    });
    result = "replaced";
  }
  const todo: RestoreTodo[] = [];
  if (req.agent.vaultKeys.length > 0) {
    todo.push({ kind: "vault", projectId, agentId, keys: req.agent.vaultKeys });
  }
  if (count > 0) todo.push({ kind: "schedules_off", projectId, agentId, count });
  return { result, todo };
}

/**
 * The Session traces part: every Trace file of every Agent, as written, grouped by Session. A
 * conversation still running is read up to its size when it was listed. The index rows are not
 * carried: the import rebuilds them from the Trace's own head, title included.
 *
 * The restore lands Sessions through the host's one path for that (`Traces.importSessions`, as an
 * Agent package's import does): it writes the shards, registers them, and adds the Session as a
 * conversation of the Agent; a Session id this install already has anywhere is skipped. So a
 * restore only adds, never overwrites, and running it twice changes nothing. What landed is
 * archived at once: a restored conversation is a record to read, found in Archived chats.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { isValidId } from "@prismshadow/penguin-core/plugin";
import { formatTraceFileName } from "@prismshadow/penguin-core/state-files";
import { HttpError, badRequest } from "@prismshadow/penguin-server/plugin";
import type {
  AgentConfig,
  AgentLifecycle,
  Clock,
  DataLayout,
  Projects,
  SessionIndex,
  TraceIndex,
  TraceIndexStore,
  Traces,
} from "@prismshadow/penguin-server/plugin";
import type {
  BackupSummary,
  PlannedTraces,
  RestorePlanRequest,
  RestoreTracesOutcome,
  RestoreTracesRequest,
} from "../types.js";
import { entryName } from "../format/format.js";
import type { TarGzWriter } from "../format/tar-write.js";

export interface TracesPartDeps {
  layout: Pick<DataLayout, "tracesDir">;
  projects: Pick<Projects, "listAll" | "findById">;
  agents: Pick<AgentLifecycle, "listAgents">;
  agentConfig: Pick<AgentConfig, "exists">;
  traceIndex: Pick<TraceIndex, "reconcileAgent">;
  traceStore: Pick<TraceIndexStore, "listFilesByAgent" | "listFilesBySession">;
  sessions: Pick<SessionIndex, "findById" | "setListing">;
  traces: Pick<Traces, "importSessions">;
  clock: Clock;
}

/** A Session id this install could have minted, as an Agent package's import accepts it. */
export const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The most Sessions one restore request carries. */
export const SESSIONS_PER_REQUEST = 1000;

export async function writeTraces(
  deps: TracesPartDeps,
  tar: TarGzWriter,
  summary: BackupSummary,
): Promise<void> {
  const sessions = new Set<string>();
  const projectIds = deps.projects
    .listAll()
    .map((row) => row.projectId)
    .sort();
  for (const projectId of projectIds) {
    const agents = await deps.agents.listAgents(projectId).catch(() => []);
    for (const { agentId } of agents) {
      await deps.traceIndex.reconcileAgent(projectId, agentId).catch(() => undefined);
      const dir = deps.layout.tracesDir(projectId, agentId);
      const files = [...deps.traceStore.listFilesByAgent(projectId, agentId)].sort(
        (a, b) =>
          a.sessionId.localeCompare(b.sessionId) ||
          a.date.localeCompare(b.date) ||
          a.fileIndex - b.fileIndex,
      );
      for (const f of files) {
        if (!SESSION_ID.test(f.sessionId) || !DATE.test(f.date)) continue;
        const file = path.join(dir, f.date, formatTraceFileName(f.sessionId, f.fileIndex));
        const st = await fs.stat(file).catch(() => null);
        if (st === null || !st.isFile()) continue;
        const name = entryName.trace(projectId, agentId, f.sessionId, f.date, f.fileIndex);
        await tar.addFile(name, file, st.size, st.mtime);
        sessions.add(f.sessionId);
      }
    }
  }
  summary.counts.sessions = sessions.size;
}

/**
 * What each Agent's conversations would do here: skipped when the Agent is neither here nor added
 * by an earlier part of the same restore (`createdAgents`, as `<projectId>/<agentId>`), with the
 * Session ids already in this install, which the client does not send.
 */
export async function planTraces(
  deps: TracesPartDeps,
  wanted: NonNullable<RestorePlanRequest["traces"]>,
  createdAgents: ReadonlySet<string>,
): Promise<PlannedTraces[]> {
  const out: PlannedTraces[] = [];
  for (const { projectId, agentId, sessions } of wanted) {
    const indexed =
      deps.projects.findById(projectId) !== null &&
      (await deps.agentConfig.exists(projectId, agentId).catch(() => false));
    if (!indexed && !createdAgents.has(`${projectId}/${agentId}`)) {
      out.push({ projectId, agentId, action: "skip", reason: "agent_missing", present: [] });
      continue;
    }
    const present = sessions.filter(
      (id) =>
        deps.sessions.findById(id) !== null ||
        (indexed && deps.traceStore.listFilesBySession(projectId, agentId, id).length > 0),
    );
    out.push({ projectId, agentId, action: "add", present });
  }
  return out;
}

/** The request's Sessions, checked as an Agent package's Trace files are. */
function checkSessions(req: RestoreTracesRequest): RestoreTracesRequest["sessions"] {
  if (!Array.isArray(req.sessions) || req.sessions.length > SESSIONS_PER_REQUEST) {
    throw badRequest(`sessions must be a list of at most ${SESSIONS_PER_REQUEST} Sessions.`);
  }
  for (const s of req.sessions) {
    if (typeof s?.sessionId !== "string" || !SESSION_ID.test(s.sessionId)) {
      throw badRequest("A Session id is not one this install could have made.");
    }
    if (!Array.isArray(s.files) || s.files.length === 0) {
      throw badRequest(`Session ${s.sessionId} has no Trace files.`);
    }
    for (const f of s.files) {
      if (
        typeof f?.date !== "string" ||
        !DATE.test(f.date) ||
        !Number.isInteger(f.index) ||
        f.index < 1 ||
        f.index > 999_999 ||
        typeof f.body !== "string"
      ) {
        throw badRequest(`Session ${s.sessionId} has a Trace file that is not one.`);
      }
    }
  }
  return req.sessions;
}

export async function restoreTraces(
  deps: TracesPartDeps,
  req: RestoreTracesRequest,
): Promise<RestoreTracesOutcome> {
  const { projectId, agentId } = req;
  if (
    !isValidId(projectId) ||
    !isValidId(agentId) ||
    deps.projects.findById(projectId) === null ||
    !(await deps.agentConfig.exists(projectId, agentId))
  ) {
    throw new HttpError(404, "agent_not_found", "That Agent is not on this server.");
  }
  const sessions = checkSessions(req);
  const landed = await deps.traces.importSessions(projectId, agentId, sessions);
  const skipped = new Set(landed.skipped);
  const imported = sessions.map((s) => s.sessionId).filter((id) => !skipped.has(id));
  if (imported.length > 0) {
    deps.sessions.setListing(imported, "archived", deps.clock.now().toISOString());
  }
  return landed;
}

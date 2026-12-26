/**
 * The Projects besides the current one, for the palette: their names and their Agents, by which
 * their conversations are asked for too, and the latest of those conversations.
 */
import { useEffect, useMemo, useState } from "react";
import type {
  AgentSummary,
  SessionBatchResult,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { isConversationAgent } from "../../lib/builtin-agents";
import { BATCH_MAX, chunks } from "../../lib/palette/palette-match";
import { inPlaceProject, type PalettePlace } from "../../lib/palette/palette-types";
import { projectDisplayName, useProject } from "../../state/project";

export interface OtherProject {
  projectId: string;
  name: string;
  agents: AgentSummary[];
}

/** Each other Project's Agent list, read once a minute at most: the palette opens many times a day. */
interface OtherAgents {
  at: number;
  read: Promise<AgentSummary[]>;
  agents?: readonly AgentSummary[];
}
const otherAgents = new Map<string, OtherAgents>();
const OTHER_AGENTS_TTL_MS = 60_000;

function readOtherAgents(projectId: string): Promise<AgentSummary[]> {
  const held = otherAgents.get(projectId);
  if (held !== undefined && Date.now() - held.at < OTHER_AGENTS_TTL_MS) return held.read;
  const read = api
    .listAgents(projectId, null)
    .then((res) => res.agents.filter(isConversationAgent))
    .catch(() => []);
  const reading: OtherAgents = { at: Date.now(), read };
  otherAgents.set(projectId, reading);
  void read.then((agents) => (reading.agents = agents));
  return read;
}

/**
 * How many of the latest conversations each other Project's Agent is asked for while nothing is
 * typed: a few are listed, and among them are those under way, which were active lately.
 */
export const OTHER_LATEST = 10;

/** Two groups list from one answer: asked for within this time, the second gets the first's. */
const SAME_ANSWER_MS = 2_000;
/** How long an answer stays good enough to begin the next opening with. */
const REMEMBER_MS = 10 * 60_000;

interface Latest {
  at: number;
  key: string;
  read: Promise<SessionBatchResult[]>;
  results?: SessionBatchResult[];
}
/** By Project: the last read, and the last one that was answered. */
const reads = new Map<string, Latest>();
const answered = new Map<string, Latest>();

/** Another Project's latest conversations, `limit` an Agent. */
export function readLatest(
  projectId: string,
  agentIds: readonly string[],
  limit: number,
): Promise<SessionBatchResult[]> {
  const key = `${limit}\n${agentIds.join(",")}`;
  const held = reads.get(projectId);
  if (held?.key === key && Date.now() - held.at < SAME_ANSWER_MS) return held.read;
  const read = Promise.all(
    chunks(agentIds, BATCH_MAX).map((ids) =>
      api.batchSessions(
        projectId,
        ids.map((agentId) => ({
          agentId,
          limit,
          order: "activity",
          category: "active",
          withCounts: true,
        })),
        null,
      ),
    ),
  ).then((answers) => answers.flatMap((a) => a.results));
  const latest: Latest = { at: Date.now(), key, read };
  reads.set(projectId, latest);
  read.then(
    (results) => {
      if (reads.get(projectId) === latest) answered.set(projectId, { ...latest, results });
    },
    // Asked for again it is asked anew.
    () => {
      if (reads.get(projectId) === latest) reads.delete(projectId);
    },
  );
  return read;
}

/** A Project's Agents as last read, for the names in what is remembered. */
export const rememberedAgents = (projectId: string): readonly AgentSummary[] =>
  otherAgents.get(projectId)?.agents ?? [];

/** What the last opening learned of a Project's conversations, to begin this one with. */
export function rememberedLatest(projectId: string): readonly SessionInfo[] {
  const last = answered.get(projectId);
  if (last?.results === undefined || Date.now() - last.at > REMEMBER_MS) return [];
  return last.results.flatMap((r) => (r.ok ? r.sessions : []));
}

/** Another account signs in: nothing of this one's is kept. */
export function forgetOtherProjects(): void {
  otherAgents.clear();
  reads.clear();
  answered.clear();
}

/**
 * The Projects other than the current one that the place takes in, with their Agents on this
 * server; none while the place is the current Project or one machine (a machine is asked about
 * the current Project only). Read once the panel is up, beside the current Project's local rows:
 * `pending` until then, so that a list without them is not taken for the whole of it.
 */
export function useOtherProjects(
  place: PalettePlace,
  ready: boolean,
): { others: readonly OtherProject[]; pending: boolean } {
  const { projects, currentProject } = useProject();
  const currentId = currentProject?.projectId ?? null;
  const wanted = useMemo(
    () =>
      !ready || (place.machine !== null && place.machine !== "all")
        ? []
        : projects.filter((p) => p.projectId !== currentId && inPlaceProject(place, p.projectId)),
    [projects, currentId, place, ready],
  );
  const key = wanted.map((p) => p.projectId).join("\n");
  const [held, setHeld] = useState<{ key: string; list: OtherProject[] }>({ key: "", list: [] });
  useEffect(() => {
    if (key === "") return;
    let live = true;
    void Promise.all(
      wanted.map(async (p) => ({
        projectId: p.projectId,
        name: projectDisplayName(p),
        agents: await readOtherAgents(p.projectId),
      })),
    ).then((list) => {
      if (live) setHeld({ key, list });
    });
    return () => {
      live = false;
    };
  }, [key]);
  if (key === "") return NO_OTHERS;
  return held.key === key ? { others: held.list, pending: false } : THEY_WAIT;
}
const NONE: readonly OtherProject[] = [];
const NO_OTHERS = { others: NONE, pending: false };
const THEY_WAIT = { others: NONE, pending: true };

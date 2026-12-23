/**
 * The Projects besides the current one, for the palette: their names and their Agents, by which
 * their conversations are asked for too.
 */
import { useEffect, useMemo, useState } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import * as api from "../../api/endpoints";
import { isConversationAgent } from "../../lib/builtin-agents";
import { inPlaceProject, type PalettePlace } from "../../lib/palette/palette-types";
import { projectDisplayName, useProject } from "../../state/project";

export interface OtherProject {
  projectId: string;
  name: string;
  agents: AgentSummary[];
}

/** Each other Project's Agent list, read once a minute at most: the palette opens many times a day. */
const otherAgents = new Map<string, { at: number; read: Promise<AgentSummary[]> }>();
const OTHER_AGENTS_TTL_MS = 60_000;

function readOtherAgents(projectId: string): Promise<AgentSummary[]> {
  const held = otherAgents.get(projectId);
  if (held !== undefined && Date.now() - held.at < OTHER_AGENTS_TTL_MS) return held.read;
  const read = api
    .listAgents(projectId, null)
    .then((res) => res.agents.filter(isConversationAgent))
    .catch(() => []);
  otherAgents.set(projectId, { at: Date.now(), read });
  return read;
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

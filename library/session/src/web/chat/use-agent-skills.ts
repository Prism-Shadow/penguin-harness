/**
 * The Skills installed on an Agent and those in `workspace`, as a composer offers them (its skills
 * dropdown and slash menu): read from the machine the Agent lives on (`machineId`; null for this
 * server). A Session on a machine runs that machine's Agent, and this server's Agent of the same
 * id is another Agent with its own Skills.
 *
 * On a change of Agent or machine the list is cleared first, then read again. On a change of the
 * Workspace alone it stays until the answer is there: the composer drops the selected Skills that
 * are not in the list, and the Agent's own are the same in every Workspace. Clearing keeps the
 * same array when it is already empty: a new reference on the first render would fire the
 * composer's pruning effect and drop a skill preselected by a quick invoke. An answer to a
 * previous question is dropped, and a read that fails reads as no Skills. `loaded` says the read
 * for the current Agent settled, either way, for a caller that must wait for it (the draft's
 * example task pins `[use_skills]` only once it knows).
 */
import { useEffect, useState } from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import { api } from "@prismshadow/penguin-web/internal";

export function useAgentSkills(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
  workspace?: string,
): { skills: SkillMetadataItem[]; loaded: boolean } {
  const [skills, setSkills] = useState<SkillMetadataItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const clear = () => setSkills((prev) => (prev.length > 0 ? [] : prev));
  useEffect(clear, [projectId, agentId, machineId]);
  useEffect(() => {
    setLoaded(false);
    if (!projectId || !agentId) return;
    let cancelled = false;
    api
      .getAgentSkills(projectId, agentId, machineId, workspace)
      .then((res) => {
        if (!cancelled) setSkills(res.skills);
      })
      .catch(() => {
        if (!cancelled) clear();
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId, workspace]);
  return { skills, loaded };
}

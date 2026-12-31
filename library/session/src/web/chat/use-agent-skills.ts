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
 *
 * `workspaceSkills` is what the repository itself brings, to ask about once; the list holds those
 * only after a yes, and is read again after every answer.
 */
import { useEffect, useState } from "react";
import type { SkillMetadataItem, WorkspaceSkills } from "@prismshadow/penguin-library-plugin/types";
import { api, toastApiError } from "@prismshadow/penguin-web/internal";

/** What the open repository brings, and the person's answer to it. */
export interface WorkspaceSkillsOffer extends WorkspaceSkills {
  /** Resolves to false when the answer could not be kept (the reason is toasted). */
  answer: (trusted: boolean) => Promise<boolean>;
}

export function useAgentSkills(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
  workspace?: string,
): { skills: SkillMetadataItem[]; loaded: boolean; workspaceSkills: WorkspaceSkillsOffer | null } {
  const [skills, setSkills] = useState<SkillMetadataItem[]>([]);
  const [found, setFound] = useState<(WorkspaceSkills & { workspace: string }) | null>(null);
  const [answers, setAnswers] = useState(0);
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
        if (cancelled) return;
        setSkills(res.skills);
        setFound(workspace && res.workspaceSkills ? { ...res.workspaceSkills, workspace } : null);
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
  }, [projectId, agentId, machineId, workspace, answers]);
  const answer = async (trusted: boolean): Promise<boolean> => {
    try {
      await api.putWorkspaceTrust(projectId!, machineId, { workspace: workspace!, trusted });
    } catch (e) {
      toastApiError(e);
      return false;
    }
    setAnswers((n) => n + 1);
    return true;
  };
  // Until the answer for a changed Workspace is there, the one held is another repository's.
  const workspaceSkills =
    projectId && found !== null && found.workspace === workspace ? { ...found, answer } : null;
  return { skills, loaded, workspaceSkills };
}

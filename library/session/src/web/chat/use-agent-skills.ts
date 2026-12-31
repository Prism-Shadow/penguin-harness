/**
 * The Skills installed on an Agent, as a composer offers them (its skills dropdown and slash
 * menu): read from the machine the Agent lives on (`machineId`; null for this server). A Session
 * on a machine runs that machine's Agent, and this server's Agent of the same id is another
 * Agent with its own Skills.
 *
 * They come with the answer that says everything the Agent has installed, which every
 * conversation of the Agent shares, and the composer's modes with them (`useInstalledOn`,
 * prompt-modes.ts). A list remembered from before the last reload is not offered: a Skill in it
 * may be gone. Without an answer the list is empty, always the same array: a new one would fire
 * the composer's pruning effect and drop a skill preselected by a quick invoke.
 *
 * `loaded` says the list can be relied on: the Agent answered and nothing changed since, or the
 * read failed. A caller that must know waits for it (the draft's example task pins `[use_skills]`
 * only then). `ask` false asks nothing yet, while a conversation's messages are on their way.
 *
 * `answer` says how old the list is, for a composer about to drop a picked Skill it does not name:
 * a kept list may be older than the Skill.
 */
import { useMemo } from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import { agentInstalls, installsKey, useInstalledOn } from "@prismshadow/penguin-web/internal-hub";

const NONE: SkillMetadataItem[] = [];

/** Whose Skills a list holds, and since when it is known to hold them. */
export interface SkillsAnswer {
  /** The Agent, on its server; null without one. */
  agent: string | null;
  /** When the list was answered (ms since epoch); null without an answer, or once a change made it old. */
  at: number | null;
  /** Calls the list old: it is asked for again as soon as this composer may ask. */
  doubt: () => void;
}

export function useAgentSkills(
  projectId: string | null,
  agentId: string | null,
  machineId: string | null,
  ask = true,
): { skills: SkillMetadataItem[]; loaded: boolean; answer: SkillsAnswer } {
  const installed = useInstalledOn(projectId, agentId, machineId, ask);
  const known = installed.fresh ? installed.value : null;
  const agent = projectId && agentId ? installsKey(projectId, machineId, agentId) : null;
  const at = known !== null && !installed.stale ? installed.at : null;
  const answer = useMemo<SkillsAnswer>(
    () => ({ agent, at, doubt: () => agent !== null && agentInstalls.invalidate(agent) }),
    [agent, at],
  );
  return {
    answer,
    skills: known?.skills ?? NONE,
    loaded:
      (known !== null && !installed.stale) || (installed.error !== null && !installed.reading),
  };
}

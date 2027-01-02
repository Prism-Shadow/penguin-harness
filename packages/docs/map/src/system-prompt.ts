/**
 * What the default Agent's system prompt takes of its context, by the part of
 * `agent_state/system_config.yaml` that writes it. Put together as `assembleSystemPrompt`
 * (packages/core/src/state/agent-state.ts) does for a new Agent: no key, no memory and no schedule
 * yet, and without the values of its Environment section, which differ from Session to Session.
 */
import {
  defaultSystemConfig,
  MEMORY_INDEX_EMPTY_NOTE,
  SCHEDULE_LIST_EMPTY_NOTE,
} from "../../../core/src/state/default-config";
import { countTokens } from "./tokens";
import type { SkillSize, Text } from "./types";

export interface PromptPart {
  id: string;
  title: Text;
  /** Tokens, as `SkillSize` counts them. */
  size: number;
  /** What it lists, each with its own size, which is part of `size`. */
  children?: { id: string; name: string; size: number }[];
  /** The capability it is for. Missing from what is for all of them. */
  capability?: string;
}

const EMPTY: Record<string, string> = {
  USER_MEMORY_INDEX: MEMORY_INDEX_EMPTY_NOTE,
  WORKSPACE_MEMORY_INDEX: MEMORY_INDEX_EMPTY_NOTE,
  SCHEDULE_LIST: SCHEDULE_LIST_EMPTY_NOTE,
};

const sizeOf = (text = "") =>
  countTokens(text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => EMPTY[name] ?? "").trim());

/** `skills` are those the default Agent has. */
export function measureSystemPrompt(
  skills: readonly Pick<SkillSize, "name" | "always">[],
): PromptPart[] {
  const config = defaultSystemConfig();
  const lines = skills.map(({ name, always }) => ({
    id: `prompt/skills/${name}`,
    name,
    size: always,
  }));
  const listed = lines.reduce((all, { size }) => all + size, 0);
  const part = (id: string, zh: string, en: string, size: number, capability?: string) => ({
    id: `prompt/${id}`,
    title: { zh, en },
    size,
    ...(capability && { capability: `capabilities/${capability}` }),
  });
  return [
    part("template", "基础提示词", "Base prompt", sizeOf(config.system_prompt)),
    {
      ...part(
        "skills",
        "Skill 列表",
        "List of Skills",
        sizeOf(config.skills?.prompt) + listed,
        "skill",
      ),
      children: lines,
    },
    part(
      "memory",
      "记忆",
      "Memory",
      sizeOf(config.memory?.prompt) + sizeOf(config.memory?.workspace_prompt),
      "memory",
    ),
    part("vault", "Vault", "Vault", sizeOf(config.vault?.prompt), "vault"),
    part("schedules", "定时任务", "Schedules", sizeOf(config.schedules?.prompt), "trigger"),
  ];
}

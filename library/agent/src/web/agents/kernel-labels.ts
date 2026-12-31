/** The names of the parts a kernel update reports; one this build doesn't know shows its key. */
import { S } from "@prismshadow/penguin-web/internal";

export function kernelTabLabel(tab: string): string {
  const labels: Record<string, string> = {
    prompt: S.agent.tabPrompt,
    runtime: S.agent.tabRuntime,
    tools: S.agent.tabTools,
    skills: S.skills.injection.promptSection,
    memory: S.agent.tabMemory,
    vault: S.agent.tabVault,
    schedules: S.agent.tabSchedules,
  };
  return labels[tab] ?? tab;
}

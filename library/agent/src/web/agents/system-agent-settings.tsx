import { AgentOverviewField, AgentStateSection } from "./agent-overview-fields";
import type { AgentConfigResponse } from "@prismshadow/penguin-library-agent/types";
import { S } from "@prismshadow/penguin-web/internal";
/** The overview: who the system Agent is, and where its State lives. */
export function SystemAgentOverview({ data }: { data: AgentConfigResponse }) {
  return (
    <div className="space-y-4">
      <AgentOverviewField label={S.common.name}>{S.agent.systemName}</AgentOverviewField>
      <AgentOverviewField label={S.agent.description}>
        {S.agent.systemDescription}
      </AgentOverviewField>
      <AgentStateSection data={data} />
    </div>
  );
}
